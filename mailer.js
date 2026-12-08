"use strict";
// Bağımlılıksız minimal SMTP istemcisi (SMTPS 465 / STARTTLS 587, AUTH LOGIN/PLAIN).
const net = require("node:net");
const tls = require("node:tls");

const cfg = () => ({
  host: process.env.SMTP_HOST || "", port: Number(process.env.SMTP_PORT || 465),
  user: process.env.SMTP_USER || "", pass: process.env.SMTP_PASS || "",
  from: process.env.MAIL_FROM || process.env.SMTP_USER || "",
});
const enabled = () => { const c = cfg(); return !!(c.host && c.from); };

const addr = s => { const m = /<([^<>\s]+)>/.exec(s); return (m ? m[1] : s).trim(); };
const safe = s => String(s).replace(/[\r\n]+/g, " ");
const b64 = s => Buffer.from(s, "utf8").toString("base64");
const encWord = s => /^[\x20-\x7e]*$/.test(s) ? safe(s) : "=?UTF-8?B?" + b64(safe(s)) + "?=";

function build({ from, to, subject, text }) {
  const body = b64(text).replace(/(.{76})/g, "$1\r\n");
  const host = addr(from).split("@")[1] || "localhost";
  return ["From: " + safe(from), "To: " + safe(to), "Subject: " + encWord(subject), "Date: " + new Date().toUTCString(),
    "Message-ID: <" + Date.now() + "." + Math.random().toString(36).slice(2) + "@" + host + ">", "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: base64", "", body, ""].join("\r\n");
}

function session(c, message, rcpt) {
  return new Promise((resolve, reject) => {
    let sock, buf = "", waiter = null, queued = [], done = false, tlsUp = c.port === 465 || process.env.SMTP_SECURE === "1";
    const fail = e => { if (!done) { done = true; try { sock && sock.destroy(); } catch {} reject(e); } };
    const timer = setTimeout(() => fail(new Error("SMTP zaman aşımı")), 30000);
    const feed = d => {
      buf += d.toString("utf8");
      for (;;) { // tam yanıt: son satır "NNN " ile başlar
        const lines = buf.split("\r\n"); if (lines.length < 2) return;
        const last = lines.slice(0, -1).findIndex(l => /^\d{3} /.test(l));
        if (last === -1) return;
        const reply = lines.slice(0, last + 1); buf = lines.slice(last + 1).join("\r\n");
        const txt = reply.join("\n"); if (waiter) { const w = waiter; waiter = null; w(txt); } else queued.push(txt);
      }
    };
    const read = () => new Promise(r => { if (queued.length) r(queued.shift()); else waiter = r; });
    const cmd = async (line, ok) => {
      sock.write(line + "\r\n"); const r = await read();
      if (!ok.includes(r[0] + "")) throw new Error("SMTP: " + r.slice(0, 160)); return r;
    };
    const attach = s => { sock = s; s.on("data", feed); s.on("error", fail); s.on("close", () => { if (!done) fail(new Error("SMTP bağlantısı kapandı")); }); };
    const run = async () => {
      let g = await read(); if (g[0] !== "2") throw new Error("SMTP selam: " + g.slice(0, 100));
      let ehlo = await cmd("EHLO enderun-tohum", "2");
      if (!tlsUp) {
        await cmd("STARTTLS", "2");
        const plain = sock; plain.removeAllListeners("data"); plain.removeAllListeners("close"); plain.removeAllListeners("error");
        const secure = tls.connect({ socket: plain, servername: c.host }); buf = ""; attach(secure);
        await new Promise((res, rej) => { secure.once("secureConnect", res); secure.once("error", rej); });
        ehlo = await cmd("EHLO enderun-tohum", "2");
      }
      if (c.user) {
        if (/AUTH[^\n]*PLAIN/i.test(ehlo)) await cmd("AUTH PLAIN " + b64("\0" + c.user + "\0" + c.pass), "2");
        else { await cmd("AUTH LOGIN", "3"); await cmd(b64(c.user), "3"); await cmd(b64(c.pass), "2"); }
      }
      await cmd("MAIL FROM:<" + addr(c.from) + ">", "2");
      await cmd("RCPT TO:<" + addr(rcpt) + ">", "2");
      await cmd("DATA", "3");
      sock.write(message.replace(/^\./gm, "..") + "\r\n.\r\n"); const r = await read();
      if (r[0] !== "2") throw new Error("SMTP veri: " + r.slice(0, 160));
      try { sock.write("QUIT\r\n"); } catch {}
    };
    const go = () => run().then(() => { done = true; clearTimeout(timer); sock.end(); resolve(); }, e => { clearTimeout(timer); fail(e); });
    if (tlsUp) { const s = tls.connect({ host: c.host, port: c.port, servername: c.host }); attach(s); s.once("secureConnect", go); }
    else { const s = net.connect({ host: c.host, port: c.port }); attach(s); s.once("connect", go); }
  });
}

// Gönderim: asla istek akışını bekletmez/bozmaz; sonuç log fonksiyonuna yazılır.
async function sendMail({ to, subject, text }, log) {
  const c = cfg();
  if (!enabled()) { log && log(to, subject, "atlandi", "SMTP ayarlı değil"); return false; }
  const msg = build({ from: c.from, to, subject, text });
  let err;
  for (let i = 0; i < 3; i++) {
    try { await session(c, msg, to); log && log(to, subject, "gonderildi", ""); return true; }
    catch (e) { err = e; await new Promise(r => setTimeout(r, 2000 * (i + 1))); }
  }
  log && log(to, subject, "hata", String(err && err.message).replace(c.pass || "\u0000", "***").slice(0, 300));
  return false;
}
module.exports = { sendMail, enabled, build };
