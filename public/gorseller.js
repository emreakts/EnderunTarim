"use strict";
(async function () {
  const box = document.getElementById("credits");
  const list = await (await fetch("/api/credits")).json();
  const t = document.createElement("table"); t.innerHTML = "<thead><tr><th>Tür</th><th>Dosya</th><th>Yazar</th><th>Lisans</th></tr></thead>";
  const tb = document.createElement("tbody");
  for (const c of list) {
    const tr = document.createElement("tr");
    tr.append(E.el("td", "", c.family));
    const td = document.createElement("td"), a = E.el("a", "", c.file); if (/^https:\/\/commons\.wikimedia\.org\//.test(c.page || "")) { a.href = c.page; a.rel = "noopener"; a.target = "_blank"; } td.append(a); tr.append(td);
    tr.append(E.el("td", "", c.artist || "—"), E.el("td", "", c.license)); tb.append(tr);
  }
  t.append(tb); box.append(t);
})();
