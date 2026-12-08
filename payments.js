"use strict";
// iyzico Checkout Form istemcisi (bağımlılıksız). Kart bilgisi sitemize hiç gelmez: müşteri iyzico'nun güvenli
// ödeme sayfasında öder, sonuç callback + sunucudan sunucuya doğrulama ile alınır.
const crypto = require("node:crypto");

const SANDBOX = "https://sandbox-api.iyzipay.com", LIVE = "https://api.iyzipay.com";
const baseUrl = (sandbox, override) => (override || (sandbox ? SANDBOX : LIVE)).replace(/\/+$/, "");

// IYZWSv2: imza = HMAC-SHA256(secret, randomKey + uriPath + gövde) (hex)
function sign(apiKey, secret, uriPath, body, rnd = crypto.randomBytes(8).toString("hex") + Date.now()) {
  const sig = crypto.createHmac("sha256", secret).update(rnd + uriPath + body).digest("hex");
  const auth = "apiKey:" + apiKey + "&randomKey:" + rnd + "&signature:" + sig;
  return { Authorization: "IYZWSv2 " + Buffer.from(auth).toString("base64"), "x-iyzi-rnd": rnd };
}

async function call(cfg, uriPath, payload) {
  const body = JSON.stringify(payload);
  const r = await fetch(baseUrl(cfg.sandbox, cfg.baseUrl) + uriPath, {
    method: "POST", signal: AbortSignal.timeout(20000),
    headers: { "Content-Type": "application/json", Accept: "application/json", ...sign(cfg.apiKey, cfg.secret, uriPath, body) }, body,
  });
  let d; try { d = await r.json(); } catch { d = {}; }
  return d;
}

const price = n => (Math.round(n * 100) / 100).toFixed(2).replace(/\.?0+$/, "") || "0";
const parts = full => { const w = String(full).trim().split(/\s+/); const last = w.length > 1 ? w.pop() : "-"; return [w.join(" ") || "-", last]; };

// Ödeme formu başlat → { token, url }
async function initialize(cfg, o, callbackUrl, clientIp) {
  const [first, last] = parts(o.name);
  const addr = o.address + ", " + o.district;
  // sepet kalemleri + kargo: toplamları price ile birebir eşit olmalı (kuruş farkı ödemeyi reddeder)
  const basket = o.items.map((i, n) => ({ id: "B" + (n + 1), name: String(i.title).slice(0, 80), category1: "Tohum ve Fide", itemType: "PHYSICAL", price: price(i.price * i.qty) }));
  if (o.shipping > 0) basket.push({ id: "KARGO", name: "Kargo", category1: "Kargo", itemType: "VIRTUAL", price: price(o.shipping) });
  const sum = basket.reduce((s, b) => s + Number(b.price), 0);
  const total = Math.round(sum * 100) / 100;
  const d = await call(cfg, "/payment/iyzipos/checkoutform/initialize/auth/ecom", {
    locale: "tr", conversationId: o.code, price: price(total), paidPrice: price(total), currency: "TRY", basketId: o.code,
    paymentGroup: "PRODUCT", callbackUrl, enabledInstallments: [1],
    buyer: { id: "M" + o.code, name: first, surname: last, gsmNumber: o.phone, email: o.email, identityNumber: "11111111111",
      registrationAddress: addr, ip: clientIp || "85.34.78.112", city: o.city, country: "Turkey" },
    shippingAddress: { contactName: o.name, city: o.city, country: "Turkey", address: addr },
    billingAddress: { contactName: o.name, city: o.city, country: "Turkey", address: addr },
    basketItems: basket,
  });
  if (d.status !== "success" || !d.token) throw new Error(d.errorMessage || "Ödeme sayfası açılamadı.");
  return { token: d.token, url: d.paymentPageUrl, total };
}

// Sonucu sunucudan doğrula (callback'e güvenme)
async function retrieve(cfg, token) {
  const d = await call(cfg, "/payment/iyzipos/checkoutform/auth/ecom/detail", { locale: "tr", token });
  return { ok: d.status === "success" && d.paymentStatus === "SUCCESS", code: d.conversationId || d.basketId || "", paid: Number(d.paidPrice), paymentId: d.paymentId || "", error: d.errorMessage || "" };
}

// bağlantı/anahtar sınaması: sahte token ile detay çağrısı. Yetki hatası (1000 serisi) anahtarın geçersiz olduğunu gösterir.
async function check(cfg) {
  const d = await call(cfg, "/payment/iyzipos/checkoutform/auth/ecom/detail", { locale: "tr", token: "baglanti-sinamasi" });
  const msg = String(d.errorMessage || "");
  if (/imza|signature|api|anahtar|key|yetki|authorization/i.test(msg) && d.status !== "success") return { ok: false, error: msg };
  return { ok: true, note: msg || "Bağlantı ve anahtarlar geçerli." };
}

module.exports = { initialize, retrieve, check, sign, price, SANDBOX, LIVE };
