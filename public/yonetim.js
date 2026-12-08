"use strict";
(function () {
  const $ = id => document.getElementById(id);
  const el = (t, c, x) => E.el(t, c, x);
  const LABEL = { yeni: "Yeni", onaylandi: "Onaylandı", hazirlaniyor: "Hazırlanıyor", kargoda: "Kargoda", teslim: "Teslim", iptal: "İptal" };
  const tr = s => String(s || "").toLocaleLowerCase("tr");
  async function call(url, method, body) {
    const r = await fetch(url, { method: method || "GET", headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => ({}));
    if (r.status === 401) { $("app").hidden = true; $("loginbox").hidden = false; throw new Error(d.error || "Giriş gerekli"); }
    if (!r.ok) { E.toast(d.error || "Hata oluştu", null); throw new Error(d.error); }
    return d;
  }
  const cell = (tag, ...kids) => { const c = document.createElement(tag); c.append(...kids); return c; };
  function table(head, rows) { const t = document.createElement("table"); const h = document.createElement("tr"); head.forEach(x => h.append(cell("th", x))); t.append(cell("thead", h)); t.append(cell("tbody", ...rows)); return t; }

  $("login").onsubmit = async e => {
    e.preventDefault(); $("lerr").hidden = true;
    const r = await fetch("/api/admin/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: e.target.password.value }) });
    if (!r.ok) { $("lerr").textContent = (await r.json()).error || "Hata"; $("lerr").hidden = false; return; }
    e.target.password.value = ""; start();
  };
  $("logout").onclick = async () => { await call("/api/admin/logout", "POST", {}).catch(() => {}); location.reload(); };
  const loaders = { dash: loadDash, orders: loadOrders, products: loadProducts, users: loadUsers, settings: loadSettings };
  function tab(name) {
    document.querySelectorAll("#nav button").forEach(b => b.classList.toggle("on", b.dataset.tab === name));
    document.querySelectorAll(".page").forEach(p => p.hidden = p.id !== "p-" + name);
    history.replaceState(null, "", "#" + name); loaders[name]();
  }
  document.querySelectorAll("#nav button").forEach(b => b.onclick = () => tab(b.dataset.tab));

  // ---- özet ----
  async function loadDash() {
    const s = await call("/api/admin/stats");
    $("n-new").hidden = !s.new_orders; $("n-new").textContent = s.new_orders;
    const go = (t, f) => () => { if (f) { $("ofilter").value = f.o || $("ofilter").value; $("pfilter").value = f.p || ""; } tab(t); };
    const K = [["Bugünkü sipariş", s.today, "", go("orders", { o: "" })], ["Yeni (işlem bekliyor)", s.new_orders, s.new_orders ? "warn" : "", go("orders", { o: "yeni" })], ["Teklif bekleyen", s.quote, s.quote ? "warn" : "", go("orders", { o: "" })], ["Toplam sipariş", s.orders_total, "", go("orders", { o: "" })],
      ["Ciro (fiyatlı, iptalsiz)", E.fmt.format(s.revenue)], ["Kayıtlı kullanıcı", s.users, "", go("users")], ["Aktif ürün", s.products.active + " / " + s.products.total, "", go("products", { p: "" })], ["Fiyatsız ürün", s.products.no_price, "", go("products", { p: "noprice" })], ["Stoğu biten", s.products.out, s.products.out ? "warn" : "", go("products", { p: "out" })]];
    $("kpis").replaceChildren(...K.map(([l, v, c, f]) => { const d = el(f ? "button" : "div", "kpi " + (c || "") + (f ? " click" : "")); if (f) { d.type = "button"; d.onclick = f; } d.append(el("span", "", l), el("strong", "", String(v))); return d; }));
    const max = Math.max(1, ...s.days.map(d => d.orders));
    $("chart").replaceChildren(...s.days.map(d => { const c = el("div"); const i = document.createElement("i"); i.style.height = Math.round(d.orders / max * 120) + "px"; i.title = d.date + ": " + d.orders + " sipariş, " + E.fmt.format(d.total);
      c.append(el("b", "", String(d.orders)), i, el("span", "", d.date.slice(5).split("-").reverse().join("."))); return c; }));
    $("bystatus").replaceChildren(...Object.keys(LABEL).map(k => { const r = el("div", "line-row"); r.append(el("span", "status " + k, LABEL[k]), el("strong", "", String(s.by_status[k] || 0))); return r; }));
    $("lowhint").textContent = "(≤ " + s.low_limit + ")";
    $("low").replaceChildren(...(s.low.length ? s.low.map(p => { const r = el("div", "line-row"); r.append(el("span", "", p.title), el("strong", p.stock === 0 ? "status iptal" : "", p.stock === 0 ? "Bitti" : String(p.stock))); return r; }) : [el("p", "muted", "Azalan stok yok.")]));
    $("top").replaceChildren(...(s.top.length ? s.top.map(p => { const r = el("div", "line-row"); r.append(el("span", "", p.title), el("strong", "", String(p.q))); return r; }) : [el("p", "muted", "Henüz sipariş yok.")]));
  }

  // ---- siparişler ----
  let orders = [];
  let CARRIERS = ["Yurtiçi Kargo", "Aras Kargo", "MNG Kargo", "PTT Kargo", "Sürat Kargo", "HepsiJet", "UPS", "Diğer"];
  async function loadOrders() {
    const st = $("ofilter").value; const d = await call("/api/admin/orders" + (st ? "?status=" + st : ""));
    if ($("ofilter").options.length === 1) for (const s of d.statuses) { const o = document.createElement("option"); o.value = s; o.textContent = LABEL[s]; $("ofilter").append(o); }
    orders = d.orders; renderOrders(d.statuses);
  }
  function renderOrders(statuses) {
    const q = tr($("osearch").value); $("olist").replaceChildren();
    const list = orders.filter(o => !q || tr([o.code, o.name, o.phone, o.email].join(" ")).includes(q));
    if (!list.length) $("olist").append(el("p", "muted", "Sipariş yok."));
    for (const o of list) {
      const box = el("div", "ord");
      const top = el("div"); top.append(el("strong", "", o.code + "  "), el("span", "status " + o.status, LABEL[o.status]), el("span", "muted", "  " + new Date(o.created).toLocaleString("tr-TR")));
      box.append(top, el("div", "", o.name + " · " + o.phone + " · " + o.email), el("div", "muted", o.address + ", " + o.district + "/" + o.city + (o.target_date ? " · hedef " + o.target_date : "")));
      if (o.note) box.append(el("div", "", "Not: " + o.note));
      if (o.cargo_no) box.append(el("div", "", "📦 " + (o.cargo_company || "Kargo") + " · " + o.cargo_no));
      box.append(el("div", "", o.items.map(i => i.title + " ×" + i.qty + " " + i.unit).join(", ")));
      box.append(el("div", "", (o.payment === "havale" ? "Havale" : "Kapıda") + " · " + (o.needs_quote ? "TEKLİF GEREKLİ" : E.fmt.format(o.total))));
      const row = el("div", "tools"); const sel = document.createElement("select");
      for (const s of Object.keys(LABEL)) { const op = document.createElement("option"); op.value = s; op.textContent = LABEL[s]; if (s === o.status) op.selected = true; sel.append(op); }
      sel.onchange = async () => { if (sel.value === "iptal" && !confirm("Sipariş iptal edilip stok iade edilsin mi?")) { sel.value = o.status; return; } await call("/api/admin/orders/" + o.id, "PATCH", { status: sel.value }); E.toast(o.code + ": " + LABEL[sel.value]); loadOrders(); };
      const note = document.createElement("input"); note.placeholder = "İç not"; note.value = o.admin_note || ""; note.onchange = () => call("/api/admin/orders/" + o.id, "PATCH", { admin_note: note.value }).then(() => E.toast("Not kaydedildi"));
      const flow = ["yeni", "onaylandi", "hazirlaniyor", "kargoda", "teslim"], nx = flow[flow.indexOf(o.status) + 1];
      if (nx) { const nb = el("button", "btn pine sm", "→ " + LABEL[nx]); nb.onclick = async () => { await call("/api/admin/orders/" + o.id, "PATCH", { status: nx }); E.toast(o.code + ": " + LABEL[nx]); loadOrders(); }; row.append(nb); }
      const wa = el("a", "btn line sm", "WhatsApp"); wa.href = "https://wa.me/" + String(o.phone).replace(/\D/g, "").replace(/^0/, "90"); wa.target = "_blank"; wa.rel = "noopener";
      const ph = el("a", "btn line sm", "Ara"); ph.href = "tel:" + o.phone;
      row.append(sel, note, wa, ph); box.append(row);
      if (o.status === "kargoda" || o.status === "teslim") {
        const cr = el("div", "tools cargo"); const cs = document.createElement("select"); cs.setAttribute("aria-label", "Kargo firması");
        for (const c of CARRIERS) { const op = document.createElement("option"); op.textContent = c; if (c === (o.cargo_company || CARRIERS[0])) op.selected = true; cs.append(op); }
        const ci = document.createElement("input"); ci.placeholder = "Kargo takip numarası"; ci.value = o.cargo_no || ""; ci.maxLength = 60; ci.setAttribute("aria-label", "Kargo takip numarası");
        const cb = el("button", "btn pine sm", o.cargo_no ? "Güncelle" : "Takip kodunu kaydet");
        cb.onclick = async () => { if (!ci.value.trim()) return E.toast("Takip numarası girin."); await call("/api/admin/orders/" + o.id, "PATCH", { cargo_company: cs.value, cargo_no: ci.value }); E.toast("Kargo bilgisi kaydedildi" + (o.cargo_no === ci.value.trim() ? "" : " — e-posta ayarı açıksa müşteriye bildirilir")); loadOrders(); };
        cr.append(el("span", "muted", "📦 Kargo:"), cs, ci, cb); box.append(cr);
      }
      $("olist").append(box);
    }
  }
  $("ofilter").onchange = loadOrders; $("osearch").oninput = () => renderOrders();

  // ---- ürün ve stok ----
  let prods = [], LOW = 10, LIMIT = 100;
  const patch = (p, b) => call("/api/admin/products/" + p.slug, "PATCH", b).then(r => { Object.assign(p, r); E.toast("Kaydedildi: " + p.title); return r; });
  function renderProducts() {
    const t = tr($("psearch").value), f = $("pfilter").value; $("plist").replaceChildren();
    const list = prods.filter(p => tr(p.title + " " + p.family).includes(t) && (!f || (f === "low" ? p.stock !== null && p.stock <= LOW : f === "out" ? p.stock === 0 : f === "noprice" ? p.price === null : !p.active)));
    $("pcount").textContent = list.length + " ürün";
    const rows = list.slice(0, LIMIT).map(p => {
      const tr_ = document.createElement("tr"); if (!p.active) tr_.className = "off";
      const ti = document.createElement("input"); ti.type = "text"; ti.value = p.title; ti.onchange = () => patch(p, { title: ti.value }).catch(() => { ti.value = p.title; });
      const pi = document.createElement("input"); pi.type = "number"; pi.min = 0; pi.step = "0.01"; pi.value = p.price ?? ""; pi.placeholder = "teklif"; pi.onchange = () => patch(p, { price: pi.value });
      const sk = el("span", "stk"); const sv = el("strong", "", p.stock === null ? "∞" : String(p.stock));
      const adj = async d => { const r = await call("/api/admin/products/" + p.slug + "/stock", "POST", { delta: d }); Object.assign(p, r); renderProducts(); };
      const bm = el("button", "", "−"), bp = el("button", "", "+"), bn = el("button", "", "Stok ekle…");
      bm.onclick = () => adj(-1); bp.onclick = () => adj(1);
      bn.onclick = () => { const v = prompt(p.title + " — eklenecek miktar (çıkarmak için eksi yazın):"); if (v === null) return; const n = Number(v); if (Number.isInteger(n) && n !== 0) adj(n); else E.toast("Tam sayı girin."); };
      const si = document.createElement("input"); si.type = "number"; si.min = 0; si.step = "1"; si.placeholder = "sınırsız"; si.value = p.stock ?? ""; si.title = "Stoğu doğrudan ayarla (boş = sınırsız)"; si.onchange = () => patch(p, { stock: si.value }).then(renderProducts);
      sk.append(bm, sv, bp, bn);
      const ai = document.createElement("input"); ai.type = "checkbox"; ai.checked = !!p.active; ai.style.width = "auto"; ai.onchange = () => patch(p, { active: ai.checked }).then(renderProducts);
      const del = el("button", "mini del", "Sil"); del.onclick = async () => { if (!confirm(p.title + " kalıcı silinsin mi? (Geçmiş siparişler etkilenmez; gizlemek için 'Aktif' kutusunu kaldırın.)")) return; await call("/api/admin/products/" + p.slug, "DELETE"); prods = prods.filter(x => x !== p); renderProducts(); };
      tr_.append(cell("td", ti), cell("td", el("span", "muted", p.family + " · " + p.group)), cell("td", pi), cell("td", sk), cell("td", si), cell("td", ai), cell("td", del));
      if (p.stock !== null && p.stock <= LOW) sv.className = "low";
      return tr_;
    });
    $("plist").append(table(["Ürün", "Tür", "Fiyat (TL)", "Stok", "Stoğu ayarla", "Aktif", ""], rows));
    if (list.length > LIMIT) { const mb = el("button", "btn line more", "Daha fazla göster (" + (list.length - LIMIT) + " ürün daha)"); mb.onclick = () => { LIMIT += 100; renderProducts(); }; $("plist").append(mb); }
  }
  async function loadProducts() {
    prods = (await call("/api/admin/products")).products; LOW = (await call("/api/admin/stats")).low_limit;
    const fams = [...new Set(prods.map(p => p.family))].sort((a, b) => a.localeCompare(b, "tr"));
    $("bfamily").replaceChildren(el("option", "", "Tür")); $("bfamily").firstChild.value = ""; for (const f of fams) $("bfamily").append(el("option", "", f));
    $("famlist").replaceChildren(...fams.map(f => { const o = document.createElement("option"); o.value = f; return o; }));
    renderProducts();
  }
  $("psearch").oninput = () => { LIMIT = 100; renderProducts(); }; $("pfilter").onchange = () => { LIMIT = 100; renderProducts(); };
  $("addf").onsubmit = async e => {
    e.preventDefault(); const b = Object.fromEntries(new FormData(e.target));
    const p = await call("/api/admin/products", "POST", b); e.target.reset(); e.target.unit.value = "adet"; $("addbox").open = false;
    $("psearch").value = p.title; $("pfilter").value = ""; await loadProducts(); E.toast("Ürün eklendi: " + p.title);
  };
  $("bgo").onclick = async () => {
    if (!$("bgroup").value && !$("bfamily").value) return E.toast("Grup veya tür seçin.");
    if (!confirm("Seçili ürünlerin fiyatı değiştirilsin mi?")) return;
    const r = await call("/api/admin/bulk-price", "POST", { group: $("bgroup").value, family: $("bfamily").value, price: $("bprice").value });
    E.toast(r.changed + " ürün güncellendi."); loadProducts();
  };

  // ---- kullanıcılar ----
  let users = [];
  function renderUsers() {
    const q = tr($("usearch").value); const list = users.filter(u => !q || tr(u.name + " " + u.email).includes(q)); $("ucount").textContent = list.length + " kullanıcı";
    $("ulist").replaceChildren(list.length ? table(["Ad", "E-posta", "Telefon", "İl", "Giriş yöntemi", "Sipariş", "Kayıt"], list.map(u => { const r = document.createElement("tr");
      r.append(cell("td", u.name || "—"), cell("td", u.email), cell("td", u.phone || "—"), cell("td", u.city || "—"), cell("td", u.via.join(", ")), cell("td", String(u.orders)), cell("td", new Date(u.created).toLocaleDateString("tr-TR"))); return r; }))
      : el("p", "muted panel", "Henüz kayıtlı kullanıcı yok."));
  }
  async function loadUsers() { users = (await call("/api/admin/users")).users; renderUsers(); }
  $("usearch").oninput = renderUsers;

  // ---- ayarlar ----
  async function loadSettings() {
    $("set-credits").checked = (await call("/api/admin/settings")).show_credits;
    const m = await call("/api/admin/mail");
    $("mailstate").textContent = m.enabled ? "E-posta gönderimi AÇIK (SMTP tanımlı)." : "E-posta gönderimi KAPALI: SMTP_HOST/SMTP_USER/SMTP_PASS tanımlanmadı. Bildirimler yalnızca kayıt altına alınır.";
    $("maillog").replaceChildren(m.log.length ? table(["Zaman", "Alıcı", "Konu", "Durum"], m.log.map(l => { const r = document.createElement("tr"); r.append(cell("td", new Date(l.ts).toLocaleString("tr-TR")), cell("td", l.to_addr), cell("td", l.subject), cell("td", l.status + (l.error ? " · " + l.error : ""))); return r; })) : el("p", "muted panel", "E-posta kaydı yok."));
  }
  $("set-credits").onchange = async () => {
    const d = await call("/api/admin/settings", "PATCH", { show_credits: $("set-credits").checked });
    $("set-credits").checked = d.show_credits; $("set-msg").textContent = d.show_credits ? "Açıldı: bağlantı ve sayfa yayında." : "Kapatıldı: bağlantı ve sayfa yayından kalktı."; $("set-msg").hidden = false;
  };

  $("refresh").onclick = () => { const t = document.querySelector("#nav .on").dataset.tab; loaders[t](); E.toast("Yenilendi"); };
  setInterval(() => { if (!$("app").hidden && !document.hidden && document.querySelector("#nav .on").dataset.tab === "dash") loadDash().catch(() => {}); }, 60000);
  function start() { $("loginbox").hidden = true; $("app").hidden = false; const h = location.hash.slice(1); tab(loaders[h] ? h : "dash"); }
  fetch("/api/admin/stats").then(r => { if (r.ok) start(); });
})();
