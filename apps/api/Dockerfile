# Multi-stage Dockerfile per Backend NestJS (Alpine Linux con Prisma Engine generato in container)

# --- STAGE 1: Dipendenze e Generazione Prisma ---
FROM node:22-alpine AS deps
RUN apk add --no-cache libc6-compat openssl python3 make g++
WORKDIR /app

COPY .npmrc ./
COPY package*.json ./
COPY prisma.config.ts ./prisma.config.ts
COPY schema.prisma ./schema.prisma
COPY prisma ./prisma
COPY packages/shared/package*.json ./packages/shared/
COPY apps/api/package*.json ./apps/api/
COPY apps/web/package*.json ./apps/web/
COPY apps/mobile/package*.json ./apps/mobile/

# Installazione dipendenze complete (compila anche moduli nativi bcrypt/sharp su Alpine musl)
RUN npm ci --legacy-peer-deps

# Genera Prisma Client direttamente su Alpine Linux per i binari musl corretti
RUN npx prisma generate

# --- STAGE 2: Builder NestJS ---
FROM deps AS builder
WORKDIR /app
COPY . .

# Compila shared e api (inclusi asset .md AI knowledge in dist/)
RUN npm run build --workspace=@harukaizen/shared
RUN npm run build --workspace=api

# Preserva prisma CLI + tsx (e relative dipendenze transitive) durante npm prune --omit=dev
RUN node -e ' \
  const fs = require("fs"), path = require("path"); \
  const seen = new Set(), queue = ["prisma", "tsx"]; \
  while (queue.length) { \
    const name = queue.shift(); \
    if (seen.has(name)) continue; \
    const pkgDir = path.join("node_modules", name); \
    if (!fs.existsSync(pkgDir)) continue; \
    seen.add(name); \
    const pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8")); \
    for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies })) queue.push(dep); \
  } \
  fs.mkdirSync("/tmp/keep-tools/node_modules/.bin", { recursive: true }); \
  for (const name of seen) { \
    const src = path.join("node_modules", name), dst = path.join("/tmp/keep-tools/node_modules", name); \
    fs.mkdirSync(path.dirname(dst), { recursive: true }); \
    fs.cpSync(src, dst, { recursive: true, verbatimSymlinks: true }); \
  } \
  for (const bin of ["prisma", "tsx"]) { \
    const bSrc = path.join("node_modules/.bin", bin); \
    if (fs.existsSync(bSrc)) fs.cpSync(bSrc, path.join("/tmp/keep-tools/node_modules/.bin", bin), { verbatimSymlinks: true }); \
  } \
' \
 && npm prune --omit=dev --legacy-peer-deps \
 && node -e ' \
  const fs = require("fs"), path = require("path"); \
  const copyMissing = (srcRoot, dstRoot) => { \
    for (const entry of fs.readdirSync(srcRoot, { withFileTypes: true })) { \
      if (entry.name === ".bin") continue; \
      const s = path.join(srcRoot, entry.name), d = path.join(dstRoot, entry.name); \
      if (entry.name.startsWith("@") && entry.isDirectory()) { \
        fs.mkdirSync(d, { recursive: true }); \
        copyMissing(s, d); \
      } else if (!fs.existsSync(d)) { \
        fs.cpSync(s, d, { recursive: true, verbatimSymlinks: true }); \
      } \
    } \
  }; \
  copyMissing("/tmp/keep-tools/node_modules", "node_modules"); \
  fs.mkdirSync("node_modules/.bin", { recursive: true }); \
  for (const bin of fs.readdirSync("/tmp/keep-tools/node_modules/.bin")) { \
    const d = path.join("node_modules/.bin", bin); \
    if (!fs.existsSync(d)) fs.cpSync(path.join("/tmp/keep-tools/node_modules/.bin", bin), d, { verbatimSymlinks: true }); \
  } \
  fs.rmSync("/tmp/keep-tools", { recursive: true, force: true }); \
' \
 && npx prisma generate \
 && rm -rf apps/api/node_modules/.vite*

# --- STAGE 3: Production Runner (non-root) ---
FROM node:22-alpine AS runner
RUN apk add --no-cache libc6-compat openssl
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

# Creazione utente non-root sicuro
RUN addgroup --system --gid 1001 nestjs
RUN adduser --system --uid 1001 nestjs

# Copia node_modules di produzione, workspace apps/api (incluse dist + eventuali deps locali come zod), shared, prisma e entrypoint
COPY --from=builder --chown=nestjs:nestjs /app/node_modules ./node_modules
COPY --from=builder --chown=nestjs:nestjs /app/packages/shared ./packages/shared
COPY --from=builder --chown=nestjs:nestjs /app/apps/api ./apps/api
COPY --from=builder --chown=nestjs:nestjs /app/prisma ./prisma
COPY --from=builder --chown=nestjs:nestjs /app/prisma.config.ts ./prisma.config.ts
COPY --from=builder --chown=nestjs:nestjs /app/schema.prisma ./schema.prisma
COPY --from=builder --chown=nestjs:nestjs /app/package.json ./package.json

# Rendi eseguibile l'entrypoint e prepara la cartella uploads persistente
RUN chmod +x /app/apps/api/docker-entrypoint.sh \
 && mkdir -p /app/uploads/progress \
 && chown -R nestjs:nestjs /app/uploads

USER nestjs

EXPOSE 8080

CMD ["./apps/api/docker-entrypoint.sh"]
