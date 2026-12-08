"use strict";
(async function () {
  const { products } = await E.products(), list = document.getElementById("fav-list"), empty = document.getElementById("fav-empty");
  function render() {
    const f = E.favs(), items = f.map(s => products.find(p => p.slug === s)).filter(Boolean);
    list.replaceChildren(...items.map(p => E.card(p))); empty.hidden = items.length > 0;
  }
  document.addEventListener("favchange", () => setTimeout(render, 250)); // çıkarılan kart kaybolsun
  render();
})();
