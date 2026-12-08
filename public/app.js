"use strict";
(async function () {
  const { products } = await E.products();
  const cards = document.getElementById("cards"), tiles = document.getElementById("tiles");
  const q = document.getElementById("search"), sortSel = document.getElementById("sort"), inStock = document.getElementById("instock"), fam = document.getElementById("family"), count = document.querySelector("[data-count]"), more = document.getElementById("more");
  let group = "", limit = 24;
  const norm = s => String(s || "").toLocaleLowerCase("tr").normalize("NFD").replace(/[̀-ͯ]/g, "").replaceAll("ı", "i").trim();
  const counts = new Map(), firstPhoto = new Map();
  for (const p of products) { counts.set(p.family, (counts.get(p.family) || 0) + 1); if (/\/f\//.test(p.photo) || !firstPhoto.has(p.family)) firstPhoto.set(p.family, p.photo); }
  const fams = [...counts.keys()].sort((a, b) => a.localeCompare(b, "tr"));
  for (const f of fams) { const o = document.createElement("option"); o.textContent = f; fam.append(o); }
  for (const f of [...fams].sort((a, b) => counts.get(b) - counts.get(a) || a.localeCompare(b, "tr"))) {
    const t = E.el("button", "tile"); t.type = "button";
    const im = document.createElement("img"); im.loading = "lazy"; im.src = firstPhoto.get(f); im.alt = f;
    t.append(im, E.el("span", "", f), E.el("small", "", counts.get(f) + " ürün"));
    t.onclick = () => { fam.value = f; group = ""; limit = 24; q.value = ""; syncChips(); render(); document.getElementById("katalog").scrollIntoView({ behavior: "smooth" }); };
    tiles.append(t);
  }
  function syncChips() { document.querySelectorAll("[data-group]").forEach(x => x.setAttribute("aria-pressed", String(x.dataset.group === group))); }
  function render() {
    const terms = norm(q.value).split(/\s+/).filter(Boolean);
    const res = products.filter(p => (!group || p.group === group) && (!fam.value || p.family === fam.value) && (!inStock.checked || p.stock !== 0) && terms.every(t => norm(p.title + " " + p.family).includes(t)));
    const by = sortSel.value;
    if (by === "az") res.sort((a, b) => a.title.localeCompare(b.title, "tr"));
    else if (by) { const dir = by === "fiyat-artan" ? 1 : -1; res.sort((a, b) => (a.price == null) - (b.price == null) || dir * ((a.price || 0) - (b.price || 0))); } // fiyatsızlar sona
    count.textContent = res.length + " ürün";
    cards.replaceChildren();
    if (!res.length) { const e = E.el("p", "muted", "Aramanıza uygun ürün bulunamadı. Filtreleri temizleyip tekrar deneyin."); e.id = "empty-msg"; cards.append(e); }
    for (const p of res.slice(0, limit)) cards.append(E.card(p));
    more.hidden = res.length <= limit;
    if (!more.hidden) more.textContent = "Daha fazla göster (" + (res.length - limit) + " ürün daha)";
  }
  document.querySelectorAll("[data-group]").forEach(b => b.onclick = () => { group = b.dataset.group; limit = 24; syncChips(); render(); });
  q.oninput = fam.onchange = sortSel.onchange = inStock.onchange = () => { limit = 24; render(); };
  more.onclick = () => { limit += 24; render(); };
  const tur = new URLSearchParams(location.search).get("tur"); if (tur && fams.includes(tur)) fam.value = tur;
  render();
})();
