// DEMO=1 modu: örnek fiyat/stok, sipariş ve yorumlarla dolu, başkasına göstermek için güvenli bir kopya.
// Gerçek müşteri verisi içermez; arama motorlarına kapalıdır; e-posta/kart ödemesi çalışmaz.
const crypto = require("crypto");
function seed(db, gset) {
  if (db.prepare("SELECT v FROM site_settings WHERE k='demo_seeded'").get()) return;
  const prods = db.prepare("SELECT slug, grp, family FROM products ORDER BY rowid").all();
  const h = s => crypto.createHash("md5").update(s).digest().readUInt16BE(0);
  const upd = db.prepare("UPDATE products SET price=?, stock=? WHERE slug=?");
  db.exec("BEGIN");
  prods.forEach((p, i) => {
    const fide = /fide/i.test(p.grp), base = fide ? 8 : 25;
    upd.run(base + (h(p.family) % 12) * (fide ? 1.5 : 5), i % 23 === 0 ? 0 : i % 7 === 0 ? 6 : 20 + (h(p.slug) % 180), p.slug);
  });
  gset("bank_accounts", JSON.stringify([{ bank: "Örnek Banka", holder: "Enderun Tohum (DEMO)", iban: "TR330006100519786457841326", note: "Demo hesap — gerçek ödeme yapmayın" }]));
  const mk = (code, status, days, name, email, city, district, pay, picks) => {
    const items = picks.map(([idx, qty]) => { const p = prods[idx]; const r = db.prepare("SELECT title, unit, price FROM products WHERE slug=?").get(p.slug); return { slug: p.slug, ...r, qty }; });
    const sub = items.reduce((t, i) => t + i.price * i.qty, 0), t = Date.now() - days * 864e5;
    const id = db.prepare("INSERT INTO orders(code,created,status,name,phone,email,city,district,address,note,payment,subtotal,shipping,total,needs_quote) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,0,?,0)")
      .run(code, t, status, name, "05320000000", email, city, district, "Örnek mah. Demo sok. No:1", "", pay, sub, sub).lastInsertRowid;
    for (const i of items) db.prepare("INSERT INTO order_items(order_id,slug,title,unit,qty,price) VALUES(?,?,?,?,?,?)").run(id, i.slug, i.title, i.unit, i.qty, i.price);
    return { id, items };
  };
  const o1 = mk("ET-DE00000001", "teslim", 9, "Ayşe Yılmaz", "demo@example.com", "Ankara", "Çankaya", "kapida", [[0, 3], [8, 2]]);
  const o2 = mk("ET-DE00000002", "teslim", 14, "Mehmet Kaya", "mehmet@example.com", "İzmir", "Karşıyaka", "havale", [[1, 5], [12, 1]]);
  mk("ET-DE00000003", "kargoda", 2, "Zeynep Demir", "zeynep@example.com", "Bursa", "Nilüfer", "havale", [[3, 4]]);
  mk("ET-DE00000004", "hazirlaniyor", 1, "Can Öztürk", "can@example.com", "Antalya", "Muratpaşa", "kapida", [[5, 2], [20, 6]]);
  mk("ET-DE00000005", "yeni", 0, "Elif Aksoy", "elif@example.com", "İstanbul", "Kadıköy", "havale", [[7, 10]]);
  const rv = db.prepare("INSERT INTO reviews(slug,order_id,name,rating,text,created,status) VALUES(?,?,?,?,?,?,?)");
  rv.run(o2.items[0].slug, o2.id, "Mehmet K.", 4, "Fideler sağlam geldi, kargo biraz geç kaldı ama memnunum.", Date.now() - 10 * 864e5, "yayinda");
  rv.run(o2.items[1].slug, o2.id, "Mehmet K.", 5, "Çimlenme oranı çok iyi, paket de özenliydi. Teşekkürler!", Date.now() - 6 * 864e5, "yayinda");
  rv.run(o1.items[0].slug, 0, "Selin T.", 5, "İkinci siparişimi de buradan vereceğim.", Date.now() - 5 * 864e5, "bekliyor");
  db.exec("COMMIT");
  gset("demo_seeded", "1");
  console.log("DEMO: örnek fiyat, stok, sipariş ve yorumlar yüklendi (takip kodu ET-DE00000001, e-posta demo@example.com).");
}
const bar = '<div class="demo-bar" role="note"><strong>DEMO SÜRÜMÜ</strong><span class="demo-more"> · Örnek verilerle çalışır, siparişler gerçek değildir. Yönetim: <a href="/yonetim">/yonetim</a> (şifre: <b>demo</b>) · Takip denemesi: <a href="/siparis?kod=ET-DE00000001">ET-DE00000001</a> / demo@example.com</span></div>';
module.exports = { seed, bar };
