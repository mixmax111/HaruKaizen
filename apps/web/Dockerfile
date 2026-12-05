# Multi-stage Dockerfile per Next.js 16 Web Dashboard (Output Standalone)

# --- STAGE 1: Dipendenze ---
FROM node:22-alpine AS deps
RUN apk add --no-cache libc6-compat openssl python3 make g++
WORKDIR /app

# Copia file di definizione monorepo e Prisma per install/postinstall e caching ottimale
COPY .npmrc ./
COPY package*.json ./
COPY prisma.config.ts ./prisma.config.ts
COPY schema.prisma ./schema.prisma
COPY prisma ./prisma
COPY packages/shared/package*.json ./packages/shared/
COPY apps/api/package*.json ./apps/api/
COPY apps/web/package*.json ./apps/web/
COPY apps/mobile/package*.json ./apps/mobile/

# Installazione dipendenze pulita
RUN npm ci --legacy-peer-deps

# --- STAGE 2: Builder ---
FROM deps AS builder
WORKDIR /app
COPY . .

# Variabili d'ambiente per il build
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL

# Compila librerie condivise e build standalone Next.js
RUN npm run build --workspace=@harukaizen/shared
RUN npm run build --workspace=web

# --- STAGE 3: Production Runner (Non-root) ---
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

# Creazione utente non-root sicuro per esecuzione
RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

# Copia public e artefatti standalone/static essenziali per CSS, immagini e font
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/public ./apps/web/public
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/.next/static ./apps/web/.next/static

USER nextjs

EXPOSE 3000

CMD ["node", "apps/web/server.js"]
