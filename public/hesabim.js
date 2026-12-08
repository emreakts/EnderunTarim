(() => {
  const form = document.getElementById("profile"), box = document.getElementById("orders"), pwf = document.getElementById("pwf");
  const LABEL = { yeni: "Alındı", onaylandi: "Onaylandı", hazirlaniyor: "Hazırlanıyor", kargoda: "Kargoda", teslim: "Teslim edildi", iptal: "İptal edildi" };
  const J = (url, method, body) => fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
  (async () => {
    const r = await fetch("/api/me");
    const u = await r.json();
    if (u.anon) { location.replace("/giris?next=/hesabim"); return; }
    document.getElementById("hello").textContent = "Merhaba " + (u.name || u.email) + ". Bilgileriniz sepette otomatik dolar.";
    for (const k of ["email", "name", "phone", "city", "district", "address"]) form.elements[k].value = u[k] || "";
    document.getElementById("linked").textContent = "Bağlı girişler: " + ([u.has_password && "E-posta/şifre", u.google && "Google", u.apple && "Apple"].filter(Boolean).join(", ") || "—");
    document.getElementById("l-cur").hidden = !u.has_password;
    list();
  })();
  form.onsubmit = async e => {
    e.preventDefault(); const b = Object.fromEntries(new FormData(form));
    const r = await J("/api/me", "PATCH", b); E.toast(r.ok ? "Bilgileriniz kaydedildi" : "Kaydedilemedi");
  };
  pwf.onsubmit = async e => {
    e.preventDefault(); const er = document.getElementById("pwerr"); er.hidden = true;
    const r = await J("/api/me/password", "POST", Object.fromEntries(new FormData(pwf))); const d = await r.json();
    if (!r.ok) { er.textContent = d.error; er.hidden = false; return; }
    pwf.reset(); E.toast("Şifreniz güncellendi");
  };
  document.getElementById("logout").onclick = async () => { await J("/api/auth/logout", "POST"); document.documentElement.classList.add("leaving"); setTimeout(() => { location.href = "/"; }, 200); };
  async function list() {
    const d = await (await fetch("/api/me/orders")).json();
    if (!d.orders.length) { box.append(E.el("p", "muted", "Henüz siparişiniz yok.")); return; }
    for (const o of d.orders) {
      const a = E.el("a", "ord-card"); a.href = "/siparis?kod=" + o.code;
      const l = E.el("div"); l.append(E.el("strong", "", o.code), E.el("small", "", new Date(o.created).toLocaleDateString("tr-TR") + " · " + o.items.length + " kalem"));
      a.append(l, E.el("span", "chip", LABEL[o.status] || o.status)); box.append(a);
    }
  }
})();
