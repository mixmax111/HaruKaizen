# 🤝 Guida per i Collaboratori (Contributing Guidelines)

Grazie per l'interesse nel contribuire a **HaruKaizen**! Questa guida descrive gli standard di codice, il flusso di lavoro e le regole per inviare pull request.

> [!IMPORTANT]
> **TODO per il Proprietario del Progetto**: Verificare e approvare le policy di branch e la licenza definitiva prima di accettare contributi esterni con copyright assegnato.

---

## 1. Principi Architetturali Fondamentali
1. **Nessun Paywall o Tracciamento Pubblicitario**: Qualsiasi contributo che introduca restrizioni a pagamento o telemetria di terzi invasiva verrà respinto.
2. **Onestà Documentale**: Nessuna funzione deve essere dichiarata come completa o funzionante nel README se non supportata da codice effettivo e test automatizzati.
3. **Sicurezza Fisiologica**: I vincoli medici (disclaimer, pavimento calorico 1200/1500 kcal, protezione minori, inibizione deficit/surplus automatico) sono prioritari su qualsiasi automazione AI.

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

## 3. Standard di Codice e Controllo Qualità
Prima di aprire una Pull Request, assicurati che tutti i controlli superino con successo:

```bash
# 1. Libreria condivisa (@harukaizen/shared): test unitari e typecheck
npm test --workspace=@harukaizen/shared
npx tsc --noEmit -p packages/shared/tsconfig.json

# 2. Verifica assenza di test disabilitati (.skip/.todo)
npm run lint:no-disabled-tests

# 3. Backend API: linting, build typecheck e test
# (Nota: 4 suite di integrazione DB richiedono PostgreSQL attivo tramite docker compose up -d)
npm run lint --workspace=api
npx tsc --noEmit -p apps/api/tsconfig.build.json
npm test --workspace=api

# 4. Frontend Web (Next.js 16): typecheck e build (cleanup ESLint programmato in Sprint 3)
npx tsc --noEmit -p apps/web/tsconfig.json
npm run build --workspace=web

# 5. App Mobile (Expo SDK 58): typecheck e test offline queue
npx tsc --noEmit -p apps/mobile/tsconfig.json
npx vitest run apps/mobile/src/services/offlineSyncQueue.spec.ts
```

---

## 4. Convenzioni sui Commit
Utilizziamo il formato **Conventional Commits**:
- `feat(nutrition): ...` per nuove funzionalità
- `fix(sync): ...` per correzioni di bug
- `docs(readme): ...` per aggiornamenti di documentazione
- `test(api): ...` per aggiunta di test automatizzati
- `refactor(...): ...` per refactoring senza modifiche di comportamento esterno

