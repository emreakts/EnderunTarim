(() => {
  const q = new URLSearchParams(location.search), next = /^\/[a-z0-9\-_/]*$/i.test(q.get("next") || "") ? q.get("next") : "/hesabim";
  const f = document.getElementById("f"), err = document.getElementById("err"), go = document.getElementById("go");
  let up = false;
  const HATA = { "google-kapali": "Google girişi henüz yapılandırılmamış.", "apple-kapali": "Apple girişi henüz yapılandırılmamış.", basarisiz: "Giriş doğrulanamadı. Tekrar deneyin.", "cok-deneme": "Çok fazla deneme. Biraz bekleyin." };
  const show = m => { err.textContent = m; err.hidden = !m; };
  if (q.get("hata")) show(HATA[q.get("hata")] || "Giriş yapılamadı.");
  function mode(u) {
    up = u; document.getElementById("t-in").classList.toggle("on", !u); document.getElementById("t-up").classList.toggle("on", u);
    document.getElementById("l-name").hidden = !u; f.name.required = u; f.password.autocomplete = u ? "new-password" : "current-password";
    go.textContent = u ? "Hesap oluştur" : "Giriş yap"; show("");
  }
  document.getElementById("t-in").onclick = () => mode(false); document.getElementById("t-up").onclick = () => mode(true);
  if (location.hash === "#kayit") mode(true);
  fetch("/api/me").then(r => r.json()).then(u => { if (!u.anon) location.replace(next); });
  fetch("/api/auth/config").then(r => r.json()).then(c => {
    for (const k of ["google", "apple"]) if (c[k]) { const a = document.getElementById("b-" + k); a.hidden = false; a.href = "/auth/" + k + "?next=" + encodeURIComponent(next); }
    document.getElementById("social").hidden = !(c.google || c.apple);
  }).catch(() => {});
  f.onsubmit = async e => {
    e.preventDefault(); show("");
    const b = Object.fromEntries(new FormData(f)); if (!b.email || !b.password) return show("E-posta ve şifre gerekli.");
    go.disabled = true;
    try {
      const r = await fetch(up ? "/api/auth/register" : "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) });
      const d = await r.json(); if (!r.ok) throw new Error(d.error || "Hata");
      document.documentElement.classList.add("leaving"); setTimeout(() => { location.href = next; }, 200);
    } catch (x) { show(x.message); go.disabled = false; }
  };
})();
