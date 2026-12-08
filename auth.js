"use strict";
// Hesap sistemi: e-posta+şifre, Google ve Apple ile giriş (OIDC id_token, bağımlılıksız).
const crypto = require("node:crypto");

const PROVIDERS = {
  google: { name: "Google", auth: "https://accounts.google.com/o/oauth2/v2/auth", jwks: "https://www.googleapis.com/oauth2/v3/certs",
    iss: ["https://accounts.google.com", "accounts.google.com"], scope: "openid email profile", id: () => process.env.GOOGLE_CLIENT_ID || "" },
  apple: { name: "Apple", auth: "https://appleid.apple.com/auth/authorize", jwks: "https://appleid.apple.com/auth/keys",
    iss: ["https://appleid.apple.com"], scope: "name email", id: () => process.env.APPLE_CLIENT_ID || "" },
};

function init(db, SECRET, SITE_URL) {
  db.exec(`CREATE TABLE IF NOT EXISTS users(
    id INTEGER PRIMARY KEY AUTOINCREMENT, created INTEGER, email TEXT UNIQUE, name TEXT DEFAULT '', phone TEXT DEFAULT '',
    city TEXT DEFAULT '', district TEXT DEFAULT '', address TEXT DEFAULT '', pw TEXT, google_sub TEXT, apple_sub TEXT);`);
  try { db.exec("ALTER TABLE orders ADD COLUMN user_id INTEGER"); } catch {}
  db.exec("CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id)");

  const sign = v => crypto.createHmac("sha256", SECRET).update(v).digest("base64url");
  const eq = (a, b) => { a = Buffer.from(a); b = Buffer.from(b); return a.length === b.length && crypto.timingSafeEqual(a, b); };
  const secure = SITE_URL.startsWith("https:");

  // oturum çerezi: uid.bitiş.imza
  function cookieFor(uid) { const p = uid + "." + (Date.now() + 30 * 864e5); return p + "." + sign("u" + p); }
  const setCookie = uid => "usr=" + cookieFor(uid) + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + 30 * 86400 + (secure ? "; Secure" : "");
  const clearCookie = "usr=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0" + (secure ? "; Secure" : "");
  function userOf(req) {
    const m = /(?:^|;\s*)usr=([^;]+)/.exec(req.headers.cookie || ""); if (!m) return null;
    const [uid, exp, sig] = m[1].split("."); if (!sig || Number(exp) < Date.now() || !eq(sig, sign("u" + uid + "." + exp))) return null;
    return db.prepare("SELECT * FROM users WHERE id=?").get(Number(uid)) || null;
  }
  const pub = u => ({ id: u.id, email: u.email, name: u.name, phone: u.phone, city: u.city, district: u.district, address: u.address,
    has_password: !!u.pw, google: !!u.google_sub, apple: !!u.apple_sub });

  // şifre
  const hashPw = pw => { const s = crypto.randomBytes(16); return "s1$" + s.toString("base64url") + "$" + crypto.scryptSync(pw, s, 32).toString("base64url"); };
  function checkPw(pw, h) {
    const [v, s, k] = String(h || "").split("$"); if (v !== "s1" || !k) return false;
    return eq(crypto.scryptSync(pw, Buffer.from(s, "base64url"), 32).toString("base64url"), k);
  }

  // JWT (RS256) doğrulama
  const jwksCache = {};
  async function keyFor(pv, kid) {
    const c = jwksCache[pv];
    if (!c || Date.now() - c.t > 3600e3 || !c.keys.find(k => k.kid === kid)) {
      const r = await fetch(PROVIDERS[pv].jwks, { signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error("anahtarlar alınamadı");
      jwksCache[pv] = { t: Date.now(), keys: (await r.json()).keys || [] };
    }
    const jwk = jwksCache[pv].keys.find(k => k.kid === kid); if (!jwk) throw new Error("bilinmeyen anahtar");
    return crypto.createPublicKey({ key: jwk, format: "jwk" });
  }
  async function verifyIdToken(pv, token, nonce) {
    const parts = String(token || "").split("."); if (parts.length !== 3) throw new Error("geçersiz token");
    const head = JSON.parse(Buffer.from(parts[0], "base64url")), pl = JSON.parse(Buffer.from(parts[1], "base64url"));
    if (head.alg !== "RS256") throw new Error("alg");
    const ok = crypto.verify("RSA-SHA256", Buffer.from(parts[0] + "." + parts[1]), await keyFor(pv, head.kid), Buffer.from(parts[2], "base64url"));
    if (!ok) throw new Error("imza");
    const aud = [].concat(pl.aud);
    if (!PROVIDERS[pv].iss.includes(pl.iss) || !aud.includes(PROVIDERS[pv].id()) || pl.exp * 1000 < Date.now() || pl.nonce !== nonce) throw new Error("talep");
    return pl;
  }
  const redirectUri = pv => SITE_URL + "/auth/" + pv + "/callback";
  const stateMake = (nonce, next) => { const p = Buffer.from(JSON.stringify({ n: nonce, x: Date.now() + 600e3, next })).toString("base64url"); return p + "." + sign("st" + p); };
  function stateRead(s) {
    const [p, sig] = String(s || "").split("."); if (!sig || !eq(sig, sign("st" + p))) return null;
    const o = JSON.parse(Buffer.from(p, "base64url")); return o.x > Date.now() ? o : null;
  }
  const safeNext = n => (typeof n === "string" && /^\/[a-z0-9\-_/]*$/i.test(n) && !n.startsWith("//")) ? n : "/hesabim";
  function startUrl(pv, next) {
    const P = PROVIDERS[pv]; if (!P || !P.id()) return null;
    const nonce = crypto.randomBytes(16).toString("base64url");
    const q = new URLSearchParams({ client_id: P.id(), redirect_uri: redirectUri(pv), response_type: "id_token", response_mode: "form_post",
      scope: P.scope, nonce, state: stateMake(nonce, safeNext(next)) });
    return P.auth + "?" + q;
  }
  // sağlayıcıdan dönen kimlikle kullanıcıyı bul / bağla / oluştur
  function upsertSocial(pv, pl, nameHint) {
    const col = pv + "_sub"; const email = String(pl.email || "").toLowerCase();
    const verified = pl.email_verified === true || pl.email_verified === "true" || pv === "apple";
    let u = db.prepare(`SELECT * FROM users WHERE ${col}=?`).get(pl.sub);
    if (!u && email && verified) {
      u = db.prepare("SELECT * FROM users WHERE email=?").get(email);
      if (u) db.prepare(`UPDATE users SET ${col}=? WHERE id=?`).run(pl.sub, u.id);
    }
    if (!u) {
      if (!email) throw new Error("E-posta paylaşılmadı.");
      const r = db.prepare(`INSERT INTO users(created,email,name,${col}) VALUES(?,?,?,?)`).run(Date.now(), email, String(pl.name || nameHint || "").slice(0, 90), pl.sub);
      u = db.prepare("SELECT * FROM users WHERE id=?").get(Number(r.lastInsertRowid));
    }
    return u;
  }
  const configured = () => ({ google: !!PROVIDERS.google.id(), apple: !!PROVIDERS.apple.id() });
  return { userOf, pub, setCookie, clearCookie, hashPw, checkPw, startUrl, verifyIdToken, stateRead, safeNext, upsertSocial, configured };
}
module.exports = { init };
