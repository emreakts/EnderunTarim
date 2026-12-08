FROM node:22-alpine
WORKDIR /app
COPY . .
# DEMO=1: örnek verili, arama motoruna kapalı demo sürümü. Gerçek mağaza için DEMO'yu kaldırın.
ENV PORT=10000 DEMO=1 TRUST_PROXY=1 DB_FILE=/tmp/shop.sqlite3
EXPOSE 10000
CMD ["node", "server.js"]
