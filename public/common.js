"use strict";
(function () {
  const KEY = "enderun-sepet-v1";
  const fmt = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" });
  const E = {
    fmt,
    money: n => (n == null ? "Fiyat için teklif" : fmt.format(n)),
    el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; },
    thumb: p => E.img(p).replace(/^\/images\/((?:f\/)?[^/]+\.webp)$/, "/images/t/$1"),
    img: p => p.photo || "/images/" + (p.group === "Fide" ? "fide" : "tohum") + ".webp",
    cart() { try { const c = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(c) ? c.filter(i => i && typeof i.slug === "string" && Number.isSafeInteger(i.qty) && i.qty > 0) : []; } catch { return []; } },
    save(c) { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch {} E.badge(); },
    add(slug, qty) {
      const c = E.cart(), f = c.find(i => i.slug === slug);
      if (f) f.qty = Math.min(1000000, f.qty + qty); else c.push({ slug, qty });
      E.save(c);
    },
    stars(n) { const r = Math.round(n); return "★".repeat(r) + "☆".repeat(5 - r); },
    favs() { try { const f = JSON.parse(localStorage.getItem("enderun-fav-v1")); return Array.isArray(f) ? f.filter(x => typeof x === "string") : []; } catch { return []; } },
    favToggle(slug) { const f = E.favs(), i = f.indexOf(slug); if (i < 0) f.push(slug); else f.splice(i, 1); try { localStorage.setItem("enderun-fav-v1", JSON.stringify(f)); } catch {} E.favBadge(); return i < 0; },
    favBadge() { const b = document.getElementById("fav-count"); if (b) { const n = E.favs().length; b.textContent = String(n); b.hidden = !n; } },
    favBtn(p, label) { // kalp düğmesi: kartta ve ürün sayfasında
      const b = E.el("button", "fav" + (label ? " lg" : "")); b.type = "button"; b.append(E.icon("heart"));
      if (label) b.append(document.createTextNode(""));
      const sync = () => { const on = E.favs().includes(p.slug); b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); b.setAttribute("aria-label", p.title + (on ? " favorilerden çıkar" : " favorilere ekle")); if (label) b.lastChild.textContent = on ? "Favorilerde" : "Favorilere ekle"; };
      b.onclick = e => { e.preventDefault(); e.stopPropagation(); const on = E.favToggle(p.slug); sync(); E.toast(on ? "Favorilere eklendi" : "Favorilerden çıkarıldı", on ? { text: "Favorilerim", href: "/favoriler" } : null); b.dispatchEvent(new CustomEvent("favchange", { bubbles: true })); };
      sync(); return b;
    },
    badge() { const b = document.getElementById("bag-count"); if (b) b.textContent = String(E.cart().length); },
    async products() {
      if (!E._p) E._p = fetch("/api/products").then(r => r.json());
      return E._p;
    },
    toast(msg, link) {
      let t = document.getElementById("toast");
      if (!t) { t = E.el("div", "toast"); t.id = "toast"; t.setAttribute("role", "status"); document.body.append(t); }
      t.replaceChildren(E.el("span", "", msg));
      if (link) { const a = E.el("a", "", link.text); a.href = link.href; t.append(a); }
      t.hidden = false; clearTimeout(E._t); E._t = setTimeout(() => (t.hidden = true), 3200);
    },
    unitLabel: p => p.group === "Fide" ? "adet" : "paket",
    stockText(p) { return p.stock === 0 ? "Stokta yok" : p.stock != null && p.stock <= 20 ? "Son " + p.stock + " " + p.unit : ""; },
  };
  E.sprite = () => { const u = document.querySelector('use[href*="icons.svg?v="]'); return u ? u.getAttribute("href").split("#")[0] : "/icons.svg"; };
  E.icon = n => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("class", "ic"); const u = document.createElementNS("http://www.w3.org/2000/svg", "use"); u.setAttribute("href", E.sprite() + "#" + n); s.append(u); return s; };
  E.card = p => {
    const art = E.el("article", "product");
    const a = E.el("a", "cardimg"); a.href = "/urun/" + encodeURIComponent(p.slug);
    const im = document.createElement("img"); im.loading = "lazy"; im.decoding = "async"; im.src = E.thumb(p); im.alt = p.family + " için temsili görsel";
    const tp = E.el("span", "type"); tp.append(E.icon(p.group === "Fide" ? "sprout" : "seed"), document.createTextNode(p.group));
    a.append(im, tp); art.append(E.favBtn(p));
    const body = E.el("div", "cardbody");
    const h = E.el("a"); h.href = a.href; h.append(E.el("h3", "", p.title));
    const bottom = E.el("div", "cardbottom");
    const price = E.el("div"); price.append(E.el("strong", "", E.money(p.price)), E.el("span", "", p.price == null ? p.unit + " bazında" : "/ " + p.unit));
    const st = E.stockText(p); if (st) price.append(E.el("small", "", st));
    const add = E.el("button", "add"); add.type = "button"; add.append(E.icon("bag")); add.disabled = p.stock === 0; add.setAttribute("aria-label", p.title + " sepete ekle");
    add.onclick = () => { E.add(p.slug, 1); E.toast(p.title + " sepete eklendi", { text: "Sepete git", href: "/sepet" }); };
    bottom.append(price, add); body.append(E.el("span", "fam", p.family), h);
    if (p.rating) { const rt = E.el("span", "rate"); rt.append(E.el("b", "", "★ " + p.rating.avg.toFixed(1)), document.createTextNode(" (" + p.rating.n + ")")); rt.setAttribute("aria-label", p.rating.n + " değerlendirme, ortalama " + p.rating.avg); body.append(rt); }
    body.append(bottom); art.append(a, body); return art;
  };
  window.E = E;
  document.addEventListener("DOMContentLoaded", () => {
    E.badge(); E.favBadge();
    const path = location.pathname;
    document.querySelectorAll(".navlinks a").forEach(a => { const n = a.dataset.nav; if (n && n.startsWith("/") && n === path) a.setAttribute("aria-current", "page"); });
    if (path === "/") { const mark = () => document.querySelectorAll(".navlinks a[data-nav='katalog'],.navlinks a[data-nav='nasil']").forEach(a => a.toggleAttribute("aria-current", location.hash === "#" + a.dataset.nav)); mark(); addEventListener("hashchange", mark); }
    document.addEventListener("click", e => {
      const a = e.target.closest && e.target.closest("a[href]");
      if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target || a.hasAttribute("download")) return;
      const u = new URL(a.href, location.href);
      if (u.origin !== location.origin) return;
      if (u.pathname === location.pathname && u.search === location.search) {
        if (!u.hash) return;
        if (u.hash === "#top") { e.preventDefault(); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
        const t = document.getElementById(decodeURIComponent(u.hash.slice(1)));
        if (t) { e.preventDefault(); t.scrollIntoView({ behavior: "smooth", block: "start" }); history.pushState(null, "", u.hash); t.classList.add("hl"); setTimeout(() => t.classList.remove("hl"), 1400); dispatchEvent(new Event("hashchange")); }
        return;
      }
      e.preventDefault(); document.documentElement.classList.add("leaving");
      setTimeout(() => { location.href = u.href; }, 220);
    });
    addEventListener("pageshow", ev => { if (ev.persisted) document.documentElement.classList.remove("leaving"); });
    const y = document.getElementById("yr"); if (y) y.textContent = String(new Date().getFullYear());
    const btn = document.getElementById("menu-btn"), hd = document.getElementById("top");
    if (btn && hd) {
      const set = o => { hd.classList.toggle("open", o); btn.setAttribute("aria-expanded", String(o)); btn.setAttribute("aria-label", o ? "Menüyü kapat" : "Menüyü aç"); btn.querySelector("use").setAttribute("href", E.sprite() + "#" + (o ? "close" : "menu")); };
      btn.onclick = () => set(!hd.classList.contains("open"));
      hd.querySelectorAll(".navlinks a").forEach(a => a.addEventListener("click", () => set(false)));
      document.addEventListener("keydown", e => { if (e.key === "Escape") set(false); });
    }
  });
})();
