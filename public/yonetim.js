"use strict";
(function () {
  const $ = id => document.getElementById(id);
  const LABEL = { yeni: "Yeni", onaylandi: "Onaylandı", hazirlaniyor: "Hazırlanıyor", kargoda: "Kargoda", teslim: "Teslim", iptal: "İptal" };
  async function call(url, method, body) {
    const r = await fetch(url, { method: method || "GET", headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => ({}));
    if (r.status === 401) { $("app").hidden = true; $("login").hidden = false; throw new Error(d.error || "Giriş gerekli"); }
    if (!r.ok) { alert(d.error || "Hata"); throw new Error(d.error); }
    return d;
  }
  $("login").onsubmit = async e => {
    e.preventDefault(); $("lerr").hidden = true;
    const r = await fetch("/api/admin/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: e.target.password.value }) });
    if (!r.ok) { $("lerr").textContent = (await r.json()).error || "Hata"; $("lerr").hidden = false; return; }
    e.target.password.value = ""; start();
  };
  $("logout").onclick = async () => { await call("/api/admin/logout", "POST", {}).catch(() => {}); location.reload(); };
  document.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => {
    document.querySelectorAll("[data-tab]").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
    $("orders").hidden = b.dataset.tab !== "orders"; $("products").hidden = b.dataset.tab !== "products"; $("settings").hidden = b.dataset.tab !== "settings";
    if (b.dataset.tab === "settings") loadSettings();
    if (b.dataset.tab === "products") loadProducts();
  });
  async function loadOrders() {
    const st = $("ofilter").value; const d = await call("/api/admin/orders" + (st ? "?status=" + st : ""));
    if ($("ofilter").options.length === 1) for (const s of d.statuses) { const o = document.createElement("option"); o.value = s; o.textContent = LABEL[s]; $("ofilter").append(o); }
    $("olist").replaceChildren();
    if (!d.orders.length) $("olist").append(E.el("p", "muted", "Sipariş yok."));
    for (const o of d.orders) {
      const box = E.el("div", "ord");
      const top = E.el("div"); top.append(E.el("strong", "", o.code + "  "), E.el("span", "status " + o.status, LABEL[o.status]), E.el("span", "muted", "  " + new Date(o.created).toLocaleString("tr-TR")));
      box.append(top, E.el("div", "", o.name + " · " + o.phone + " · " + o.email), E.el("div", "muted", o.address + ", " + o.district + "/" + o.city + (o.target_date ? " · hedef " + o.target_date : "")));
      if (o.note) box.append(E.el("div", "", "Not: " + o.note));
      box.append(E.el("div", "", o.items.map(i => i.title + " ×" + i.qty + " " + i.unit).join(", ")));
      box.append(E.el("div", "", (o.payment === "havale" ? "Havale" : "Kapıda") + " · " + (o.needs_quote ? "TEKLİF GEREKLİ" : E.fmt.format(o.total))));
      const row = E.el("div", "tools"); const sel = document.createElement("select");
      for (const s of d.statuses) { const op = document.createElement("option"); op.value = s; op.textContent = LABEL[s]; if (s === o.status) op.selected = true; sel.append(op); }
      sel.onchange = async () => { if (sel.value === "iptal" && !confirm("Sipariş iptal edilip stok iade edilsin mi?")) { sel.value = o.status; return; } await call("/api/admin/orders/" + o.id, "PATCH", { status: sel.value }); loadOrders(); };
      const note = document.createElement("input"); note.placeholder = "İç not"; note.value = o.admin_note || ""; note.onchange = () => call("/api/admin/orders/" + o.id, "PATCH", { admin_note: note.value });
      row.append(sel, note); box.append(row); $("olist").append(box);
    }
  }
  $("ofilter").onchange = loadOrders;
  let prods = [];
  function renderProducts() {
    const t = $("psearch").value.toLocaleLowerCase("tr"); $("plist").replaceChildren();
    const tbl = document.createElement("table"); tbl.innerHTML = "<thead><tr><th>Ürün</th><th>Fiyat (TL)</th><th>Stok</th><th>Aktif</th></tr></thead>"; const tb = document.createElement("tbody");
    for (const p of prods.filter(p => p.title.toLocaleLowerCase("tr").includes(t)).slice(0, 150)) {
      const tr = document.createElement("tr"); const c = () => document.createElement("td");
      const n = c(); n.textContent = p.title;
      const pr = c(), pi = document.createElement("input"); pi.type = "number"; pi.min = 0; pi.step = "0.01"; pi.value = p.price ?? ""; pi.onchange = async () => { await call("/api/admin/products/" + p.slug, "PATCH", { price: pi.value }); };
      pr.append(pi);
      const sk = c(), si = document.createElement("input"); si.type = "number"; si.min = 0; si.step = "1"; si.placeholder = "sınırsız"; si.value = p.stock ?? ""; si.onchange = async () => { await call("/api/admin/products/" + p.slug, "PATCH", { stock: si.value }); };
      sk.append(si);
      const ac = c(), ai = document.createElement("input"); ai.type = "checkbox"; ai.checked = !!p.active; ai.style.width = "auto"; ai.onchange = () => call("/api/admin/products/" + p.slug, "PATCH", { active: ai.checked });
      ac.append(ai); tr.append(n, pr, sk, ac); tb.append(tr);
    }
    tbl.append(tb); $("plist").append(tbl);
  }
  async function loadProducts() {
    prods = (await call("/api/admin/products")).products;
    if ($("bfamily").options.length === 1) for (const f of [...new Set(prods.map(p => p.family))].sort((a, b) => a.localeCompare(b, "tr"))) { const o = document.createElement("option"); o.textContent = f; $("bfamily").append(o); }
    renderProducts();
  }
  async function loadSettings() { $("set-credits").checked = (await call("/api/admin/settings")).show_credits; }
  $("set-credits").onchange = async () => {
    const d = await call("/api/admin/settings", "PATCH", { show_credits: $("set-credits").checked });
    $("set-credits").checked = d.show_credits; $("set-msg").textContent = d.show_credits ? "Açıldı: bağlantı ve sayfa yayında." : "Kapatıldı: bağlantı ve sayfa yayından kalktı."; $("set-msg").hidden = false;
  };
  $("psearch").oninput = renderProducts;
  $("bgo").onclick = async () => {
    if (!$("bgroup").value && !$("bfamily").value) return alert("Grup veya tür seçin.");
    if (!confirm("Seçili ürünlerin fiyatı değiştirilsin mi?")) return;
    const r = await call("/api/admin/bulk-price", "POST", { group: $("bgroup").value, family: $("bfamily").value, price: $("bprice").value });
    alert(r.changed + " ürün güncellendi."); loadProducts();
  };
  function start() { $("login").hidden = true; $("app").hidden = false; loadOrders(); }
  fetch("/api/admin/orders").then(r => { if (r.ok) start(); });
})();
