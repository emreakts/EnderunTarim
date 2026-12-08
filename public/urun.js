"use strict";
(async function () {
  const slug = decodeURIComponent(location.pathname.replace(/^\/urun\//, "").replace(/\/$/, ""));
  const { products } = await E.products();
  const p = products.find(x => x.slug === slug), root = document.getElementById("detail");
  if (!p) { document.title = "Ürün bulunamadı · Enderun Tohum"; root.replaceChildren(E.el("h1", "", "Ürün bulunamadı")); return; }
  document.title = p.title + " · Enderun Tohum";
  const og = document.querySelector('meta[property="og:title"]'); if (og) og.content = document.title;
  const cf = document.getElementById("crumb-fam"); const fa = E.el("a", "", p.family); fa.href = "/?tur=" + encodeURIComponent(p.family) + "#katalog"; cf.replaceChildren(fa, document.createTextNode(" / " + p.title));
  const fig = E.el("figure"); const im = document.createElement("img"); im.src = E.img(p); im.alt = p.family + " için temsili görsel";
  fig.append(im, E.el("figcaption", "", "Temsili görsel"));
  const info = E.el("div");
  info.append(E.el("div", "eyebrow", p.group === "Fide" ? "Sebze fideleri" : "Sebze tohumları"), E.el("h1", "", p.title));
  info.append(E.el("p", "muted", "Miktarı " + p.unit + " olarak belirleyin. Paket içeriği ve teslimat koşulları siparişinizle birlikte teyit edilir."));
  const dl = E.el("dl");
  const rows = [["Ürün grubu", p.family], ["Satış birimi", p.unit], ["Birim fiyat", E.money(p.price)]];
  if (p.pack) rows.push(["Paket içeriği", p.pack]);
  if (p.stock != null) rows.push(["Stok", p.stock === 0 ? "Stokta yok" : p.stock + " " + p.unit]);
  for (const [k, v] of rows) { const d = E.el("div"); d.append(E.el("dt", "", k), E.el("dd", "", v)); dl.append(d); }
  const qty = E.el("div", "qty"); const minus = E.el("button", "", "−"), plus = E.el("button", "", "+"), inp = document.createElement("input");
  minus.type = plus.type = "button"; minus.setAttribute("aria-label", "Azalt"); plus.setAttribute("aria-label", "Artır");
  inp.type = "number"; inp.min = 1; inp.max = p.stock != null ? p.stock : 1000000; inp.value = 1; inp.setAttribute("aria-label", "Miktar");
  const val = () => Math.max(1, Math.min(Number(inp.max), Math.floor(Number(inp.value)) || 1));
  minus.onclick = () => { inp.value = Math.max(1, val() - 1); }; plus.onclick = () => { inp.value = val() + 1; };
  qty.append(minus, inp, plus);
  const add = E.el("button", "btn pine lg"); add.type = "button"; add.disabled = p.stock === 0; add.append(E.icon("bag"), document.createTextNode(p.stock === 0 ? "Stokta yok" : "Sepete ekle"));
  add.onclick = () => { E.add(p.slug, val()); E.toast("Sepete eklendi", { text: "Sepete git", href: "/sepet" }); };
  const act = E.el("div", "buyrow"); act.append(qty, add);
  const perks = E.el("ul", "perks");
  for (const t of ["Kayıt olmadan sipariş verin", "Sipariş sonrası takip kodu e-postanıza gelir", "Havale / EFT ya da kapıda ödeme"]) { const li = E.el("li"); li.append(E.icon("check"), document.createTextNode(t)); perks.append(li); }
  const wa = E.el("a", "askwa"); wa.href = "https://wa.me/905307757154?text=" + encodeURIComponent("Merhaba, \"" + p.title + "\" hakkında bilgi almak istiyorum.");
  wa.target = "_blank"; wa.rel = "noopener"; wa.append(E.icon("wa"), document.createTextNode("Bu ürün hakkında WhatsApp'tan sorun"));
  const share = E.el("button", "mini sharebtn"); share.type = "button"; share.append(E.icon("share"), document.createTextNode("Paylaş"));
  share.onclick = async () => { const data = { title: p.title, url: location.href }; try { if (navigator.share) await navigator.share(data); else { await navigator.clipboard.writeText(location.href); E.toast("Bağlantı kopyalandı"); } } catch {} };
  const tools = E.el("div", "prodtools"); tools.append(E.favBtn(p, true), share);
  info.append(dl, act, tools, perks, wa);
  root.replaceChildren(fig, info);
  fetch("/api/reviews/" + encodeURIComponent(slug)).then(r => r.json()).then(d => {
    const sum = document.getElementById("rev-sum"), list = document.getElementById("rev-list");
    if (!d.count) { sum.append(E.el("p", "muted", "Henüz değerlendirme yok. Ürünü teslim alan müşterilerimiz, sipariş takip sayfasından yorum yazabilir.")); return; }
    const big = E.el("div", "rev-big"); big.append(E.el("strong", "", d.avg.toFixed(1)), E.el("span", "stars", E.stars(d.avg)), E.el("small", "", d.count + " değerlendirme")); sum.append(big);
    for (const r of d.reviews) { const c = E.el("article", "rev"); const h = E.el("header"); h.append(E.el("span", "stars", E.stars(r.rating)), E.el("b", "", r.name), E.el("small", "", new Date(r.created).toLocaleDateString("tr-TR"))); c.append(h, E.el("p", "", r.text), E.el("small", "verified", "✓ Doğrulanmış alıcı")); list.append(c); }
  }).catch(() => {});
  const rel = products.filter(x => x.family === p.family && x.slug !== p.slug).sort((a, b) => (a.group === p.group ? -1 : 1) - (b.group === p.group ? -1 : 1)).slice(0, 4);
  if (rel.length) { const box = document.getElementById("related"); for (const r of rel) box.append(E.card(r)); document.getElementById("related-wrap").hidden = false; }
})();
