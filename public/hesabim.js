(() => {
  const $ = id => document.getElementById(id), form = $("profile"), pwf = $("pwf"), box = $("orders");
  const LABEL = { yeni: "Alındı", onaylandi: "Onaylandı", hazirlaniyor: "Hazırlanıyor", kargoda: "Kargoda", teslim: "Teslim edildi", iptal: "İptal edildi" };
  const FLOW = ["yeni", "onaylandi", "hazirlaniyor", "kargoda", "teslim"];
  const J = (url, method, body) => fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
  function tab(n) {
    document.querySelectorAll(".acct-tabs button").forEach(b => b.classList.toggle("on", b.dataset.t === n));
    document.querySelectorAll(".tabpane").forEach(s => { const on = s.id === "t-" + n; s.hidden = !on; if (on) { s.classList.remove("in"); void s.offsetWidth; s.classList.add("in"); } });
    history.replaceState(null, "", "#" + n);
  }
  document.querySelectorAll(".acct-tabs button").forEach(b => b.onclick = () => tab(b.dataset.t));
  (async () => {
    const u = await (await fetch("/api/me")).json();
    if (u.anon) { location.replace("/giris?next=/hesabim"); return; }
    const nm = u.name || u.email.split("@")[0];
    $("who").textContent = "Merhaba, " + nm.split(" ")[0]; $("mail").textContent = u.email;
    $("avatar").textContent = nm.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join("").toLocaleUpperCase("tr");
    for (const [ok, t] of [[u.has_password, "E-posta/şifre"], [u.google, "Google"], [u.apple, "Apple"]]) if (ok) $("via").append(E.el("span", "badge", t));
    for (const k of ["email", "name", "phone", "city", "district", "address"]) form.elements[k].value = u[k] || "";
    $("l-cur").hidden = !u.has_password; $("pwhint").textContent = u.has_password ? "Şifrenizi değiştirin." : "Bu hesap Google/Apple ile açıldı. İsterseniz e-posta ile girmek için bir şifre belirleyin.";
    const h = location.hash.slice(1); tab(["orders", "info", "sec"].includes(h) ? h : "orders");
    list();
  })();
  form.onsubmit = async e => { e.preventDefault(); const r = await J("/api/me", "PATCH", Object.fromEntries(new FormData(form))); E.toast(r.ok ? "Bilgileriniz kaydedildi" : "Kaydedilemedi"); };
  pwf.onsubmit = async e => {
    e.preventDefault(); const er = $("pwerr"); er.hidden = true;
    const r = await J("/api/me/password", "POST", Object.fromEntries(new FormData(pwf))); const d = await r.json();
    if (!r.ok) { er.textContent = d.error; er.hidden = false; return; }
    pwf.reset(); E.toast("Şifreniz güncellendi");
  };
  $("logout").onclick = async () => { await J("/api/auth/logout", "POST"); document.documentElement.classList.add("leaving"); setTimeout(() => { location.href = "/"; }, 200); };
  async function list() {
    const d = await (await fetch("/api/me/orders")).json(), os = d.orders;
    $("st-all").textContent = os.length; $("st-act").textContent = os.filter(o => ["yeni", "onaylandi", "hazirlaniyor", "kargoda"].includes(o.status)).length; $("st-done").textContent = os.filter(o => o.status === "teslim").length;
    if (!os.length) {
      const e = E.el("div", "empty panel"); e.append(E.icon("sprout"), E.el("h3", "", "Henüz siparişiniz yok"), E.el("p", "muted", "Tohum ve fide çeşitlerimize göz atın; verdiğiniz siparişler burada görünür."));
      const a = E.el("a", "btn pine", "Ürünlere göz at"); a.href = "/#katalog"; e.append(a); box.append(e); return;
    }
    for (const o of os) {
      const c = E.el("article", "ocard st-" + o.status);
      const top = E.el("div", "ocard-top"); const l = E.el("div"); l.append(E.el("strong", "", o.code), E.el("small", "", new Date(o.created).toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" })));
      top.append(l, E.el("span", "pill " + o.status, LABEL[o.status] || o.status)); c.append(top);
      if (o.status !== "iptal") { const i = FLOW.indexOf(o.status), bar = E.el("div", "track"); FLOW.forEach((k, n) => { const s = E.el("span", n <= i ? "on" : ""); s.title = LABEL[k]; bar.append(s); }); c.append(bar); }
      c.append(E.el("p", "oitems", o.items.slice(0, 3).map(x => x.title + " ×" + x.qty).join(" · ") + (o.items.length > 3 ? " +" + (o.items.length - 3) + " ürün" : "")));
      if (o.cargo_no) { const g = E.el("div", "cargo-box"); g.append(E.icon("truck")); const d2 = E.el("div"); d2.append(E.el("strong", "", (o.cargo_company || "Kargo") + ": "), E.el("span", "mono", o.cargo_no)); g.append(d2); c.append(g); }
      const f = E.el("div", "ocard-foot"); f.append(E.el("strong", "", o.needs_quote ? "Teklif bekleniyor" : E.fmt.format(o.total)));
      const a = E.el("a", "btn line sm", "Detay ve takip"); a.href = "/siparis?kod=" + o.code; f.append(a); c.append(f); box.append(c);
    }
  }
})();
