"use strict";
(async function () {
  const root = document.getElementById("result"), form = document.getElementById("find"), params = new URLSearchParams(location.search);
  const LABEL = { yeni: "Alındı", onaylandi: "Onaylandı", hazirlaniyor: "Hazırlanıyor", kargoda: "Kargoda", teslim: "Teslim edildi", iptal: "İptal edildi" };
  const FLOW = ["yeni", "onaylandi", "hazirlaniyor", "kargoda", "teslim"];
  async function show(code) {
    root.replaceChildren();
    if (!/^ET-[0-9A-F]{10}$/.test(code)) { root.append(E.el("p", "alert", "Sipariş kodu ET-XXXXXXXXXX biçiminde olmalı.")); return; }
    const r = await fetch("/api/orders/" + code); const o = await r.json();
    if (!r.ok) { root.append(E.el("p", "alert", o.error || "Hata")); return; }
    const box = E.el("div", "panel");
    if (params.get("yeni")) {
      const ok = E.el("div", "ok"); ok.append(E.el("strong", "", "Siparişiniz alındı. "), E.el("span", "", "Bu kodu saklayın: " + o.code));
      if (o.payment === "havale") ok.append(E.el("p", "", "Havale / EFT açıklamasına sipariş kodunuzu yazın. Hesap bilgileri e-posta ile iletilir."));
      box.append(ok);
    }
    const h = E.el("h2", "", "Sipariş " + o.code); box.append(h);
    box.append(E.el("span", "status " + o.status, LABEL[o.status] || o.status));
    if (o.status !== "iptal") {
      const s = E.el("div", "steps"); const idx = FLOW.indexOf(o.status);
      FLOW.forEach((k, i) => s.append(E.el("span", i <= idx ? "on" : "", LABEL[k]))); box.append(s);
    }
    box.append(E.el("p", "muted", new Date(o.created).toLocaleString("tr-TR") + " · " + o.district + ", " + o.city + " · " + (o.payment === "havale" ? "Havale / EFT" : "Kapıda ödeme")));
    if (o.cargo_no) {
      const cg = E.el("div", "cargo-box"); cg.append(E.icon("truck"), E.el("div", "", ""));
      const d = cg.lastChild; d.append(E.el("strong", "", (o.cargo_company || "Kargo") + " takip no: "), E.el("span", "mono", o.cargo_no));
      const copy = E.el("button", "mini", "Kopyala"); copy.type = "button"; copy.onclick = () => { navigator.clipboard && navigator.clipboard.writeText(o.cargo_no).then(() => E.toast("Takip numarası kopyalandı")); }; d.append(copy);
      fetch("/api/carriers").then(r => r.json()).then(c => { const u = c[o.cargo_company]; if (u) { const a = E.el("a", "mini", "Kargoyu takip et"); a.href = u + encodeURIComponent(o.cargo_no); a.target = "_blank"; a.rel = "noopener"; d.append(a); } }).catch(() => {});
      box.append(cg);
    }
    const t = document.createElement("table"); t.innerHTML = "<thead><tr><th>Ürün</th><th>Miktar</th><th>Tutar</th></tr></thead>";
    const tb = document.createElement("tbody");
    for (const i of o.items) { const tr = document.createElement("tr"); for (const v of [i.title, i.qty + " " + i.unit, i.price == null ? "Teklif" : E.fmt.format(i.price * i.qty)]) tr.append(E.el("td", "", v)); tb.append(tr); }
    t.append(tb); box.append(t);
    box.append(E.el("p", "", o.needs_quote ? "Bazı ürünlerin fiyatı teklifle netleşir; satış ekibi sizinle iletişime geçecek." : "Toplam: " + E.fmt.format(o.total) + (o.shipping ? " (kargo dahil)" : "")));
    root.append(box);
  }
  form.onsubmit = e => { e.preventDefault(); const c = form.code.value.trim().toUpperCase(); history.replaceState(null, "", "/siparis?kod=" + encodeURIComponent(c)); params.delete("yeni"); show(c); };
  if (params.get("kod")) { form.code.value = params.get("kod"); show(params.get("kod").toUpperCase()); }
})();
