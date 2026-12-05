#!/bin/sh
set -eu

echo "🔄 [Entrypoint] Esecuzione migrazioni Prisma..."
./node_modules/.bin/prisma migrate deploy

echo "🌱 [Entrypoint] Esecuzione seed idempotente..."
./node_modules/.bin/tsx prisma/seed.ts

echo "🚀 [Entrypoint] Avvio HaruKaizen API..."
exec node apps/api/dist/main.js
