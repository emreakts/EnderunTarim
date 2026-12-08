"use strict";
(async function () {
  const { products, shipping } = await E.products();
  const by = new Map(products.map(p => [p.slug, p]));
  const itemsBox = document.getElementById("items"), sumBox = document.getElementById("sum");
  const form = document.getElementById("order-form"), err = document.getElementById("error"), submit = document.getElementById("submit");
  let hasQuote = false, cardOk = false; // kartla ödeme: yönetimden açıksa ve sepette teklifli ürün yoksa görünür
  function syncCard() {
    const pc = document.getElementById("pc-kart"), on = cardOk && !hasQuote; pc.hidden = !on;
    if (!on && form.elements.payment.value === "kart") form.querySelector('input[name=payment][value=havale]').checked = true;
    submit.lastChild.textContent = form.elements.payment.value === "kart" ? "Ödemeye geç" : "Siparişi tamamla";
  }
  form.addEventListener("change", e => { if (e.target.name === "payment") syncCard(); });
  fetch("/api/payment-info").then(r => r.json()).then(i => { cardOk = !!i.kart; syncCard(); }).catch(() => {});

  function lines() {
    let c = E.cart().filter(i => by.has(i.slug));
    for (const i of c) { const p = by.get(i.slug); if (p.stock != null) i.qty = Math.min(i.qty, p.stock); }
    c = c.filter(i => i.qty > 0); E.save(c); return c;
  }
  function render() {
    const c = lines(); itemsBox.replaceChildren(); sumBox.replaceChildren();
    document.getElementById("empty").hidden = c.length > 0; document.getElementById("filled").hidden = c.length === 0;
    let sub = 0, quote = false;
    for (const i of c) {
      const p = by.get(i.slug); const row = E.el("div", "line-item");
      const im = document.createElement("img"); im.src = E.thumb(p); im.alt = "";
      const mid = E.el("div"); const a = E.el("a", "", p.title); a.href = "/urun/" + p.slug; a.style.fontWeight = "600";
      mid.append(a, E.el("small", "", E.money(p.price) + (p.price != null ? " / " + p.unit : "")));
      const rm = E.el("button", "rm", "Kaldır"); rm.type = "button"; rm.onclick = () => { E.save(E.cart().filter(x => x.slug !== i.slug)); render(); };
      mid.append(rm);
      const right = E.el("div"); right.style.textAlign = "right";
      const q = E.el("div", "qty"); const m = E.el("button", "", "−"), pl = E.el("button", "", "+"), inp = document.createElement("input");
      m.type = pl.type = "button"; inp.type = "number"; inp.min = 1; inp.max = p.stock != null ? p.stock : 1000000; inp.value = i.qty; inp.setAttribute("aria-label", p.title + " miktarı");
      const set = n => { n = Math.max(1, Math.min(Number(inp.max), Math.floor(n) || 1)); const cc = E.cart(); const f = cc.find(x => x.slug === i.slug); if (f) f.qty = n; E.save(cc); render(); };
      m.onclick = () => set(i.qty - 1); pl.onclick = () => set(i.qty + 1); inp.onchange = () => set(Number(inp.value));
      q.append(m, inp, pl); right.append(q);
      right.append(E.el("div", "muted", p.price == null ? "Teklif" : E.fmt.format(p.price * i.qty)));
      row.append(im, mid, right); itemsBox.append(row);
      if (p.price == null) quote = true; else sub += p.price * i.qty;
    }
    const ship = quote || !shipping.fee || (shipping.freeOver && sub >= shipping.freeOver) ? 0 : shipping.fee;
    const add = (k, v, cls) => { const d = E.el("div", "sum" + (cls ? " " + cls : "")); d.append(E.el("span", "", k), E.el("span", "", v)); sumBox.append(d); };
    add("Ara toplam", quote && !sub ? "Teklifle netleşir" : E.fmt.format(sub));
    add("Kargo", quote ? "Teklifle netleşir" : ship ? E.fmt.format(ship) : "Ücretsiz");
    add("Toplam", quote ? (sub ? E.fmt.format(sub) + " + teklifli ürünler" : "Teklifle netleşir") : E.fmt.format(sub + ship), "total");
    document.getElementById("quote-note").hidden = !quote; hasQuote = quote; syncCard();
  }
  form.onsubmit = async e => {
    e.preventDefault(); err.hidden = true; submit.disabled = true;
    const fd = Object.fromEntries(new FormData(form));
    try {
      const r = await fetch("/api/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...fd, items: lines() }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Sipariş oluşturulamadı.");
      E.save([]); location.href = d.pay_url || "/siparis?kod=" + d.code + "&yeni=1";
    } catch (x) { err.textContent = x.message; err.hidden = false; submit.disabled = false; }
  };
  fetch("/api/me").then(r => r.json()).then(u => { document.getElementById("login-nudge").hidden = !(u && u.anon); if (u && !u.anon) for (const k of ["name", "phone", "email", "city", "district", "address"]) if (form.elements[k] && !form.elements[k].value) form.elements[k].value = u[k] || ""; }).catch(() => {});
  const dt = form.elements.date; if (dt) dt.min = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  render();
})();
