# Macchina a Stati Finita del Timer di Allenamento (`timerMachineReducer`)

La macchina a stati finita (FSM) del timer di workout (`packages/shared/src/workout/timer-machine.ts`) è un reducer puro, sincrono e deterministico privo di effetti collaterali (nessun `setInterval`, nessun timer hardware interno). Tutte le transizioni dipendono esclusivamente dallo stato attuale, dall'evento ricevuto e dal parametro temporale obbligatorio `nowMs` espresso in millisecondi UTC.

---

## 1. Stati della Macchina (`TimerStatus`)

| Stato | Descrizione | `canStartNextSet` (FORCED) | `canStartNextSet` (ADVISORY) |
|---|---|---|---|
| `IDLE` | Stato iniziale di attesa sessione o prima dell'avvio del primo esercizio. | `true` | `true` |
| `PREPARATION` | Conto alla rovescia di preparazione prima di una serie di lavoro. | `false` | `false` |
| `WORK` | Esecuzione attiva della serie (a ripetizioni o a tempo). | `true` | `true` |
| `REST` | Recupero attivo tra serie. Timer a scalare. | `false` (bloccato fino a fine timer o `SKIP_REST`) | `true` (consultivo, sempre sbloccato) |
| `NEXT_SET` | Recupero concluso (naturalmente o via `SKIP_REST`) o serie terminata senza recupero. In attesa di avvio della serie successiva. | `true` | `true` |
| `PAUSED` | Timer sospeso temporaneamente (memorizza `previousStatus`). | Immutato | Immutato |
| `DONE` | Sessione di allenamento completata. | `false` | `false` |

---

## 2. Elenco Completo degli Eventi (`TimerEvent`)

| Evento | Payload | Semantica e Comportamento |
|---|---|---|
| `START_PREPARATION` | `{ durationSeconds: number, exerciseIndex?: number, setIndex?: number }` | Se `durationSeconds > 0`, passa a `PREPARATION` (`targetEndTime = nowMs + dur * 1000`). Se `0`, passa direttamente a `WORK`. |
| `START_WORK` | `{ clientSideId?: string, isTimeBased?: boolean, durationSeconds?: number }` | Avvia la serie di lavoro. Se `restStartedAtMs !== null`, calcola e chiude `actualRestSeconds = round((nowMs - restStartedAtMs - pausedAccumulatedMs) / 1000)`. Azzera `pausedAccumulatedMs`. |
| `FINISH_WORK` | `{ clientSideId?: string }` | Segnala il termine della serie di lavoro senza avviare automaticamente il recupero. Registra `lastCompletedSetClientId = clientSideId`, imposta `status = 'NEXT_SET'`, `canStartNextSet = true`. Se non in `WORK`, viene ignorato senza eccezioni. |
| `START_REST` | `{ clientSideId?: string, restSeconds: number, mode?: RestTimerMode }` | Avvia il timer di recupero per la serie appena conclusa. Registra `lastCompletedSetClientId` e imposta `restStartedAtMs = nowMs`. Se `restSeconds === 0`, passa a `NEXT_SET`. In modalità `FORCED`, `canStartNextSet = false`. |
| `FINISH_SET` | `{ clientSideId: string, restSeconds: number, mode?: RestTimerMode }` | Alias/combinazione di fine serie con avvio recupero: equivale a `START_REST` con memorizzazione obbligatoria del `clientSideId`. |
| `SKIP_REST` | Nessuno | Interrompe anticipatamente il blocco forzato del recupero: imposta `status = 'NEXT_SET'`, azzera `targetEndTime`, imposta `canStartNextSet = true`, ma **preserva** `restStartedAtMs` per calcolare il recupero effettivo al successivo `START_WORK`. |
| `PAUSE` | Nessuno | Sospende il timer attivo (`status = 'PAUSED'`, memorizza `previousStatus` e `pausedAtMs = nowMs`). Ignorato se in `IDLE`, `PAUSED` o `DONE`. |
| `RESUME` | Nessuno | Ripristina il timer sospeso (`status = previousStatus`). Calcola la durata della pausa, la accumula in `pausedAccumulatedMs` e incrementa `targetEndTime` della stessa durata. Ignorato se non in `PAUSED`. |
| `ADD_SECONDS` | `{ seconds: number }` | Incrementa il conto alla rovescia attivo aggiungendo `seconds` a `targetEndTime`, `totalDurationSeconds` e `secondsRemaining`. |
| `SUBTRACT_SECONDS` | `{ seconds: number }` | Riduce il conto alla rovescia attivo sottraendo `seconds` (senza mai scendere sotto `nowMs` né `totalDurationSeconds < 0`). |
| `EXTEND_REST` | `{ targetRestSeconds?: number, additionalSeconds?: number }` | Modifica la durata complessiva pianificata del recupero (`totalDurationSeconds` e ricalcolo coerente di `targetEndTime`). Ignorato se non in `REST` o `PAUSED`. |
| `TICK` | `{ nowMs: number }` | Aggiorna i secondi rimanenti (`secondsRemaining = ceil((targetEndTime - currentMs)/1000)`). Se il timer scade: `PREPARATION -> WORK`, `REST -> NEXT_SET` (con sblocco `canStartNextSet = true`), `WORK -> targetEndTime = null`. Include protezione anti-rollback orologio. |
| `FINISH_EXERCISE` | Nessuno | Incrementa `currentExerciseIndex` e azzera `currentSetIndex`. |
| `FINISH_SESSION` | Nessuno | Conclude la sessione (`status = 'DONE'`), azzera i puntatori temporali e disabilita ulteriori serie. |

---

## 3. Matrice Stati $\times$ Eventi

Nella matrice seguente:
- **Transizione**: indica il nuovo stato assunto o l'effetto sui campi di stato.
- **Ignorato**: l'evento non produce effetti e il reducer restituisce lo stato identico (`state`) senza generare eccezioni.

| Stato Attuale | `START_PREPARATION` | `START_WORK` | `FINISH_WORK` | `START_REST` / `FINISH_SET` | `SKIP_REST` | `PAUSE` | `RESUME` | `ADD_ / SUBTRACT_SECONDS` | `EXTEND_REST` | `TICK` (scadenza) | `FINISH_SESSION` |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **`IDLE`** | $\to$ `PREPARATION` (o `WORK` se 0s) | $\to$ `WORK` | Ignorato | $\to$ `REST` (o `NEXT_SET` se 0s) | Ignorato | Ignorato | Ignorato | Ignorato | Ignorato | Ignorato | $\to$ `DONE` |
| **`PREPARATION`** | Riavvia `PREPARATION` | $\to$ `WORK` | Ignorato | $\to$ `REST` | Ignorato | $\to$ `PAUSED` | Ignorato | Ricalcola fine prep. | Ignorato | $\to$ `WORK` (auto) | $\to$ `DONE` |
| **`WORK`** | $\to$ `PREPARATION` | Riavvia `WORK` | $\to$ `NEXT_SET` | $\to$ `REST` (o `NEXT_SET` se 0s) | Ignorato | $\to$ `PAUSED` | Ignorato | Ricalcola fine serie tempo | Ignorato | Fine tempo lavoro | $\to$ `DONE` |
| **`REST`** | $\to$ `PREPARATION` | $\to$ `WORK` (chiude `actualRest`) | Ignorato | Riavvia `REST` | $\to$ `NEXT_SET` (sblocca) | $\to$ `PAUSED` | Ignorato | Offset timer recupero | Estende obiettivo recupero | $\to$ `NEXT_SET` (sblocca) | $\to$ `DONE` |
| **`NEXT_SET`** | $\to$ `PREPARATION` | $\to$ `WORK` (chiude `actualRest`) | Ignorato | $\to$ `REST` | Ignorato | Ignorato | Ignorato | Ignorato | Ignorato | Ignorato | $\to$ `DONE` |
| **`PAUSED`** | Ignorato | Ignorato | Ignorato | Ignorato | $\to$ `NEXT_SET` (sblocca) | Ignorato | $\to$ `previousStatus` | Ignorato | Estende obiettivo recupero | Ignorato | $\to$ `DONE` |
| **`DONE`** | Ignorato | Ignorato | Ignorato | Ignorato | Ignorato | Ignorato | Ignorato | Ignorato | Ignorato | Ignorato | Ignorato |

---

## 4. Dettagli Architetturali e Invarianti

### A. Registrazione di `lastCompletedSetClientId`
- All'evento `FINISH_WORK` o `START_REST` / `FINISH_SET`, il client passa l'identificativo client-side (`clientSideId`) della serie appena completata.
- Lo stato salva `lastCompletedSetClientId = event.clientSideId ?? state.lastCompletedSetClientId`.
- Quando l'utente inizia la serie successiva tramite `START_WORK`, l'interfaccia o il servizio sincronizza il valore calcolato `actualRestSeconds` associandolo esattamente alla serie identificata da `lastCompletedSetClientId`.

### B. Differenza tra `EXTEND_REST` e `ADD_SECONDS`
- **`ADD_SECONDS`** (offset del timer attivo):
  Aggiunge un delta temporale secco (es. +15 secondi premuto dall'utente sui pulsanti rapidi `+15s` / `-15s` a video) direttamente al countdown in corso. Modifica `targetEndTime += seconds * 1000`, `totalDurationSeconds += seconds`, `secondsRemaining += seconds`.
- **`EXTEND_REST`** (modifica dell'obiettivo pianificato di recupero):
  Ricalcola la durata di recupero target pianificata per la serie corrente (es. passaggio esplicito da 60 a 90 secondi). Imposta `totalDurationSeconds` al nuovo valore target e calcola la nuova scadenza a partire dall'inizio del riposo (`restStartedAtMs`), tenendo conto delle pause accumulate (`pausedAccumulatedMs`), preservando la precisione cronometrica dell'atleta.

### C. Scadenza Naturale del Recupero e Misurazione Aperta
Quando il timer di recupero scade naturalmente (`currentMs >= targetEndTime` in `TICK`):
1. `status` passa a `'NEXT_SET'`.
2. In modalità `FORCED`, `canStartNextSet` diventa `true` (sbloccando il pulsante per registrare o avviare la serie successiva).
3. `targetEndTime` viene impostato a `null` e `secondsRemaining` a `0`.
4. **La misurazione resta aperta**: `restStartedAtMs` **non** viene azzerato in questo momento. Se l'atleta beve acqua o attende altri 20 secondi prima di iniziare effettivamente la serie successiva (`START_WORK`), il tempo reale trascorso include l'intero intervallo fino alla chiamata di `START_WORK`.
