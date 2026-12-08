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
    const box = E.el("article", "otrack");
    const od = params.get("odeme");
    if (od === "ok") { const ok = E.el("div", "ok"); ok.append(E.icon("check"), E.el("div", "", "")); ok.lastChild.append(E.el("strong", "", "Ödemeniz alındı. "), E.el("span", "", "Teşekkür ederiz, siparişiniz hazırlanıyor.")); box.append(ok); }
    if (od === "hata") box.append(E.el("div", "alert", "Ödeme tamamlanamadı. Aşağıdaki düğmeyle tekrar deneyebilir ya da bizimle iletişime geçebilirsiniz."));
    if (params.get("yeni")) {
      const ok = E.el("div", "ok"); ok.append(E.icon("check"), E.el("div", "", ""));
      ok.lastChild.append(E.el("strong", "", "Siparişiniz alındı! "), E.el("span", "", "Bu kodu saklayın: " + o.code));
      if (o.payment === "havale" && !(o.banks && o.banks.length)) ok.lastChild.append(E.el("p", "", "Havale / EFT açıklamasına sipariş kodunuzu yazın. Hesap bilgileri e-posta ile iletilir."));
      box.append(ok);
    }
    const head = E.el("header", "ot-head"); const hl = E.el("div");
    hl.append(E.el("small", "", "Sipariş kodu"), E.el("h2", "mono", o.code), E.el("span", "muted", new Date(o.created).toLocaleString("tr-TR")));
    const cp = E.el("button", "mini", "Kodu kopyala"); cp.type = "button"; cp.onclick = () => navigator.clipboard && navigator.clipboard.writeText(o.code).then(() => E.toast("Sipariş kodu kopyalandı"));
    const hr = E.el("div", "ot-right"); hr.append(E.el("span", "pill " + o.status, LABEL[o.status] || o.status), cp); head.append(hl, hr); box.append(head);
    if (o.status === "iptal") box.append(E.el("div", "alert", "Bu sipariş iptal edildi. Sorularınız için bizimle iletişime geçebilirsiniz."));
    else {
      const idx = FLOW.indexOf(o.status), tl = E.el("ol", "timeline");
      FLOW.forEach((k, n) => { const li = E.el("li", n < idx ? "done" : n === idx ? "now" : ""); const dot = E.el("span", "dot"); if (n < idx || (n === idx && k === "teslim")) dot.append(E.icon("check")); else dot.textContent = String(n + 1);
        li.append(dot, E.el("b", "", LABEL[k])); tl.append(li); });
      box.append(tl);
    }
    const info = E.el("div", "ot-info");
    for (const [ic, t, v] of [["pin", "Teslimat", o.district + ", " + o.city], ["list", "Ödeme", (o.payment === "havale" ? "Havale / EFT" : o.payment === "kart" ? "Kredi / banka kartı" : "Kapıda ödeme") + (o.payment !== "kapida" ? (o.pay_status === "odendi" ? " · ödendi ✓" : " · ödeme bekleniyor") : "")], ["truck", "Hedef teslim", o.target_date ? new Date(o.target_date).toLocaleDateString("tr-TR") : "Belirtilmedi"]]) {
      const c = E.el("div"); c.append(E.icon(ic)); const d = E.el("div"); d.append(E.el("small", "", t), E.el("strong", "", v)); c.append(d); info.append(c);
    }
    box.append(info);
    if (o.cargo_no) {
      const cg = E.el("div", "cargo-box"); cg.append(E.icon("truck"), E.el("div", "", ""));
      const d = cg.lastChild; d.append(E.el("strong", "", (o.cargo_company || "Kargo") + " takip no: "), E.el("span", "mono", o.cargo_no));
      const copy = E.el("button", "mini", "Kopyala"); copy.type = "button"; copy.onclick = () => { navigator.clipboard && navigator.clipboard.writeText(o.cargo_no).then(() => E.toast("Takip numarası kopyalandı")); }; d.append(copy);
      fetch("/api/carriers").then(r => r.json()).then(c => { const u = c[o.cargo_company]; if (u) { const a = E.el("a", "mini", "Kargoyu takip et"); a.href = u + encodeURIComponent(o.cargo_no); a.target = "_blank"; a.rel = "noopener"; d.append(a); } }).catch(() => {});
      box.append(cg);
    }
    if (o.banks && o.banks.length) {
      const bk = E.el("div", "bank-box"); bk.append(E.el("h3", "", "Havale / EFT bilgileri"), E.el("p", "muted", "Açıklama kısmına sipariş kodunuzu yazın: " + o.code));
      for (const b of o.banks) {
        const c = E.el("div", "bank-card"), d = E.el("div"); d.append(E.el("strong", "", b.bank), E.el("small", "", b.holder + (b.note ? " · " + b.note : "")), E.el("span", "mono", b.iban));
        const cp = E.el("button", "mini", "IBAN'ı kopyala"); cp.type = "button"; cp.onclick = () => navigator.clipboard && navigator.clipboard.writeText(b.iban.replace(/\s/g, "")).then(() => E.toast("IBAN kopyalandı"));
        c.append(d, cp); bk.append(c);
      }
      box.append(bk);
    }
    if (o.payment === "kart" && o.pay_status !== "odendi" && o.status !== "iptal") {
      const pb = E.el("button", "btn pine lg", o.pay_status === "basarisiz" ? "Ödemeyi tekrar dene" : "Kartla öde"); pb.type = "button";
      pb.onclick = async () => { pb.disabled = true; try { const r = await fetch("/api/orders/" + o.code + "/pay", { method: "POST" }); const d = await r.json(); if (!r.ok) throw new Error(d.error); location.href = d.pay_url; } catch (x) { E.toast(x.message || "Hata", null); pb.disabled = false; } };
      box.append(pb);
    }
    const list = E.el("ul", "ot-items"); box.append(E.el("h3", "", "Ürünler"), list);
    const photos = {}; try { for (const p of (await E.products()).products) photos[p.slug] = E.thumb(p); } catch {}
    for (const i of o.items) {
      const li = E.el("li"); if (photos[i.slug]) { const im = document.createElement("img"); im.src = photos[i.slug]; im.alt = ""; im.loading = "lazy"; li.append(im); }
      const n = E.el("div"); n.append(E.el("strong", "", i.title), E.el("small", "", i.qty + " " + i.unit + (i.price == null ? "" : " × " + E.fmt.format(i.price))));
      li.append(n, E.el("span", "amt", i.price == null ? "Teklif" : E.fmt.format(i.price * i.qty))); list.append(li);
    }
    if (o.status === "teslim") { // teslim edilen ürünler için doğrulanmış yorum
      const rb = E.el("div", "rev-box"); rb.append(E.el("h3", "", "Ürünleri değerlendirin"), E.el("p", "muted", "Yorumunuz, siparişte kullandığınız e-posta ile doğrulanır ve onaydan sonra yayınlanır."));
      for (const i of o.items) {
        const row = E.el("div", "rev-item"), btn = E.el("button", "mini", "Yorum yaz"); btn.type = "button"; row.append(E.el("strong", "", i.title), btn); rb.append(row);
        btn.onclick = () => {
          btn.disabled = true; const f = E.el("form", "rev-form flow"); let rating = 5;
          const stars = E.el("div", "starpick"); stars.setAttribute("role", "radiogroup"); stars.setAttribute("aria-label", "Puan");
          const draw = () => stars.querySelectorAll("button").forEach((x, n) => { x.textContent = n < rating ? "★" : "☆"; x.setAttribute("aria-checked", String(n + 1 === rating)); });
          for (let n = 1; n <= 5; n++) { const sb = E.el("button", "", "★"); sb.type = "button"; sb.setAttribute("role", "radio"); sb.setAttribute("aria-label", n + " yıldız"); sb.onclick = () => { rating = n; draw(); }; stars.append(sb); }
          draw();
          const em = document.createElement("input"); em.type = "email"; em.required = true; em.placeholder = "Sipariş e-postanız"; em.setAttribute("aria-label", "Sipariş e-postanız"); em.maxLength = 120;
          const tx = document.createElement("textarea"); tx.required = true; tx.rows = 3; tx.maxLength = 600; tx.placeholder = "Ürün nasıldı?"; tx.setAttribute("aria-label", "Yorumunuz");
          const msg = E.el("p", "alert"); msg.hidden = true; const go = E.el("button", "btn pine", "Gönder"); go.type = "submit";
          f.append(stars, em, tx, msg, go); row.after(f);
          f.onsubmit = async e => { e.preventDefault(); go.disabled = true; msg.hidden = true;
            try { const r = await fetch("/api/reviews", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: o.code, email: em.value, slug: i.slug, rating, text: tx.value }) }); const d = await r.json(); if (!r.ok) throw new Error(d.error);
              f.replaceChildren(E.el("p", "ok-note", d.message)); } catch (x) { msg.textContent = x.message || "Gönderilemedi"; msg.hidden = false; go.disabled = false; } };
        };
      }
      box.append(rb);
    }
    const sum = E.el("div", "ot-sum");
    if (o.needs_quote) sum.append(E.el("p", "muted", "Bazı ürünlerin fiyatı teklifle netleşir; satış ekibi sizinle iletişime geçecek."));
    else { for (const [t, v, c] of [["Ara toplam", E.fmt.format(o.subtotal)], ["Kargo", o.shipping ? E.fmt.format(o.shipping) : "Ücretsiz"], ["Toplam", E.fmt.format(o.total), "tot"]]) { const r = E.el("div", c || ""); r.append(E.el("span", "", t), E.el("strong", "", v)); sum.append(r); } }
    box.append(sum);
    root.append(box);
  }
  form.onsubmit = e => { e.preventDefault(); const c = form.code.value.trim().toUpperCase(); history.replaceState(null, "", "/siparis?kod=" + encodeURIComponent(c)); params.delete("yeni"); show(c); };
  if (params.get("kod")) { form.code.value = params.get("kod"); show(params.get("kod").toUpperCase()); }
})();
