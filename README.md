# Enderun Tohum — e-ticaret sitesi

Kaynak siteden (enderun-tohum.hasandorum-07.chatgpt.site) çekilen **423 ürün** (240 tohum, 183 fide), sepet + sipariş + takip + yönetim paneli.
Bağımlılık yok: sadece Node.js >= 22.13 (yerleşik `node:sqlite`).

## Çalıştırma
```bash
cd enderun-tohum
ADMIN_PASSWORD='güçlü-bir-şifre' SESSION_SECRET="$(openssl rand -hex 32)" node server.js
```
- Site: http://localhost:3000 · Yönetim: http://localhost:3000/yonetim
- Ortam: `PORT`, `DB_FILE` (vars. `data/shop.sqlite3`), `SHIPPING_FEE`, `FREE_SHIPPING_OVER` (TL).
- **E-posta** (sipariş onayı müşteriye, yeni sipariş bildirimi `ADMIN_EMAIL`'e [vars. enderuntarim@gmail.com], durum değişikliği müşteriye):
  `SMTP_HOST`, `SMTP_PORT` (465 = SSL; 587 = STARTTLS; `SMTP_SECURE=1` zorla SSL), `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`, `SITE_URL` (takip bağlantısı için, örn. https://enderuntohum.com), `BANK_INFO` (havale hesabı metni).
  SMTP ayarlı değilse e-posta gönderilmez, yalnızca `mail_log` tablosuna "atlandi" yazılır. Gmail için uygulama şifresi (2 adımlı doğrulama açık) kullanın.
- Üretimde HTTPS arkasında çalıştırın (nginx/Caddy; `X-Forwarded-Proto: https` iletin).

## Demo sürümü (başkasına göstermek için)
`DEMO=1` örnek fiyat, stok, sipariş ve yorumlarla açılır; üstte "DEMO" bandı çıkar, arama motorlarına kapalıdır (`noindex`, robots `Disallow: /`), yönetim şifresi `demo`, e-posta ve kart ödemesi çalışmaz.
- **En kolay (Mac/Linux):** `bash tools/demo.sh` — `cloudflared` kuruluysa (`brew install cloudflared`) ekrana `https://….trycloudflare.com` adresi basar; linki gönderin, betik kapanınca adres de kapanır. Kurulu değilse yalnızca yerel / aynı Wi-Fi adresi verilir.
- **Kalıcı link (ücretsiz):** repoyu Render.com'a bağlayıp `render.yaml` ile "Blueprint" oluşturun (Dockerfile hazır). Ücretsiz planda boşta uyur, ilk açılış ~30 sn sürer.
- Demo verisini sıfırlamak için süreci yeniden başlatmak yeterli (`tools/demo.sh` veritabanını her seferinde siler).
- Test için hazır sipariş: takip kodu `ET-DE00000001`, e-posta `demo@example.com` (teslim edilmiş → yorum yazma formu görünür).

## Özellikler
- Katalog: grup/tür filtresi, arama, ürün sayfası, sepet (tarayıcıda saklanır).
- Sipariş: sunucuda fiyat/stok doğrulama, stok düşme, takip kodu `ET-XXXXXXXXXX`, `/siparis` sayfasından takip.
- Ödeme: Havale/EFT ve kapıda ödeme. Online kart ödemesi YOK (iyzico/PayTR entegrasyonu ayrı iş).
- Yönetim: siparişleri listele / durum değiştir (iptalde stok iade) / not, CSV dışa aktarım, ürün fiyat-stok-aktif düzenleme, tür bazlı toplu fiyat.
- **Görsel kaynakları** (fotoğraf yazar/lisans listesi): yönetim → "Site ayarları" onay kutusuyla açılır/kapanır. Açıkken footer'da bağlantı ve `/gorsel-kaynaklari` sayfası yayınlanır; kapalıyken (varsayılan) bağlantı yok, adres ana sayfaya yönlenir. Veri: `data/gorsel-lisanslari.json`.
- Kaynak sitede fiyat yok ("teklifle teyit"): fiyatsız ürün içeren sipariş "teklif gerekli" olarak kaydedilir; yönetimden fiyat girilince normal satılır.

## Yapılacaklar (yayın öncesi)
Kurumsal/KVKK/mesafeli satış metinleri (`public/kurumsal.html`), e-posta bildirimi, kart ödemesi, ürün açıklamaları ve gerçek fotoğraflar .

## Görseller
34 ürün türü için Wikimedia Commons fotoğrafları (`public/images/f/`). Lisans/yazar kayıtları `data/gorsel-lisanslari.json` içinde (sitede yayınlanmıyor). Çeşide özel 9 temsili görsel kaynak siteden alınmıştır. Fotoğraflar çeşidi değil türü gösterir.

## Hesap sistemi (üyelik)
- E-posta + şifre (scrypt), Google ve Apple ile giriş; oturum çerezi `usr` (HttpOnly, SameSite=Lax, 30 gün). Oturum gizli anahtarı `SESSION_SECRET` ya da otomatik üretilip veritabanında saklanır.
- Giriş sayfası `/giris`, hesap sayfası `/hesabim` (profil, şifre, siparişler). Üye sepette bilgileri otomatik doldurur; siparişler hesaba bağlanır. Üyeliksiz sipariş yine mümkündür.
- Google/Apple düğmeleri yalnızca ortam değişkenleri tanımlıysa görünür:
  - `GOOGLE_CLIENT_ID` — Google Cloud Console → OAuth istemcisi (Web). Yetkili yönlendirme URI: `SITE_URL/auth/google/callback`
  - `APPLE_CLIENT_ID` — Apple Developer → Services ID. Return URL: `SITE_URL/auth/apple/callback` (https ve alan adı gerekir; Apple localhost kabul etmez)
  - `SITE_URL` — sitenin tam adresi (örn. `https://enderuntohum.com`)
- Akış: sağlayıcıya yönlendirme → imzalı `id_token` form_post ile geri döner → sunucu RS256 imzası, iss/aud/exp/nonce doğrular. Aynı doğrulanmış e-postaya sahip hesapla otomatik bağlanır.

## Yönetim paneli (`/yonetim`)
Şifre: `ADMIN_PASSWORD`. Sekmeler: **Özet** (bugünkü/yeni/teklif bekleyen sipariş, ciro, 7 günlük grafik, azalan stok, en çok satanlar), **Siparişler** (arama, durum değiştirme, iç not, CSV), **Ürün ve stok** (yeni ürün ekleme, ad/tür/fiyat düzenleme, stok +/−/ekle/ayarla, toplu fiyat, aktif/pasif, silme, filtreler), **Kullanıcılar**, **Ayarlar ve e-posta** (özellik anahtarı, e-posta kayıtları). Azalan stok eşiği: `LOW_STOCK` (varsayılan 10).

## Ödeme: havale/IBAN ve kartla ödeme (iyzico)

**Yönetim → Ödeme, ayarlar ve e-posta** sayfasından:

- **Banka hesapları:** banka, hesap sahibi, IBAN (TR, kontrol basamağı doğrulanır) ve açıklama ekleyin (en fazla 6). Havale seçen müşteriye sipariş sayfasında ("IBAN'ı kopyala" ile) ve e-postada gösterilir; ödeme alınınca gizlenir.
- **Kartla ödeme (iyzico Checkout Form):** API anahtarı + gizli anahtarı girin, "Bağlantıyı dene", sonra "Kartla ödemeyi sitede aç". Başta **sandbox** (test) açıktır; canlıya geçerken sandbox'ı kapatıp canlı anahtarları girin. Anahtarlar ortam değişkeniyle de verilebilir (önceliklidir): `IYZICO_API_KEY`, `IYZICO_SECRET_KEY`.
- Kart bilgisi sitede hiç görünmez: müşteri iyzico'nun güvenli sayfasında öder, dönüşte sonuç iyzico'dan **sunucudan sunucuya doğrulanır** (tutar ve sipariş kodu eşleşmeli). Geri dönüş adresi `SITE_URL/odeme/donus` (canlıda **https** şart; `SITE_URL` doğru ayarlanmalı).
- Fiyatı teklifle netleşen siparişlerde kart seçeneği çıkmaz. Ödeme başarısız olursa müşteri sipariş sayfasından "Ödemeyi tekrar dene" diyebilir; ödeme sayfası hiç açılamazsa sipariş iptal edilip stok iade edilir.
- Siparişlerde **Ödendi / Ödeme bekliyor / Ödeme başarısız** rozeti ve havale için "✓ Ödeme alındı" düğmesi vardır; CSV'de "Ödeme durumu" sütunu bulunur.

## Güvenlik notları

- Ters vekil (nginx, Cloudflare vb.) arkasında yayınlıyorsanız `TRUST_PROXY=1` verin; yoksa hız sınırları tüm ziyaretçileri tek adres sayar. Vekilin `X-Forwarded-For` başlığını **kendisinin** yazdığından emin olun (istemciden gelen değeri ezmeli).
- `SITE_URL` https ise HSTS ve `Secure` çerez otomatik açılır.
- Yönetici çıkışı, önceden alınmış oturum çerezlerini de geçersiz kılar.
