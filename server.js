"use strict";
// Enderun Tohum — bağımlılıksız e-ticaret sunucusu (Node >= 22.13, node:sqlite)
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const mailer = require("./mailer");
const authMod = require("./auth");

const PORT = Number(process.env.PORT || 3000);
const ROOT = __dirname;
const PUB = path.join(ROOT, "public");
const DB_FILE = process.env.DB_FILE || path.join(ROOT, "data", "shop.sqlite3");
const DEMO = process.env.DEMO === "1"; // başkasına göstermek için örnek veriyle çalışan sürüm
const demoMod = DEMO ? require("./demo") : null;
let ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || (DEMO ? "demo" : "");
if (!ADMIN_PASSWORD) {
  ADMIN_PASSWORD = crypto.randomBytes(9).toString("base64url");
  console.log("ADMIN_PASSWORD tanımlı değil; bu oturum için geçici şifre: " + ADMIN_PASSWORD);
}
const SHIPPING_FEE = Number(process.env.SHIPPING_FEE || 0);
const FREE_SHIPPING_OVER = Number(process.env.FREE_SHIPPING_OVER || 0);
const STATUSES = ["yeni", "onaylandi", "hazirlaniyor", "kargoda", "teslim", "iptal"];
const PAYMENTS = ["havale", "kapida", "kart"];
const SITE_URL = (process.env.SITE_URL || "http://localhost:" + PORT).replace(/\/+$/, "");
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "enderuntarim@gmail.com";
const CONTACT = "Sorularınız için: +90 530 775 71 54 · enderuntarim@gmail.com · Instagram: @enderuntohum";
const LOW_STOCK = Number(process.env.LOW_STOCK || 10); // bu değer ve altı "azalan stok"
const BANK_INFO = process.env.BANK_INFO || ""; // örn: "Enderun Tarım — TR00 0000 ... (Banka)"

// ---------- veritabanı ----------
const db = new DatabaseSync(DB_FILE);
db.exec(`
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS products(
  slug TEXT PRIMARY KEY, title TEXT NOT NULL, grp TEXT NOT NULL, family TEXT NOT NULL,
  unit TEXT NOT NULL, img TEXT, price REAL, stock INTEGER, pack TEXT DEFAULT '', active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS orders(
  id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE NOT NULL, created INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'yeni', name TEXT, phone TEXT, email TEXT, city TEXT, district TEXT,
  address TEXT, note TEXT, payment TEXT, target_date TEXT, subtotal REAL, shipping REAL, total REAL,
  needs_quote INTEGER DEFAULT 0, admin_note TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS order_items(
  id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL, slug TEXT, title TEXT, unit TEXT,
  qty INTEGER, price REAL);
CREATE TABLE IF NOT EXISTS site_settings(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS mail_log(
  id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, to_addr TEXT, subject TEXT, status TEXT, error TEXT);
CREATE INDEX IF NOT EXISTS idx_items_order ON order_items(order_id);
CREATE TABLE IF NOT EXISTS reviews(
  id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL, order_id INTEGER NOT NULL, name TEXT, rating INTEGER NOT NULL, text TEXT,
  created INTEGER, status TEXT DEFAULT 'bekliyor', UNIQUE(order_id, slug));
CREATE INDEX IF NOT EXISTS idx_rev_slug ON reviews(slug, status);
`);
for (const c of ["cargo_company TEXT DEFAULT ''", "cargo_no TEXT DEFAULT ''", "pay_status TEXT DEFAULT 'bekliyor'", "pay_ref TEXT DEFAULT ''", "paid_at INTEGER"]) { try { db.exec("ALTER TABLE orders ADD COLUMN " + c); } catch {} }

let SECRET = process.env.SESSION_SECRET;
if (!SECRET) { // yeniden başlatmada oturumlar düşmesin diye kalıcı
  const r = db.prepare("SELECT v FROM site_settings WHERE k='secret'").get();
  SECRET = r ? r.v : crypto.randomBytes(32).toString("hex");
  if (!r) db.prepare("INSERT INTO site_settings(k,v) VALUES('secret',?)").run(SECRET);
}

if (db.prepare("SELECT COUNT(*) n FROM products").get().n === 0) {
  const cat = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "catalog.json"), "utf8"));
  const ins = db.prepare("INSERT INTO products(slug,title,grp,family,unit,img,price,stock,pack) VALUES(?,?,?,?,?,?,?,?,?)");
  db.exec("BEGIN");
  for (const p of cat) ins.run(p.slug, p.title, p.group, p.family, p.unit, p.img || null, p.price, p.stock, p.pack || "");
  db.exec("COMMIT");
  console.log(cat.length + " ürün içe aktarıldı.");
}

// ---------- yardımcılar ----------
const MIME = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".ico": "image/x-icon" };
const SEC = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin", "X-Frame-Options": "DENY",
  "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()", "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Resource-Policy": "same-origin",
  ...(DEMO ? { "X-Robots-Tag": "noindex, nofollow" } : {}),
  ...(process.env.SITE_URL && process.env.SITE_URL.startsWith("https://") ? { "Strict-Transport-Security": "max-age=31536000; includeSubDomains" } : {}) };

function send(res, code, body, headers = {}) {
  res.writeHead(code, { ...SEC, ...headers });
  res.end(body);
}
const json = (res, code, obj, h = {}) => send(res, code, JSON.stringify(obj), { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...h });

function readBody(req, max = 100_000) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    let over = false;
    req.on("data", c => { size += c.length; if (over) return; if (size > max) { over = true; chunks.length = 0; reject(Object.assign(new Error("İstek çok büyük."), { status: 413 })); } else chunks.push(c); }); // yanıt gidebilsin diye bağlantı kesilmez, fazlası atılır
    req.on("end", () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}); } catch { reject(Object.assign(new Error("geçersiz JSON"), { status: 400 })); } });
    req.on("error", reject);
  });
}

const hits = new Map();
function limited(key, max, windowMs) {
  const now = Date.now(); const arr = (hits.get(key) || []).filter(t => now - t < windowMs);
  arr.push(now); hits.set(key, arr);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some(t => now - t < windowMs)) hits.delete(k);
  return arr.length > max;
}
// Ters vekil (nginx, Cloudflare…) arkasında gerçek istemci adresi: TRUST_PROXY=1 iken X-Forwarded-For'un SON girişi (vekilin eklediği) kullanılır.
const TRUST_PROXY = process.env.TRUST_PROXY === "1";
const ip = req => TRUST_PROXY && req.headers["x-forwarded-for"] ? String(req.headers["x-forwarded-for"]).split(",").pop().trim().slice(0, 45) : req.socket.remoteAddress || "?";

const sign = v => crypto.createHmac("sha256", SECRET).update(v).digest("base64url");
// yönetici oturumu: çıkışta dönem (epoch) artar → önceden alınmış çerezler geçersiz olur
const epoch = () => db.prepare("SELECT v FROM site_settings WHERE k='adm_epoch'").get()?.v || "0";
function makeToken() { const exp = String(Date.now() + 12 * 3600e3); return exp + "." + sign(exp + ":" + epoch()); }
function validToken(t) {
  if (!t) return false; const [exp, sig] = t.split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const a = Buffer.from(sig), b = Buffer.from(sign(exp + ":" + epoch()));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function isAdmin(req) {
  const m = /(?:^|;\s*)adm=([^;]+)/.exec(req.headers.cookie || "");
  return !!m && validToken(m[1]);
}
function sameOrigin(req) {
  const o = req.headers.origin; if (!o) return true;
  try { return new URL(o).host === req.headers.host; } catch { return false; }
}
const clean = (s, n) => String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n);
const money = n => Math.round(n * 100) / 100;

const fold = t => t.toLocaleLowerCase("tr").replace(/ı/g, "i").replace(/ğ/g, "g").replace(/ş/g, "s").replace(/ç/g, "c").replace(/ö/g, "o").replace(/ü/g, "u");
function photoOf(r) {
  if (r.img && r.img !== "fide" && r.img !== "tohum") return "/images/" + r.img + ".webp";
  const f = "/images/f/" + fold(r.family) + ".webp";
  return fs.existsSync(path.join(PUB, f)) ? f : "/images/" + (r.grp === "Fide" ? "fide" : "tohum") + ".webp";
}
function productRow(r) {
  return { photo: photoOf(r), slug: r.slug, title: r.title, group: r.grp, family: r.family, unit: r.unit, img: r.img, price: r.price, stock: r.stock, pack: r.pack, active: r.active };
}
const A = authMod.init(db, SECRET, SITE_URL);
const pay = require("./payments");

const ratingMap = () => new Map(db.prepare("SELECT slug, ROUND(AVG(rating),1) a, COUNT(*) n FROM reviews WHERE status='yayinda' GROUP BY slug").all().map(r => [r.slug, { avg: r.a, n: r.n }]));

// ---------- ödeme ayarları (havale / IBAN + iyzico kart) ----------
const gget = (k, d = "") => { const r = db.prepare("SELECT v FROM site_settings WHERE k=?").get(k); return r ? r.v : d; };
const gset = (k, v) => db.prepare("INSERT INTO site_settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").run(k, String(v));
if (DEMO) demoMod.seed(db, gset);
function ibanOk(iban) { // TR IBAN: 26 hane + mod 97
  if (!/^TR\d{24}$/.test(iban)) return false;
  const r = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, c => c.charCodeAt(0) - 55);
  let rem = 0; for (const ch of r) rem = (rem * 10 + Number(ch)) % 97; return rem === 1;
}
const ibanFmt = iban => iban.replace(/(.{4})/g, "$1 ").trim();
function banks() { try { const a = JSON.parse(gget("bank_accounts", "[]")); return Array.isArray(a) ? a : []; } catch { return []; } }
function bankText() {
  const b = banks();
  return b.length ? b.map(x => `${x.bank} — ${x.holder}\nIBAN: ${ibanFmt(x.iban)}${x.note ? "\n" + x.note : ""}`).join("\n\n") : BANK_INFO;
}
function cardCfg() { // ortam değişkeni yönetimdeki değerin önüne geçer
  const apiKey = process.env.IYZICO_API_KEY || gget("iyzico_api"), secret = process.env.IYZICO_SECRET_KEY || gget("iyzico_secret");
  const sandbox = process.env.IYZICO_BASE_URL ? false : gget("iyzico_sandbox", "1") === "1";
  return { apiKey, secret, sandbox, baseUrl: process.env.IYZICO_BASE_URL || "", on: gget("card_on") === "1", configured: !!(apiKey && secret) };
}
const cardAvailable = () => { const c = cardCfg(); return c.on && c.configured; };

function genCode() { return "ET-" + crypto.randomBytes(5).toString("hex").toUpperCase(); }

function orderView(o, admin) {
  const items = db.prepare("SELECT slug,title,unit,qty,price FROM order_items WHERE order_id=?").all(o.id);
  const v = { code: o.code, created: o.created, status: o.status, city: o.city, district: o.district, payment: o.payment,
    pay_status: o.pay_status || "bekliyor", paid_at: o.paid_at || null,
    subtotal: o.subtotal, shipping: o.shipping, total: o.total, needs_quote: !!o.needs_quote, target_date: o.target_date, items,
    cargo_company: o.cargo_company || "", cargo_no: o.cargo_no || "" };
  if (!admin && o.payment === "havale" && o.status !== "iptal" && o.pay_status !== "odendi") v.banks = banks().map(x => ({ bank: x.bank, holder: x.holder, iban: ibanFmt(x.iban), note: x.note || "" }));
  if (admin) Object.assign(v, { id: o.id, name: o.name, phone: o.phone, email: o.email, address: o.address, note: o.note, admin_note: o.admin_note });
  return v;
}

// ---------- site ayarları (yönetimden açılıp kapanan özellikler) ----------
const FLAGS = { show_credits: false }; // varsayılanlar
function flag(k) { const r = db.prepare("SELECT v FROM site_settings WHERE k=?").get(k); return r ? r.v === "1" : FLAGS[k]; }
function setFlag(k, on) { db.prepare("INSERT INTO site_settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").run(k, on ? "1" : "0"); }
let credits = [];
try { credits = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "gorsel-lisanslari.json"), "utf8")); } catch {}
const ICON_V = () => { try { return Math.floor(fs.statSync(path.join(PUB, "icons.svg")).mtimeMs).toString(36); } catch { return "0"; } };
function renderHtml(html) {
  const part = n => fs.readFileSync(path.join(ROOT, "partials", n + ".html"), "utf8");
  const link = flag("show_credits") ? '<a href="/gorsel-kaynaklari">Görsel kaynakları</a>' : "";
  if (DEMO) html = html.replace("<body>", () => "<body>" + demoMod.bar);
  return html.replace("<!--@HEAD-->", () => part("head")).replace("<!--@HEADER-->", () => part("header")).replace("<!--@FOOTER-->", () => part("footer"))
    .replace("<!--@CREDITS-->", () => link).replaceAll("{{SITE}}", SITE_URL)
    .replaceAll('"/icons.svg#', () => '"/icons.svg?v=' + ICON_V() + "#")
    .replace(/(src|href)="(\/[^"?]+\.(?:js|css))"/g, (m, a, f) => { // eski önbelleği kırmak için dosya sürümü
      try { return `${a}="${f}?v=${Math.floor(fs.statSync(path.join(PUB, f)).mtimeMs).toString(36)}"`; } catch { return m; }
    });
}

// ---------- e-posta ----------
const logMail = (to, subject, status, error) =>
  db.prepare("INSERT INTO mail_log(ts,to_addr,subject,status,error) VALUES(?,?,?,?,?)").run(Date.now(), to, subject, status, error);
const STATUS_TR = { yeni: "Alındı", onaylandi: "Onaylandı", hazirlaniyor: "Hazırlanıyor", kargoda: "Kargoda", teslim: "Teslim edildi", iptal: "İptal edildi" };
const tl = n => new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" }).format(n);
function itemLines(o) {
  return o.items.map(i => `- ${i.title} x ${i.qty} ${i.unit}` + (i.price == null ? " (fiyat teklifle)" : ` = ${tl(i.price * i.qty)}`)).join("\n");
}
function mailOrderCreated(o) { // müşteri + yönetici; hata sipariş akışını etkilemez
  const v = orderView(db.prepare("SELECT * FROM orders WHERE code=?").get(o.code), true);
  const link = `${SITE_URL}/siparis?kod=${v.code}`;
  const total = v.needs_quote ? "Bazı ürünlerin fiyatı teklifle netleşecek; satış ekibimiz sizinle iletişime geçecek." : `Toplam: ${tl(v.total)}`;
  const bt = bankText();
  const payTxt = v.payment === "havale" ? "Ödeme: Havale / EFT. Açıklamaya sipariş kodunuzu yazın.\n" + (bt || "Hesap bilgileri ayrıca iletilecektir.") : v.payment === "kart" ? "Ödeme: Kredi / banka kartı (online). Ödeme sonucunu sipariş sayfanızdan görebilirsiniz." : "Ödeme: Kapıda ödeme.";
  const cust = `Merhaba ${v.name},\n\nSiparişiniz alındı. Sipariş kodunuz: ${v.code}\n\n${itemLines(v)}\n\n${total}\n${payTxt}\n\nTeslimat: ${v.address}, ${v.district}/${v.city}\n\nSipariş durumunu buradan takip edebilirsiniz: ${link}\n\n${CONTACT}\n\nEnderun Tohum`;
  mailer.sendMail({ to: v.email, subject: `Siparişiniz alındı (${v.code})`, text: cust }, logMail).catch(() => {});
  if (ADMIN_EMAIL) {
    const adm = `Yeni sipariş: ${v.code}\n${v.name} · ${v.phone} · ${v.email}\n${v.address}, ${v.district}/${v.city}\n${v.target_date ? "Hedef tarih: " + v.target_date + "\n" : ""}${v.note ? "Not: " + v.note + "\n" : ""}\n${itemLines(v)}\n\n${v.needs_quote ? "TEKLİF GEREKLİ" : total}\nÖdeme: ${v.payment}`;
    mailer.sendMail({ to: ADMIN_EMAIL, subject: `Yeni sipariş ${v.code}${v.needs_quote ? " (teklif)" : ""}`, text: adm }, logMail).catch(() => {});
  }
}
const CARRIERS = { "Yurtiçi Kargo": "https://www.yurticikargo.com/tr/online-servisler/gonderi-sorgula?code=", "Aras Kargo": "https://www.araskargo.com.tr/trs/gonderi-takip?code=",
  "MNG Kargo": "https://www.mngkargo.com.tr/gonderi-takip?code=", "PTT Kargo": "https://gonderitakip.ptt.gov.tr/Track/Verify?q=", "Sürat Kargo": "https://www.suratkargo.com.tr/gonderi-takip?code=", "HepsiJet": "", "UPS": "https://www.ups.com/track?tracknum=", "Diğer": "" };
async function startCard(code, clientIp) {
  const o = db.prepare("SELECT * FROM orders WHERE code=?").get(code);
  const items = db.prepare("SELECT title,qty,price FROM order_items WHERE order_id=?").all(o.id);
  const r = await pay.initialize(cardCfg(), { ...o, items }, SITE_URL + "/odeme/donus", clientIp && clientIp.replace(/^::ffff:/, ""));
  if (!r.url) throw new Error("ödeme adresi gelmedi");
  db.prepare("UPDATE orders SET pay_ref=?, pay_status='bekliyor' WHERE id=?").run(r.token, o.id);
  return r.url;
}
function cancelOrder(code) {
  const o = db.prepare("SELECT * FROM orders WHERE code=?").get(code);
  if (!o || o.status === "iptal") return;
  const up = db.prepare("UPDATE products SET stock=stock+? WHERE slug=? AND stock IS NOT NULL");
  for (const it of db.prepare("SELECT slug,qty FROM order_items WHERE order_id=?").all(o.id)) up.run(it.qty, it.slug);
  db.prepare("UPDATE orders SET status='iptal' WHERE id=?").run(o.id);
}
function mailPaid(o) {
  const text = `Merhaba ${o.name},\n\n${o.code} kodlu siparişinizin ödemesi alındı (${tl(o.total)}). Teşekkür ederiz.\n\nSipariş sayfası: ${SITE_URL}/siparis?kod=${o.code}\n\n${CONTACT}\n\nEnderun Tohum`;
  mailer.sendMail({ to: o.email, subject: `Ödemeniz alındı (${o.code})`, text }, logMail).catch(() => {});
  if (ADMIN_EMAIL) mailer.sendMail({ to: ADMIN_EMAIL, subject: `Kart ödemesi alındı ${o.code}`, text: `${o.code} · ${o.name} · ${tl(o.total)} kartla ödendi.` }, logMail).catch(() => {});
}
function mailCargo(o) {
  const text = `Merhaba ${o.name},\n\n${o.code} kodlu siparişiniz kargoya verildi.\nKargo firması: ${o.cargo_company || "-"}\nTakip numarası: ${o.cargo_no}\n\nSipariş sayfası: ${SITE_URL}/siparis?kod=${o.code}\n\n${CONTACT}\n\nEnderun Tohum`;
  mailer.sendMail({ to: o.email, subject: `Kargo takip numaranız (${o.code})`, text }, logMail).catch(() => {});
}
function mailStatus(o, status) {
  if (status === "yeni") return;
  const text = `Merhaba ${o.name},\n\n${o.code} kodlu siparişinizin durumu: ${STATUS_TR[status]}.\n\nTakip: ${SITE_URL}/siparis?kod=${o.code}\n\n${CONTACT}\n\nEnderun Tohum`;
  mailer.sendMail({ to: o.email, subject: `Sipariş durumu: ${STATUS_TR[status]} (${o.code})`, text }, logMail).catch(() => {});
}

// ---------- API ----------
async function api(req, res, url) {
  const p = url.pathname, m = req.method;

  if (m === "GET" && p === "/api/products") {
    const rt = ratingMap();
    const rows = db.prepare("SELECT * FROM products WHERE active=1 ORDER BY rowid").all().map(productRow).map(r => (rt.has(r.slug) ? { ...r, rating: rt.get(r.slug) } : r));
    return json(res, 200, { shipping: { fee: SHIPPING_FEE, freeOver: FREE_SHIPPING_OVER }, products: rows }, { "Cache-Control": "public, max-age=30" });
  }

  if (m === "POST" && p === "/api/orders") {
    if (!sameOrigin(req)) return json(res, 403, { error: "Geçersiz istek kaynağı." });
    if (limited("ord:" + ip(req), 8, 3600e3)) return json(res, 429, { error: "Çok fazla deneme. Lütfen daha sonra tekrar deneyin." });
    const b = await readBody(req);
    const f = { name: clean(b.name, 90), phone: clean(b.phone, 25), email: clean(b.email, 120), city: clean(b.city, 60),
      district: clean(b.district, 60), address: clean(b.address, 300), note: clean(b.note, 500), target: clean(b.date, 10), payment: clean(b.payment, 10) };
    if (f.name.length < 3) return json(res, 400, { error: "Ad soyad gerekli." });
    if (f.phone.replace(/\D/g, "").length < 10) return json(res, 400, { error: "Geçerli bir telefon numarası girin." });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email)) return json(res, 400, { error: "Geçerli bir e-posta girin." });
    if (f.city.length < 2 || f.district.length < 2 || f.address.length < 10) return json(res, 400, { error: "Teslimat adresini eksiksiz yazın." });
    if (!PAYMENTS.includes(f.payment)) return json(res, 400, { error: "Ödeme yöntemi seçin." });
    if (f.target && !/^\d{4}-\d{2}-\d{2}$/.test(f.target)) return json(res, 400, { error: "Tarih biçimi hatalı." });
    if (!Array.isArray(b.items) || !b.items.length || b.items.length > 100) return json(res, 400, { error: "Sepet boş." });

    if (f.payment === "kart" && !cardAvailable()) return json(res, 400, { error: "Kartla ödeme şu an kullanılamıyor. Başka bir yöntem seçin." });
    const get = db.prepare("SELECT * FROM products WHERE slug=? AND active=1");
    const lines = []; const seen = new Set(); let subtotal = 0, quote = false;
    for (const it of b.items) {
      const slug = clean(it && it.slug, 120), qty = it && it.qty;
      if (seen.has(slug)) return json(res, 400, { error: "Aynı ürün birden fazla kez eklenmiş." });
      seen.add(slug);
      const pr = get.get(slug);
      if (!pr) return json(res, 400, { error: "Ürün bulunamadı: " + slug });
      if (!Number.isSafeInteger(qty) || qty < 1 || qty > 1_000_000) return json(res, 400, { error: pr.title + " için miktar geçersiz." });
      if (pr.stock !== null && qty > pr.stock) return json(res, 409, { error: pr.title + " için yeterli stok yok (kalan " + pr.stock + ")." });
      if (pr.price === null) quote = true; else subtotal += pr.price * qty;
      lines.push({ pr, qty });
    }
    if (f.payment === "kart" && quote) return json(res, 400, { error: "Fiyatı teklifle netleşen ürünlerde kartla ödeme yapılamaz." });
    subtotal = money(subtotal);
    const shipping = quote || (FREE_SHIPPING_OVER && subtotal >= FREE_SHIPPING_OVER) ? 0 : SHIPPING_FEE;
    const total = money(subtotal + shipping);
    const code = genCode(); const cu = A.userOf(req);
    db.exec("BEGIN IMMEDIATE");
    try {
      const r = db.prepare(`INSERT INTO orders(code,created,name,phone,email,city,district,address,note,payment,target_date,subtotal,shipping,total,needs_quote,user_id)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(code, Date.now(), f.name, f.phone, f.email, f.city, f.district, f.address, f.note, f.payment, f.target, subtotal, shipping, total, quote ? 1 : 0, cu ? cu.id : null);
      const oid = Number(r.lastInsertRowid);
      const insI = db.prepare("INSERT INTO order_items(order_id,slug,title,unit,qty,price) VALUES(?,?,?,?,?,?)");
      const dec = db.prepare("UPDATE products SET stock=stock-? WHERE slug=? AND stock IS NOT NULL AND stock>=?");
      for (const { pr, qty } of lines) {
        if (pr.stock !== null && dec.run(qty, pr.slug, qty).changes === 0) throw Object.assign(new Error("stok"), { status: 409, msg: pr.title + " için yeterli stok yok." });
        insI.run(oid, pr.slug, pr.title, pr.unit, qty, pr.price);
      }
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      if (e.status === 409) return json(res, 409, { error: e.msg });
      throw e;
    }
    mailOrderCreated({ code });
    if (f.payment === "kart") {
      try { return json(res, 201, { code, total, needs_quote: quote, pay_url: await startCard(code, ip(req)) }); }
      catch (e) { // ödeme sayfası açılamadı: siparişi geri al, stok iade
        cancelOrder(code); console.log("iyzico başlatma hatası:", e.message);
        return json(res, 502, { error: "Kart ödemesi şu an başlatılamadı. Lütfen başka bir yöntem deneyin ya da daha sonra tekrar deneyin." });
      }
    }
    return json(res, 201, { code, total, needs_quote: quote });
  }

  // doğrulanmış alıcı yorumları: sipariş kodu + e-posta eşleşmeli, sipariş teslim edilmiş olmalı; yönetim onayından sonra yayınlanır
  let mm0;
  if (m === "GET" && (mm0 = /^\/api\/reviews\/([a-z0-9-]{1,120})$/.exec(p))) {
    const rows = db.prepare("SELECT name,rating,text,created FROM reviews WHERE slug=? AND status='yayinda' ORDER BY id DESC LIMIT 50").all(mm0[1]);
    const avg = rows.length ? Math.round(rows.reduce((t, r) => t + r.rating, 0) / rows.length * 10) / 10 : 0;
    return json(res, 200, { avg, count: rows.length, reviews: rows }, { "Cache-Control": "public, max-age=30" });
  }
  if (m === "POST" && p === "/api/reviews") {
    if (!sameOrigin(req)) return json(res, 403, { error: "Geçersiz istek kaynağı." });
    if (limited("rev:" + ip(req), 10, 3600e3)) return json(res, 429, { error: "Çok fazla deneme. Daha sonra tekrar deneyin." });
    const b = await readBody(req, 5000), code = clean(b.code, 20).toUpperCase(), email = clean(b.email, 120).toLowerCase(), slug = clean(b.slug, 120);
    const rating = b.rating, text = clean(b.text, 600);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return json(res, 400, { error: "Puan 1-5 arası olmalı." });
    if (text.length < 5) return json(res, 400, { error: "Yorumunuzu birkaç kelimeyle yazın." });
    const o = db.prepare("SELECT * FROM orders WHERE code=?").get(code);
    const deny = () => json(res, 403, { error: "Sipariş kodu ve e-posta eşleşmiyor ya da bu ürünü henüz teslim almadınız." }); // tek mesaj: kod/e-posta tahminine ipucu vermez
    if (!o || o.email.toLowerCase() !== email || o.status !== "teslim") return deny();
    if (!db.prepare("SELECT 1 FROM order_items WHERE order_id=? AND slug=?").get(o.id, slug)) return deny();
    if (db.prepare("SELECT 1 FROM reviews WHERE order_id=? AND slug=?").get(o.id, slug)) return json(res, 409, { error: "Bu ürün için zaten yorum yaptınız." });
    const parts = o.name.trim().split(/\s+/), nm = parts.length > 1 ? parts[0] + " " + parts[parts.length - 1][0] + "." : parts[0];
    db.prepare("INSERT INTO reviews(slug,order_id,name,rating,text,created) VALUES(?,?,?,?,?,?)").run(slug, o.id, nm, rating, text, Date.now());
    return json(res, 201, { ok: true, message: "Teşekkürler! Yorumunuz onaylandıktan sonra yayınlanacak." });
  }

  if (m === "GET" && p === "/api/payment-info") return json(res, 200, { kart: cardAvailable(), havale: true, kapida: true });

  // kart: ödeme sayfasını (yeniden) aç
  if (m === "POST" && (mm0 = /^\/api\/orders\/(ET-[0-9A-F]{10})\/pay$/.exec(p))) {
    if (!sameOrigin(req)) return json(res, 403, { error: "Geçersiz istek kaynağı." });
    if (limited("pay:" + ip(req), 15, 600e3)) return json(res, 429, { error: "Çok fazla deneme." });
    const o = db.prepare("SELECT * FROM orders WHERE code=?").get(mm0[1]);
    if (!o || o.payment !== "kart") return json(res, 404, { error: "Sipariş bulunamadı." });
    if (o.status === "iptal" || o.pay_status === "odendi") return json(res, 409, { error: "Bu sipariş için ödeme yapılamaz." });
    if (!cardAvailable()) return json(res, 400, { error: "Kartla ödeme şu an kullanılamıyor." });
    try { return json(res, 200, { pay_url: await startCard(o.code, ip(req)) }); }
    catch (e) { console.log("iyzico başlatma hatası:", e.message); return json(res, 502, { error: "Ödeme sayfası açılamadı. Biraz sonra tekrar deneyin." }); }
  }

  // iyzico dönüşü (müşteri tarayıcısı POST eder). Sonuca güvenmeyiz: token sunucudan doğrulanır.
  if (m === "POST" && p === "/odeme/donus") {
    let token = "";
    try { const chunks = []; let n = 0; for await (const c of req) { n += c.length; if (n > 20000) break; chunks.push(c); } token = new URLSearchParams(Buffer.concat(chunks).toString("utf8")).get("token") || ""; } catch {}
    const back = (code, st) => send(res, 303, "", { Location: "/siparis?kod=" + code + "&odeme=" + st, "Cache-Control": "no-store" });
    if (!token || limited("odeme:" + ip(req), 40, 600e3)) return send(res, 303, "", { Location: "/siparis" });
    const o = db.prepare("SELECT * FROM orders WHERE pay_ref=? AND payment='kart'").get(token);
    if (!o) return send(res, 303, "", { Location: "/siparis?odeme=hata" });
    if (o.pay_status === "odendi") return back(o.code, "ok");
    try {
      const r = await pay.retrieve(cardCfg(), token);
      if (r.ok && r.code === o.code && Math.abs(r.paid - o.total) < 0.01) {
        db.prepare("UPDATE orders SET pay_status='odendi', paid_at=? WHERE id=?").run(Date.now(), o.id);
        mailPaid(o); return back(o.code, "ok");
      }
      console.log("kart ödemesi başarısız:", o.code, r.error);
    } catch (e) { console.log("iyzico doğrulama hatası:", e.message); }
    db.prepare("UPDATE orders SET pay_status='basarisiz' WHERE id=? AND pay_status!='odendi'").run(o.id);
    return back(o.code, "hata");
  }

  if (m === "GET" && p === "/api/credits") return flag("show_credits") ? json(res, 200, credits) : json(res, 404, { error: "Kapalı." });

  let mm;
  if (m === "GET" && (mm = /^\/api\/orders\/(ET-[0-9A-F]{10})$/.exec(p))) {
    if (limited("trk:" + ip(req), 60, 600e3)) return json(res, 429, { error: "Çok fazla istek." });
    const o = db.prepare("SELECT * FROM orders WHERE code=?").get(mm[1]);
    return o ? json(res, 200, orderView(o, false)) : json(res, 404, { error: "Sipariş bulunamadı." });
  }

  // --- hesap ---
  if (p === "/api/carriers" && m === "GET") return json(res, 200, CARRIERS);
  if (p === "/api/auth/config" && m === "GET") return json(res, 200, A.configured());
  if (m === "GET" && (mm = /^\/auth\/(google|apple)$/.exec(p))) {
    const u = A.startUrl(mm[1], url.searchParams.get("next"));
    return u ? send(res, 302, "", { Location: u, "Cache-Control": "no-store" }) : send(res, 302, "", { Location: "/giris?hata=" + mm[1] + "-kapali" });
  }
  if (m === "POST" && (mm = /^\/auth\/(google|apple)\/callback$/.exec(p))) {
    if (limited("cb:" + ip(req), 30, 600e3)) return send(res, 302, "", { Location: "/giris?hata=cok-deneme" });
    try {
      const chunks = []; let n = 0;
      for await (const c of req) { n += c.length; if (n > 20000) throw new Error("büyük"); chunks.push(c); }
      const f = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
      const st = A.stateRead(f.get("state")); if (!st) throw new Error("state");
      const pl = await A.verifyIdToken(mm[1], f.get("id_token"), st.n);
      let hint = ""; try { const u = JSON.parse(f.get("user") || "{}"); hint = [u.name && u.name.firstName, u.name && u.name.lastName].filter(Boolean).join(" "); } catch {}
      const u = A.upsertSocial(mm[1], pl, hint);
      return send(res, 302, "", { Location: A.safeNext(st.next), "Set-Cookie": A.setCookie(u.id), "Cache-Control": "no-store" });
    } catch (e) { console.log("sosyal giriş hatası:", mm[1], e.message); return send(res, 302, "", { Location: "/giris?hata=basarisiz" }); }
  }
  if (p === "/api/auth/register" && m === "POST") {
    if (!sameOrigin(req)) return json(res, 403, { error: "Geçersiz istek kaynağı." });
    if (limited("reg:" + ip(req), 10, 3600e3)) return json(res, 429, { error: "Çok fazla deneme. Daha sonra tekrar deneyin." });
    const b = await readBody(req, 3000); const email = clean(b.email, 120).toLowerCase(), name = clean(b.name, 90), pw = String(b.password || "");
    if (name.length < 3) return json(res, 400, { error: "Ad soyad gerekli." });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json(res, 400, { error: "Geçerli bir e-posta girin." });
    if (pw.length < 8 || pw.length > 200) return json(res, 400, { error: "Şifre en az 8 karakter olmalı." });
    if (db.prepare("SELECT 1 FROM users WHERE email=?").get(email)) return json(res, 409, { error: "Bu e-posta ile zaten hesap var. Giriş yapın." });
    const r = db.prepare("INSERT INTO users(created,email,name,pw) VALUES(?,?,?,?)").run(Date.now(), email, name, A.hashPw(pw));
    return json(res, 201, { ok: true }, { "Set-Cookie": A.setCookie(Number(r.lastInsertRowid)) });
  }
  if (p === "/api/auth/login" && m === "POST") {
    if (!sameOrigin(req)) return json(res, 403, { error: "Geçersiz istek kaynağı." });
    if (limited("lg:" + ip(req), 15, 600e3)) return json(res, 429, { error: "Çok fazla deneme. Biraz bekleyin." });
    const b = await readBody(req, 2000); const u = db.prepare("SELECT * FROM users WHERE email=?").get(clean(b.email, 120).toLowerCase());
    if (!u || !u.pw || !A.checkPw(String(b.password || ""), u.pw)) return json(res, 401, { error: "E-posta veya şifre hatalı." });
    return json(res, 200, { ok: true }, { "Set-Cookie": A.setCookie(u.id) });
  }
  if (p === "/api/auth/logout" && m === "POST") return json(res, 200, { ok: true }, { "Set-Cookie": A.clearCookie });
  if (p === "/api/me" && m === "GET" && !A.userOf(req)) return json(res, 200, { anon: true });
  if (p === "/api/me" || p === "/api/me/orders" || p === "/api/me/password") {
    const u = A.userOf(req); if (!u) return json(res, 401, { error: "Giriş gerekli." });
    if (m === "GET" && p === "/api/me") return json(res, 200, A.pub(u));
    if (m === "GET" && p === "/api/me/orders") return json(res, 200, { orders: db.prepare("SELECT * FROM orders WHERE user_id=? OR (user_id IS NULL AND lower(email)=?) ORDER BY id DESC LIMIT 100").all(u.id, u.email).map(o => orderView(o, false)) });
    if (!sameOrigin(req)) return json(res, 403, { error: "Geçersiz istek kaynağı." });
    if (m === "PATCH" && p === "/api/me") {
      const b = await readBody(req, 3000);
      db.prepare("UPDATE users SET name=?,phone=?,city=?,district=?,address=? WHERE id=?").run(clean(b.name, 90), clean(b.phone, 25), clean(b.city, 60), clean(b.district, 60), clean(b.address, 300), u.id);
      return json(res, 200, A.pub(db.prepare("SELECT * FROM users WHERE id=?").get(u.id)));
    }
    if (m === "POST" && p === "/api/me/password") {
      const b = await readBody(req, 1000); const np = String(b.password || "");
      if (np.length < 8 || np.length > 200) return json(res, 400, { error: "Şifre en az 8 karakter olmalı." });
      if (u.pw && !A.checkPw(String(b.current || ""), u.pw)) return json(res, 403, { error: "Mevcut şifre hatalı." });
      db.prepare("UPDATE users SET pw=? WHERE id=?").run(A.hashPw(np), u.id); return json(res, 200, { ok: true });
    }
  }

  // --- yönetim ---
  if (p === "/api/admin/login" && m === "POST") {
    if (!sameOrigin(req)) return json(res, 403, { error: "Geçersiz istek kaynağı." });
    if (limited("login:" + ip(req), 8, 900e3)) return json(res, 429, { error: "Çok fazla deneme. 15 dk sonra tekrar deneyin." });
    const b = await readBody(req, 2000);
    const a = crypto.createHash("sha256").update(String(b.password || "")).digest();
    const z = crypto.createHash("sha256").update(ADMIN_PASSWORD).digest();
    if (!crypto.timingSafeEqual(a, z)) return json(res, 401, { error: "Şifre hatalı." });
    const secure = req.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
    return json(res, 200, { ok: true }, { "Set-Cookie": `adm=${makeToken()}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${secure}` });
  }
  if (p.startsWith("/api/admin/")) {
    if (!isAdmin(req)) return json(res, 401, { error: "Giriş gerekli." });
    if (m !== "GET" && !sameOrigin(req)) return json(res, 403, { error: "Geçersiz istek kaynağı." });

    if (p === "/api/admin/logout" && m === "POST") {
      db.prepare("INSERT INTO site_settings(k,v) VALUES('adm_epoch',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").run(String(Number(epoch()) + 1));
      return json(res, 200, { ok: true }, { "Set-Cookie": "adm=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0" });
    }

    if (p === "/api/admin/orders" && m === "GET") {
      const st = url.searchParams.get("status");
      const rows = (st && STATUSES.includes(st) ? db.prepare("SELECT * FROM orders WHERE status=? ORDER BY id DESC LIMIT 500").all(st)
        : db.prepare("SELECT * FROM orders ORDER BY id DESC LIMIT 500").all());
      return json(res, 200, { orders: rows.map(o => orderView(o, true)), statuses: STATUSES });
    }
    if ((mm = /^\/api\/admin\/orders\/(\d+)$/.exec(p)) && m === "PATCH") {
      const b = await readBody(req, 5000); const o = db.prepare("SELECT * FROM orders WHERE id=?").get(Number(mm[1]));
      if (!o) return json(res, 404, { error: "Sipariş yok." });
      if (b.status !== undefined) {
        if (!STATUSES.includes(b.status)) return json(res, 400, { error: "Geçersiz durum." });
        if (b.status === "iptal" && o.status !== "iptal") { // stok iade
          const up = db.prepare("UPDATE products SET stock=stock+? WHERE slug=? AND stock IS NOT NULL");
          for (const it of db.prepare("SELECT slug,qty FROM order_items WHERE order_id=?").all(o.id)) up.run(it.qty, it.slug);
        }
        db.prepare("UPDATE orders SET status=? WHERE id=?").run(b.status, o.id);
        if (b.status !== o.status) mailStatus(o, b.status);
      }
      if (b.cargo_company !== undefined || b.cargo_no !== undefined) {
        const co = b.cargo_company !== undefined ? clean(b.cargo_company, 40) : o.cargo_company, no = b.cargo_no !== undefined ? clean(b.cargo_no, 60).replace(/\s+/g, "") : o.cargo_no;
        db.prepare("UPDATE orders SET cargo_company=?, cargo_no=? WHERE id=?").run(co, no, o.id);
        const cur = db.prepare("SELECT * FROM orders WHERE id=?").get(o.id);
        if (no && no !== o.cargo_no && ["kargoda", "teslim"].includes(cur.status)) mailCargo(cur);
      }
      if (b.pay_status !== undefined) {
        if (!["odendi", "bekliyor"].includes(b.pay_status)) return json(res, 400, { error: "Geçersiz ödeme durumu." });
        db.prepare("UPDATE orders SET pay_status=?, paid_at=? WHERE id=?").run(b.pay_status, b.pay_status === "odendi" ? Date.now() : null, o.id);
        if (b.pay_status === "odendi" && o.pay_status !== "odendi") mailPaid(o);
      }
      if (b.admin_note !== undefined) db.prepare("UPDATE orders SET admin_note=? WHERE id=?").run(clean(b.admin_note, 1000), o.id);
      return json(res, 200, orderView(db.prepare("SELECT * FROM orders WHERE id=?").get(o.id), true));
    }
    if (p === "/api/admin/orders.csv" && m === "GET") {
      const q = v => '"' + String(v ?? "").replace(/"/g, '""').replace(/^([=+\-@])/, "'$1") + '"';
      const lines = ["Kod;Tarih;Durum;Ad;Telefon;E-posta;İl;İlçe;Adres;Ödeme;Ödeme durumu;Ürünler;Toplam"];
      for (const o of db.prepare("SELECT * FROM orders ORDER BY id DESC").all()) {
        const its = db.prepare("SELECT title,qty,unit FROM order_items WHERE order_id=?").all(o.id).map(i => `${i.title} x${i.qty} ${i.unit}`).join(" | ");
        lines.push([o.code, new Date(o.created).toISOString(), o.status, o.name, o.phone, o.email, o.city, o.district, o.address, o.payment, o.pay_status, its, o.needs_quote ? "teklif" : o.total].map(q).join(";"));
      }
      return send(res, 200, "﻿" + lines.join("\r\n"), { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": "attachment; filename=siparisler.csv" });
    }
    const settingsView = () => {
      const c = cardCfg(), env = !!(process.env.IYZICO_API_KEY || process.env.IYZICO_SECRET_KEY);
      const mask = k => k ? (k.length > 8 ? k.slice(0, 4) + "••••" + k.slice(-3) : "••••") : "";
      return { show_credits: flag("show_credits"), banks: banks().map(x => ({ ...x, iban: ibanFmt(x.iban) })),
        card: { on: c.on, sandbox: gget("iyzico_sandbox", "1") === "1", apiKey: mask(c.apiKey), secretSet: !!c.secret, configured: c.configured, env, available: c.on && c.configured, callback: SITE_URL + "/odeme/donus", https: SITE_URL.startsWith("https://") } };
    };
    if (p === "/api/admin/settings" && m === "GET") return json(res, 200, settingsView());
    if (p === "/api/admin/settings" && m === "PATCH") {
      const b = await readBody(req, 20000);
      if (b.show_credits !== undefined) setFlag("show_credits", !!b.show_credits);
      if (b.banks !== undefined) {
        if (!Array.isArray(b.banks) || b.banks.length > 6) return json(res, 400, { error: "En fazla 6 hesap eklenebilir." });
        const out = [];
        for (const x of b.banks) {
          const iban = String(x && x.iban || "").replace(/\s+/g, "").toUpperCase(), bank = clean(x && x.bank, 60), holder = clean(x && x.holder, 90);
          if (!bank || !holder) return json(res, 400, { error: "Banka adı ve hesap sahibi gerekli." });
          if (!ibanOk(iban)) return json(res, 400, { error: (bank || "Hesap") + ": IBAN geçersiz (TR ile başlayan 26 haneli, doğru kontrol basamaklı olmalı)." });
          out.push({ bank, holder, iban, note: clean(x.note, 120) });
        }
        gset("bank_accounts", JSON.stringify(out));
      }
      if (b.card && typeof b.card === "object") {
        const c = b.card;
        if (c.apiKey !== undefined && !/^[•]/.test(String(c.apiKey)) && !String(c.apiKey).includes("••")) gset("iyzico_api", clean(c.apiKey, 120));
        if (c.secret) gset("iyzico_secret", clean(c.secret, 160));
        if (c.sandbox !== undefined) gset("iyzico_sandbox", c.sandbox ? "1" : "0");
        if (c.on !== undefined) {
          if (c.on && !cardCfg().configured) return json(res, 400, { error: "Önce iyzico API anahtarı ve gizli anahtarı kaydedin." });
          gset("card_on", c.on ? "1" : "0");
        }
      }
      return json(res, 200, settingsView());
    }
    if (p === "/api/admin/reviews" && m === "GET") {
      const rows = db.prepare("SELECT r.*, (SELECT title FROM products WHERE slug=r.slug) title, (SELECT code FROM orders WHERE id=r.order_id) code FROM reviews r ORDER BY r.id DESC LIMIT 300").all();
      return json(res, 200, { reviews: rows });
    }
    if ((mm = /^\/api\/admin\/reviews\/(\d+)$/.exec(p)) && m === "PATCH") {
      const b = await readBody(req, 500); if (!["yayinda", "red", "bekliyor"].includes(b.status)) return json(res, 400, { error: "Geçersiz durum." });
      db.prepare("UPDATE reviews SET status=? WHERE id=?").run(b.status, Number(mm[1])); return json(res, 200, { ok: true });
    }
    if ((mm = /^\/api\/admin\/reviews\/(\d+)$/.exec(p)) && m === "DELETE") { db.prepare("DELETE FROM reviews WHERE id=?").run(Number(mm[1])); return json(res, 200, { ok: true }); }
    if (p === "/api/admin/payments/check" && m === "POST") {
      const c = cardCfg(); if (!c.configured) return json(res, 400, { error: "Anahtarlar kayıtlı değil." });
      try { return json(res, 200, await pay.check(c)); } catch (e) { return json(res, 200, { ok: false, error: "iyzico'ya ulaşılamadı: " + e.message }); }
    }
    if (p === "/api/admin/mail" && m === "GET")
      return json(res, 200, { enabled: mailer.enabled(), log: db.prepare("SELECT ts,to_addr,subject,status,error FROM mail_log ORDER BY id DESC LIMIT 100").all() });
    if (p === "/api/admin/carriers" && m === "GET") return json(res, 200, { carriers: Object.keys(CARRIERS) });
    if (p === "/api/admin/stats" && m === "GET") {
      const day = new Date(); day.setHours(0, 0, 0, 0); const d0 = day.getTime(), one = db.prepare.bind(db);
      const live = "status!='iptal'";
      const cnt = (w, ...a) => Number(one(`SELECT COUNT(*) c FROM orders WHERE ${w}`).get(...a).c);
      const days = [];
      for (let i = 6; i >= 0; i--) {
        const a = d0 - i * 864e5, r = one(`SELECT COUNT(*) c, COALESCE(SUM(total),0) t FROM orders WHERE ${live} AND created>=? AND created<?`).get(a, a + 864e5);
        days.push({ date: new Date(a).toISOString().slice(0, 10), orders: Number(r.c), total: money(Number(r.t)) });
      }
      const rev = one(`SELECT COALESCE(SUM(total),0) t FROM orders WHERE ${live} AND needs_quote=0`).get().t;
      const by = {}; for (const r of one("SELECT status, COUNT(*) c FROM orders GROUP BY status").all()) by[r.status] = Number(r.c);
      const low = one("SELECT slug,title,stock FROM products WHERE active=1 AND stock IS NOT NULL AND stock<=? ORDER BY stock,title LIMIT 50").all(LOW_STOCK);
      const top = one(`SELECT i.title, SUM(i.qty) q FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.status!='iptal' GROUP BY i.slug ORDER BY q DESC LIMIT 8`).all();
      const pc = one("SELECT COUNT(*) n, SUM(active) a, SUM(price IS NULL) np, SUM(stock IS NOT NULL AND stock=0) oos FROM products").get();
      return json(res, 200, { today: cnt("created>=?", d0), new_orders: cnt("status='yeni'"), quote: cnt("needs_quote=1 AND status NOT IN ('iptal','teslim')"),
        orders_total: cnt("1=1"), revenue: money(Number(rev)), by_status: by, days, low, low_limit: LOW_STOCK, top,
        users: Number(one("SELECT COUNT(*) c FROM users").get().c), products: { total: Number(pc.n), active: Number(pc.a || 0), no_price: Number(pc.np || 0), out: Number(pc.oos || 0) }, mail: mailer.enabled() });
    }
    if (p === "/api/admin/users" && m === "GET") {
      const rows = db.prepare(`SELECT u.id,u.created,u.email,u.name,u.phone,u.city,u.pw IS NOT NULL pw,u.google_sub IS NOT NULL g,u.apple_sub IS NOT NULL a,
        (SELECT COUNT(*) FROM orders o WHERE o.user_id=u.id) n FROM users u ORDER BY u.id DESC LIMIT 1000`).all();
      return json(res, 200, { users: rows.map(r => ({ id: r.id, created: r.created, email: r.email, name: r.name, phone: r.phone, city: r.city, orders: Number(r.n), via: [r.pw && "şifre", r.g && "Google", r.a && "Apple"].filter(Boolean) })) });
    }
    if (p === "/api/admin/products" && m === "POST") {
      const b = await readBody(req, 3000); const title = clean(b.title, 120), family = clean(b.family, 40), unit = clean(b.unit, 20) || "adet";
      const grp = b.group === "Fide" ? "Fide" : b.group === "Tohum" ? "Tohum" : null;
      if (title.length < 3 || !family || !grp) return json(res, 400, { error: "Ürün adı, tür ve grup (Tohum/Fide) gerekli." });
      const num = (v, int) => v === null || v === undefined || v === "" ? null : (Number.isFinite(Number(v)) && Number(v) >= 0 && (!int || Number.isInteger(Number(v))) ? Number(v) : undefined);
      const price = num(b.price), stock = num(b.stock, true); if (price === undefined || stock === undefined) return json(res, 400, { error: "Fiyat veya stok geçersiz." });
      let base = fold(title).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "urun", slug = base, n = 2;
      while (db.prepare("SELECT 1 FROM products WHERE slug=?").get(slug)) slug = base + "-" + n++;
      db.prepare("INSERT INTO products(slug,title,grp,family,unit,img,price,stock,pack,active) VALUES(?,?,?,?,?,?,?,?,?,1)").run(slug, title, grp, family, unit, grp === "Fide" ? "fide" : "tohum", price, stock, clean(b.pack, 120));
      return json(res, 201, productRow(db.prepare("SELECT * FROM products WHERE slug=?").get(slug)));
    }
    if ((mm = /^\/api\/admin\/products\/([a-z0-9-]+)\/stock$/.exec(p)) && m === "POST") { // stok ekle / çıkar
      const b = await readBody(req, 500), d = Number(b.delta), sl = mm[1];
      const pr = db.prepare("SELECT * FROM products WHERE slug=?").get(sl);
      if (!pr) return json(res, 404, { error: "Ürün yok." });
      if (!Number.isInteger(d) || d === 0 || Math.abs(d) > 1_000_000) return json(res, 400, { error: "Miktar tam sayı olmalı." });
      const next = (pr.stock === null ? 0 : pr.stock) + d; if (next < 0) return json(res, 400, { error: "Stok sıfırın altına inemez." });
      db.prepare("UPDATE products SET stock=? WHERE slug=?").run(next, sl);
      return json(res, 200, productRow(db.prepare("SELECT * FROM products WHERE slug=?").get(sl)));
    }
    if ((mm = /^\/api\/admin\/products\/([a-z0-9-]+)$/.exec(p)) && m === "DELETE") {
      const r = db.prepare("DELETE FROM products WHERE slug=?").run(mm[1]);
      return r.changes ? json(res, 200, { ok: true }) : json(res, 404, { error: "Ürün yok." });
    }
    if (p === "/api/admin/products" && m === "GET")
      return json(res, 200, { products: db.prepare("SELECT * FROM products ORDER BY rowid").all().map(productRow) });
    if ((mm = /^\/api\/admin\/products\/([a-z0-9-]+)$/.exec(p)) && m === "PATCH") {
      const b = await readBody(req, 2000); const sl = mm[1];
      if (!db.prepare("SELECT 1 FROM products WHERE slug=?").get(sl)) return json(res, 404, { error: "Ürün yok." });
      const num = (v, int) => v === null || v === "" ? null : (Number.isFinite(Number(v)) && Number(v) >= 0 && (!int || Number.isInteger(Number(v))) ? Number(v) : undefined);
      if (b.price !== undefined) { const v = num(b.price); if (v === undefined) return json(res, 400, { error: "Fiyat geçersiz." }); db.prepare("UPDATE products SET price=? WHERE slug=?").run(v, sl); }
      if (b.stock !== undefined) { const v = num(b.stock, true); if (v === undefined) return json(res, 400, { error: "Stok geçersiz." }); db.prepare("UPDATE products SET stock=? WHERE slug=?").run(v, sl); }
      for (const [k, col, n] of [["title", "title", 120], ["family", "family", 40], ["unit", "unit", 20]]) if (b[k] !== undefined) { const v = clean(b[k], n); if (!v) return json(res, 400, { error: "Boş olamaz: " + k }); db.prepare(`UPDATE products SET ${col}=? WHERE slug=?`).run(v, sl); }
      if (b.group === "Tohum" || b.group === "Fide") db.prepare("UPDATE products SET grp=? WHERE slug=?").run(b.group, sl);
      if (b.pack !== undefined) db.prepare("UPDATE products SET pack=? WHERE slug=?").run(clean(b.pack, 120), sl);
      if (b.active !== undefined) db.prepare("UPDATE products SET active=? WHERE slug=?").run(b.active ? 1 : 0, sl);
      return json(res, 200, productRow(db.prepare("SELECT * FROM products WHERE slug=?").get(sl)));
    }
    if (p === "/api/admin/bulk-price" && m === "POST") { // aile + tür bazlı toplu fiyat
      const b = await readBody(req, 2000); const v = b.price === null || b.price === "" ? null : Number(b.price);
      if (v !== null && !(Number.isFinite(v) && v >= 0)) return json(res, 400, { error: "Fiyat geçersiz." });
      const where = [], args = [];
      if (b.group) { where.push("grp=?"); args.push(clean(b.group, 20)); }
      if (b.family) { where.push("family=?"); args.push(clean(b.family, 40)); }
      if (!where.length) return json(res, 400, { error: "Tür veya grup seçin." });
      const r = db.prepare(`UPDATE products SET price=? WHERE ${where.join(" AND ")}`).run(v, ...args);
      return json(res, 200, { changed: Number(r.changes) });
    }
  }
  return json(res, 404, { error: "Bulunamadı." });
}

// ---------- statik ----------
const PAGES = { "/hesabim": "hesabim.html", "/favoriler": "favoriler.html", "/giris": "giris.html", "/gorsel-kaynaklari": "gorseller.html", "/": "index.html", "/sepet": "sepet.html", "/siparis": "siparis.html", "/yonetim": "yonetim.html", "/kurumsal": "kurumsal.html" };
const escH = t => String(t).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function productPage(html, slug) { // arama motorları ve paylaşım önizlemesi için ürün başlığı, açıklama ve JSON-LD
  const r = db.prepare("SELECT * FROM products WHERE slug=? AND active=1").get(slug); if (!r) return html;
  const p = productRow(r), title = p.title + " · Enderun Tohum", url = SITE_URL + "/urun/" + encodeURIComponent(slug);
  const desc = `${p.title} — ${p.group === "Fide" ? "sebze fidesi" : "sebze tohumu"}. ${p.price != null ? "Fiyat: " + tl(p.price) + " / " + p.unit + ". " : ""}Kayıt olmadan sipariş, takip kodu, havale ya da kapıda ödeme.`;
  const rt = ratingMap().get(slug);
  const ld = { "@context": "https://schema.org", "@type": "Product", name: p.title, category: p.family, image: SITE_URL + p.photo, description: desc, sku: slug, brand: { "@type": "Brand", name: "Enderun Tohum" },
    offers: p.price != null ? { "@type": "Offer", url, priceCurrency: "TRY", price: p.price, availability: p.stock === 0 ? "https://schema.org/OutOfStock" : "https://schema.org/InStock" } : undefined,
    aggregateRating: rt ? { "@type": "AggregateRating", ratingValue: rt.avg, reviewCount: rt.n } : undefined };
  const ldJson = JSON.stringify(ld).replace(/</g, "\\u003c");
  return html.replace(/<title>[^<]*<\/title>/, () => "<title>" + escH(title) + "</title>")
    .replace(/(<meta name="description" content=")[^"]*"/, (m, a) => a + escH(desc) + '"')
    .replace(/(<meta property="og:title" content=")[^"]*"/, (m, a) => a + escH(title) + '"')
    .replace(/(<meta property="og:description" content=")[^"]*"/, (m, a) => a + escH(desc) + '"')
    .replace("</head>", () => `<link rel="canonical" href="${escH(url)}"><meta property="og:url" content="${escH(url)}"><meta property="og:image" content="${escH(SITE_URL + p.photo)}"><script type="application/ld+json">${ldJson}</script></head>`);
}
function serveStatic(req, res, url) {
  if (url.pathname === "/gorsel-kaynaklari" && !flag("show_credits")) return send(res, 302, "", { Location: "/" }); // yönetimden kapalı
  let rel = PAGES[url.pathname];
  if (!rel && url.pathname.startsWith("/urun/")) rel = "urun.html";
  if (!rel) {
    try { rel = decodeURIComponent(url.pathname).replace(/^\/+/, ""); } catch { return send(res, 400, "Hatalı adres"); }
  }
  const file = path.resolve(PUB, rel);
  if (!file.startsWith(PUB + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    return send(res, 404, renderHtml(fs.readFileSync(path.join(PUB, "404.html"), "utf8")), { "Content-Type": MIME[".html"] });
  }
  const ext = path.extname(file);
  // html/css/js/svg: her seferinde doğrula (ETag ile 304) → güncelleme anında görünür; görseller 1 gün önbellekte
  const revalidate = [".html", ".css", ".js", ".svg", ".json"].includes(ext);
  const cache = revalidate ? "no-cache" : "public, max-age=86400";
  if (revalidate && ext !== ".html") {
    const st = fs.statSync(file), etag = '"' + st.size.toString(36) + "-" + Math.floor(st.mtimeMs).toString(36) + '"';
    if (req.headers["if-none-match"] === etag) return send(res, 304, "", { ETag: etag, "Cache-Control": cache });
    return send(res, 200, fs.readFileSync(file), { "Content-Type": MIME[ext] || "application/octet-stream", "Cache-Control": cache, ETag: etag });
  }
  if (ext === ".html") {
    let html = renderHtml(fs.readFileSync(file, "utf8"));
    if (url.pathname.startsWith("/urun/")) { try { html = productPage(html, decodeURIComponent(url.pathname.slice(6)).replace(/\/$/, "")); } catch {} }
    return send(res, 200, html, { "Content-Type": MIME[ext], "Cache-Control": cache });
  }
  send(res, 200, fs.readFileSync(file), { "Content-Type": MIME[ext] || "application/octet-stream", "Cache-Control": cache });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://x");
    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/") || url.pathname === "/odeme/donus") return await api(req, res, url);
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "Yöntem yok");
    if (url.pathname === "/robots.txt" && DEMO) return send(res, 200, "User-agent: *\nDisallow: /\n", { "Content-Type": "text/plain; charset=utf-8" });
    if (url.pathname === "/robots.txt") return send(res, 200, `User-agent: *\nDisallow: /yonetim\nDisallow: /api/\nDisallow: /auth/\nDisallow: /sepet\nDisallow: /hesabim\nDisallow: /odeme/\nSitemap: ${SITE_URL}/sitemap.xml\n`, { "Content-Type": "text/plain; charset=utf-8" });
    if (url.pathname === "/sitemap.xml") {
      const urls = ["/", "/kurumsal", "/siparis", "/giris", ...db.prepare("SELECT slug FROM products WHERE active=1 ORDER BY rowid").all().map(r => "/urun/" + encodeURIComponent(r.slug))];
      return send(res, 200, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `<url><loc>${escH(SITE_URL + u)}</loc></url>`).join("\n")}\n</urlset>\n`, { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" });
    }
    serveStatic(req, res, url);
  } catch (e) {
    if (e.status) return json(res, e.status, { error: e.message }, e.status === 413 ? { Connection: "close" } : {});
    console.error(e); json(res, 500, { error: "Sunucu hatası." });
  }
});
if (require.main === module) server.listen(PORT, () => console.log("Enderun Tohum: http://localhost:" + PORT));
module.exports = { server, db };
