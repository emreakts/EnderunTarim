#!/usr/bin/env bash
# Demo sürümünü başlatır. cloudflared kuruluysa internetten erişilebilen geçici bir https adresi de verir
# (hesap/ücret yok; betik kapanınca adres de kapanır). Kullanım: bash tools/demo.sh
set -e
cd "$(dirname "$0")/.."
PORT="${PORT:-3000}"
export DEMO=1 TRUST_PROXY=1 PORT DB_FILE="${DB_FILE:-/tmp/enderun-demo.sqlite3}"
rm -f "$DB_FILE" "$DB_FILE-shm" "$DB_FILE-wal"   # her çalıştırmada temiz örnek veri
node server.js &
SRV=$!
trap 'kill $SRV 2>/dev/null' EXIT
sleep 1.5
echo "Yerel: http://localhost:$PORT   (yönetim şifresi: demo)"
if command -v cloudflared >/dev/null; then
  echo "Herkese açık adres aşağıda 'trycloudflare.com' satırında görünecek:"
  cloudflared tunnel --url "http://localhost:$PORT" --no-autoupdate
else
  echo "Başkasına göstermek için: brew install cloudflared  (Mac)  sonra bu betiği yeniden çalıştırın."
  echo "Aynı Wi-Fi'deki biri için: http://$(ipconfig getifaddr en0 2>/dev/null || hostname -I 2>/dev/null | cut -d' ' -f1):$PORT"
  wait $SRV
fi
