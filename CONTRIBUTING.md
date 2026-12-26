# 🤝 Guida per i Collaboratori (Contributing Guidelines)

Grazie per l'interesse nel contribuire a **HaruKaizen**! Questa guida descrive gli standard di codice, il flusso di lavoro e le regole per inviare pull request.

> [!IMPORTANT]
> **Licenza**: Questo repository adotta la **PolyForm Noncommercial License 1.0.0** (vedi [`LICENSE`](LICENSE)). L'uso personale, di studio e self-hosted non commerciale è gratuito; uso commerciale, rivendita o SaaS a pagamento richiedono una licenza commerciale separata tramite <https://github.com/mixmax111> o una GitHub Issue dedicata.

---

## 1. Principi Architetturali Fondamentali
1. **Nessun Paywall o Tracciamento Pubblicitario**: Qualsiasi contributo che introduca restrizioni a pagamento o telemetria di terzi invasiva verrà respinto.
2. **Onestà Documentale**: Nessuna funzione deve essere dichiarata come completa o funzionante nel README se non supportata da codice effettivo e test automatizzati.
3. **Sicurezza Fisiologica**: I vincoli medici (disclaimer persistente, pavimento calorico 1200/1500 kcal, protezione minori, gravidanza e allattamento, inibizione deficit/surplus automatico) sono prioritari su qualsiasi automazione AI.

---

## 2. Configurazione dell'Ambiente Locale
```bash
git clone https://github.com/mixmax111/HaruKaizen.git
cd HaruKaizen
npm install
npm run db:generate
```

> [!NOTE]
> Per le modifiche allo schema PostgreSQL (`schema.prisma`), utilizzare sempre migrazioni formali (`npx prisma migrate dev` in locale e `npm run db:migrate:deploy` in deploy/CI). Non usare mai `npm run db:push` su ambienti condivisi o di produzione.

---

## 3. Standard di Codice e Controllo Qualità (`v1.0.0-rc1`)
Prima di aprire una Pull Request, assicurati che tutti i controlli superino con successo:

```bash
# 1. Libreria condivisa (@harukaizen/shared): test unitari e typecheck
npm run build --workspace=@harukaizen/shared
npm test --workspace=@harukaizen/shared
npx tsc --noEmit -p packages/shared/tsconfig.json

# 2. Verifica assenza di test disabilitati (.skip/.todo) e ID Maestro
npm run lint:no-disabled-tests
npm run verify:maestro-ids

# 3. Backend API: linting, typecheck, test unit/PG17 ed E2E HTTP
npm run lint --workspace=api
npx tsc --noEmit -p apps/api/tsconfig.json
npm test --workspace=api
npm run test:e2e --workspace=api

# 4. Frontend Web (Next.js 16): ESLint, typecheck, build e Playwright E2E
npm run lint --workspace=apps/web
npx tsc --noEmit -p apps/web/tsconfig.json
npm run build --workspace=apps/web
npm run test:e2e --workspace=apps/web

# 5. App Mobile (Expo SDK 58): expo lint, typecheck, test SQLite/sync e bundle Android
npm run lint --workspace=apps/mobile
npx tsc --noEmit -p apps/mobile/tsconfig.json
npx tsc --noEmit -p apps/mobile/tsconfig.test.json
npm test --workspace=apps/mobile
npm run build:bundle --workspace=apps/mobile
```

---

## 4. Convenzioni sui Commit
Utilizziamo il formato **Conventional Commits**:
- `feat(nutrition): ...` per nuove funzionalità
- `fix(sync): ...` per correzioni di bug
- `docs(readme): ...` per aggiornamenti di documentazione
- `test(api): ...` per aggiunta di test automatizzati
- `refactor(...): ...` per refactoring senza modifiche di comportamento esterno

