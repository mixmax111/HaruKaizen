# HaruKaizen — Dossier di Revisione Clinica Esterna (Gate `3.4` Pre-GA)

| Campo | Valore |
|---|---|
| **Release Candidate** | `v1.0.0-rc2` (`com.harukaizen.sovereign`) |
| **Gate di Riferimento** | Priorità Storica **`3.4`** in [`ROADMAP.md`](../ROADMAP.md) |
| **Stato** | **Dossier pronto — Sign-off clinico esterno pendente (Pre-GA `v1.0.0`)** |
| **Scopo del documento** | Fornire a un medico, medico dello sport o dietista/biologo nutrizionista abilitato l'inventario completo, verificabile e tracciabile al codice sorgente di tutte le formule nutrizionali, di allenamento e dei guardrail clinici implementati in HaruKaizen, per l'approvazione indipendente prima del rilascio GA `v1.0.0`. |
| **Documenti correlati** | [`PRIVACY_POLICY.md`](../PRIVACY_POLICY.md) · [`docs/play-store-release.md`](./play-store-release.md) · [`ROADMAP.md`](../ROADMAP.md) |

> **Nota sulla natura dello strumento (NON dispositivo medico):** HaruKaizen è un'applicazione software **informativa** di tracciamento personale per fitness e nutrizione. **Non** è un dispositivo medico, **non** fornisce diagnosi cliniche né prescrizioni terapeutiche o dietetiche. Il testo seguente è mostrato in modo persistente nell'interfaccia Web e Mobile (`PERSISTENT_MEDICAL_DISCLAIMER_IT`, `packages/shared/src/nutrition/clinical-guardrails.ts:4-5`):
>
> *"HaruKaizen è uno strumento informativo di tracciamento fitness e nutrizione, non fornisce diagnosi né prescrizioni mediche. Consulta un medico o nutrizionista prima di modifiche dietetiche rilevanti."*

---

## 1. Inventario Completo delle Formule (Monorepo `@harukaizen/shared`)

Tutti i calcoli deterministici condivisi tra API NestJS, Web Next.js e Mobile Expo (SQLite standalone) risiedono in `packages/shared/src/`. Zero dipendenze server-only nei moduli di dominio puro.

### 1.1 Calcolo Età Anagrafica — `packages/shared/src/nutrition/age.ts`

- **Funzione**: `calculateAge(birthDate: Date | string, referenceDate?: Date): number`
- **Formula**: differenza in anni solari tra `referenceDate` (default data corrente) e `birthDate`, decrementata di `1` se il mese/giorno di nascita non è ancora trascorso nell'anno di riferimento; clamp finale `Math.max(0, age)`.
- **Validazione**: lancia `Error('Data di nascita non valida')` su date non parsabili; i moduli clinici a valle gestiscono l'eccezione trattando l'età come sconosciuta (`isAgeKnown = false`).

### 1.2 BMR, TDEE Base & Helper Legacy — `packages/shared/src/constants/nutrition.ts`

- **Funzione**: `calculateBMR({ weightKg, heightCm, birthDate, sex })` — **Mifflin-St Jeor**:
  - Uomo (`'M'`): `BMR = 10 × weightKg + 6.25 × heightCm − 5 × age + 5`
  - Donna (`'F'`): `BMR = 10 × weightKg + 6.25 × heightCm − 5 × age − 161`
- **Funzione**: `calculateTDEE(bmr, lifestyleMultiplier) = bmr × lifestyleMultiplier`
- **Costante**: `ACTIVITY_MULTIPLIERS`:

| Livello (`lifestyleMultiplier`) | Valore | Descrizione |
|---|---|---|
| `SEDENTARY` | `1.2` | Poco o nessun esercizio |
| `LIGHT` | `1.375` | Esercizio leggero 1–3 gg/sett |
| `MODERATE` | `1.55` | Esercizio moderato 3–5 gg/sett |
| `ACTIVE` | `1.725` | Esercizio intenso 6–7 gg/sett |
| `VERY_ACTIVE` | `1.9` | Esercizio molto intenso + lavoro fisico |

- **Helper accessori**: `calculateSetVolume(weightKg, reps) = weightKg × reps` e `estimateCaloriesBurned({ metValue, weightKg, durationMinutes }) = metValue × weightKg × (durationMinutes / 60)` (per la stima biomeccanica completa delle sessioni v. §1.13).

### 1.3 Motore TDEE Baseline & Macronutrienti — `packages/shared/src/nutrition/tdee-engine.ts`

- **Funzione**: `calculateNutritionalTargets(input: TdeeEngineInput): TdeeEngineResult`
- **Costante**: `PHYSIOLOGICAL_LIMITS`:

| Costante | Valore | Significato clinico / applicativo |
|---|---|---|
| `MIN_CALORIC_FLOOR_FEMALE` | `1200` kcal/die | Pavimento calorico minimo donne (e default se sesso non specificato) |
| `MIN_CALORIC_FLOOR_MALE` | `1500` kcal/die | Pavimento calorico minimo uomini |
| `MIN_FAT_PER_KG` | `0.6` g/kg | Minimo lipidico assoluto in `AUTO` / avviso in `MANUAL` |
| `OPTIMAL_MIN_FAT_PER_KG` | `0.8` g/kg | Riferimento minimo lipidico ottimale |
| `DEFICIT_MIN` / `DEFICIT_DEFAULT` / `DEFICIT_MAX` | `10%` / `15%` / `25%` | Range deficit calorico consentito per `CUT` |
| `SURPLUS_MIN` / `SURPLUS_DEFAULT` / `SURPLUS_MAX` | `5%` / `10%` / `10%` | Range surplus calorico consentito per `BULK` |
| `PROTEIN_MIN_G_KG` / `PROTEIN_DEFAULT_G_KG` / `PROTEIN_MAX_G_KG` | `1.6` / `2.0` / `2.2` g/kg | Range proteico configurabile |
| `FAT_PCT_MIN` / `FAT_PCT_DEFAULT` / `FAT_PCT_MAX` | `20%` / `25%` / `35%` | Quota calorica lipidica |
| `FIBER_PER_1000_KCAL` | `14` g / 1000 kcal | Target fibre proporzionale al budget energetico |
| `PRACTICAL_MIN_CARBS_G` *(costante interna, riga 244)* | `30` g | Soglia pratica minima carboidrati (120 kcal; non minimo fisiologico assoluto) |

- **Sanitizzazione input**: `weightKg = Math.max(25, input.weightKg)`, `heightCm = Math.max(80, input.heightCm)`, `lifestyleMultiplier >= 1.0` (fallback `1.2`).
- **Blocco `AUTO` per profili protetti o età ignota**: `canAutoCalculate = isAgeKnown && !isSpecialGroup`, dove `isSpecialGroup = isUnderage (< 18 anni) || isPregnant || isLactating`. Se non idoneo, l'engine forza `targetMode = 'MANUAL'` ed emette `advisoryWarnings` (e `CLINICAL_DISCLAIMER_SPECIAL_GROUP` per i gruppi speciali).
- **Override adattivo**: `adaptiveTdeeOverride` viene accettato solo se numero finito nell'intervallo **`[1100, 5500]` kcal**.
- **Algoritmo di ripartizione in `AUTO`**:
  1. Target teorico: `CUT → round(effectiveBaseTdee × (1 − deficitPct/100))`, `MAINTENANCE → effectiveBaseTdee`, `BULK → round(effectiveBaseTdee × (1 + surplusPct/100))`.
  2. Applicazione pavimento fisiologico: se `< 1200` (F) / `< 1500` (M), eleva al pavimento e imposta `floorAdjustmentApplied = true`.
  3. Proteine `round(weightKg × proteinPerKg)`; grassi `max(round(weightKg × 0.6), round(finalTargetKcal × fatPct% / 9))`.
  4. Se `P×4 + F×9 + 120 > finalTargetKcal`, riduce gradualmente le proteine fino a `1.6 g/kg` prima di comprimere i carboidrati.
  5. Carboidrati residui `round((finalTargetKcal − P×4 − F×9) / 4)`, con clamp pratico a `30 g` (emette avviso esplicito se la somma kcal dei macro supera il target).
  6. Fibre: `round((finalTargetKcal / 1000) × 14)`.
- **Modalità `MANUAL`**: mantiene i valori inseriti dall'utente (fallback kcal `baseTdee ?? 2000`), emettendo `advisoryWarnings` se `manualKcal < 1200`/`1500` o `fatPerKg < 0.6 g/kg` (richiede conferma esplicita UI, v. §2.2).
- **Disclaimer esportati**: `CLINICAL_DISCLAIMER_SPECIAL_GROUP` (righe 70–71) e `GENERAL_MEDICAL_DISCLAIMER` (righe 73–74).

### 1.4 Motore Adaptive TDEE V2 (Media Esponenziale EWMA) — `packages/shared/src/nutrition/adaptive-tdee.ts`

- **Funzioni**: `calculateWeightTrend`, `calculateAdaptiveTdee`, `buildWeeklyCheckInProposal`.
- **Costante**: `ADAPTIVE_TDEE_CONSTANTS`:

| Costante | Valore | Ruolo |
|---|---|---|
| `KCAL_PER_KG_BODYWEIGHT` | `7700` kcal/kg | Equivalente energetico stimato per kg di variazione di peso trend |
| `EWMA_ALPHA` | `0.2` | Fattore di smorzamento giornaliero del trend peso |
| `MIN_WEIGH_IN_DAYS` | `4` | Minimo giorni distinti con pesata valida |
| `MIN_SPAN_DAYS` | `7` | Ampiezza minima (giorni) tra prima e ultima pesata |
| `MIN_NUTRITION_DAYS` | `7` | Minimo giorni di diario alimentare completo |
| `MIN_VALID_LOG_KCAL` | `500` kcal/die | Soglia minima per considerare un giorno nutrizionale completo (esclude log parziali) |
| `ADAPTIVE_TDEE_BLEND_WEIGHT` | `0.35` | Peso del nuovo TDEE stimato rispetto al prior (`0.65 × priorTdee + 0.35 × rawEstimated`) |
| `MAX_WEEKLY_TDEE_SHIFT_KCAL` | `150` kcal | Tetto variazione settimanale del TDEE stimato rispetto al prior |
| `MAX_WEEKLY_TARGET_DELTA_KCAL` | `200` kcal | Tetto variazione settimanale del target calorico proposto |
| `MIN_TDEE_KCAL` / `MAX_TDEE_KCAL` | `1100` / `5500` kcal | Limiti assoluti plausibilità TDEE |

- **Filtro di plausibilità pesate**: ammette solo valori finiti con `20 < weightKg < 400`.
- **Formula EWMA con correzione gap**: `gapDays = clamp(diffDaysUtc, 1, 7)`, `effectiveAlpha = 1 − (1 − 0.2)^gapDays`, `trend_i = trend_{i-1} + effectiveAlpha × (rawWeight_i − trend_{i-1})`.
- **Stima energetica**: `deltaTrendKg = trendEnd − trendStart`, `dailyEnergyBalance = (deltaTrendKg / spanDays) × 7700`, `rawEstimatedTdee = avgDailyIntakeKcal − dailyEnergyBalance`. Seguono blend (`0.35`), clamp shift settimanale (`±150 kcal`), clamp assoluto (`[1100, 5500]`).
- **Tiers di affidabilità (`confidence`)**:
  - `HIGH`: `weighInDaysCount >= 8` **e** `nutritionDaysCount >= 12`
  - `MEDIUM`: `weighInDaysCount >= 5` **e** `nutritionDaysCount >= 9`
  - `LOW`: altrimenti
- **Stati e blocchi clinici (`AdaptiveCheckInStatus`)**: `BLOCKED_AGE_UNKNOWN`, `BLOCKED_SPECIAL_GROUP` (`<18`, gravidanza, allattamento), `INSUFFICIENT_DATA`, `READY`. In modalità `MANUAL`, il check-in stima il dispendio ma **non** sovrascrive automaticamente i target manuali. In `AUTO`, il nuovo target rispetta sempre il cap `±200 kcal/sett` e i pavimenti `1200`/`1500 kcal`, ribilanciando i macro (`rebalanceMacrosForTargetCalories`).

### 1.5 Modulazione Giorni Workout / Rest (V3) — `packages/shared/src/nutrition/day-type-targets.ts`

- **Funzioni**: `normalizeTargetModeSettings`, `resolveDayType`, `applyDayTypeTargetModulation`.
- **Costante**: `DEFAULT_TARGET_MODE_SETTINGS`:
  - `dayTypeCyclingEnabled: false`
  - `workoutDayCalorieDeltaPct: 10` (clamp `0..25%`)
  - `restDayCalorieDeltaPct: -10` (clamp `-20..0%`)
  - `carbsModulationPriority: true` (se `false`, ridistribuzione proporzionale carboidrati/grassi a proteine costanti)
  - `scheduledWorkoutDays: []` (giorni ISO `1 = Lun .. 7 = Dom`)
  - `autoDetectFromWorkoutLogs: true`
  - `activeAdaptiveTdeeKcal: null` (accettato solo se in `[1100, 5500]`)
- **Priorità risoluzione `resolveDayType`**: `WORKOUT_LOG` (se `autoDetectFromWorkoutLogs` e log presente) → `SCHEDULE` (giorno ISO pianificato) → `DEFAULT` (`'REST'`).
- **Protezioni cliniche**: modulazione disabilitata se `baseTargets.isSpecialGroup || !baseTargets.isAgeKnown`. Nei giorni di riposo, protezione pavimento minimo `1200`/`1500 kcal`, `minFatG = round(weightKg × 0.6)`, `PRACTICAL_MIN_CARBS_G = 30 g`, fibre `14 g / 1000 kcal`.

### 1.6 Bilancio Calorico Giornaliero & Completezza Fibre — `packages/shared/src/nutrition/calorie-balance.ts`

- **Funzione**: `calculateDailyCalorieBalance(input)`
  - Modalità **`SIMPLE`**: il moltiplicatore TDEE include già l'attività tipica settimanale; le calorie allenamento **non** vengono sommate (`recoveredBurnedCalories = 0`, `netEstimatedBalance = eatenCalories − baseTdee`).
  - Modalità **`ACTIVE`**: recupera una quota delle sole calorie **interne** da workout (`burnedCalorieRecoveryPct`, default `50%`, clamp `0..100%`): `effectiveTargetCalories = targetCalories + round(burnedCalories × recoveryPct/100)`, `netEstimatedBalance = eatenCalories − (baseTdee + burnedCalories)`.
  - **Tutela gruppi speciali**: se `isSpecialGroup || !isAgeKnown`, imposta `isBalanceHidden = true` e `netEstimatedBalance = null` (nasconde il bilancio netto numerico).
- **Funzione**: `calculateDailyFiberSummary(input)` — se un solo log ha `fiberConsumed === null/undefined`, restituisce `totalFiberG = null`, `isFiberIncomplete = true`, `displayValue = 'n.d.'` per evitare false sottostime.

### 1.7 Calcolatore Ricette & Conversione Unità — `packages/shared/src/nutrition/recipe-calculator.ts`

- **Funzione**: `convertIngredientToGrams(quantity, unit, servingSizeG?, densityGPerMl = 1.0)`:
  - `'g'` → `quantity` (stima `false`)
  - `'ml'` → `quantity × (densityGPerMl > 0 ? densityGPerMl : 1.0)`
  - `'serving'` / `'piece'` → `quantity × servingSizeG` se `> 0`; altrimenti **fallback prudente `quantity × 100 g`** con flag `isServingEstimated = true`.
  - Unità sconosciute → trattate come grammi.
- **Funzioni**: `calculateRecipeNutrition` (totali, per porzione, su 100 g crudi o su `finishedWeightG` cotto; fibre/sodio marcati `null` se anche un solo ingrediente manca del dato) e `calculatePortionSnapshot` (`SERVING`, `FRACTION`, `GRAMS` consentito solo con `finishedWeightG`).

### 1.8 Target Idratazione — `packages/shared/src/nutrition/hydration.ts`

- **Costanti**:
  - `HYDRATION_QUICK_PRESETS_ML = [250, 500, 750]` ml
  - `HYDRATION_LIMITS`: `MIN_TARGET_ML: 1000`, `MAX_TARGET_ML: 6000`, `DEFAULT_TARGET_ML: 2500`, `MIN_ENTRY_ML: 10`, `MAX_ENTRY_ML: 3000`
- **Funzione**: `calculateHydrationTargetMl({ weightKg, workoutMinutesToday, customTargetMl })`:
  - Se `customTargetMl` è in `[1000, 6000]` → usa `round(customTargetMl)`.
  - Se peso valido (`> 0`): `clamp(round50(clamp(weightKg, 35, 160) × 35 + round((workoutMinutesToday / 60) × 500)), 1500, 4500)`.
  - Se peso assente/non valido: base `2500 ml` + bonus workout `500 ml/h`, arrotondato ai `50 ml` e clamp `[1500, 4500]`.
- **Funzione**: `calculateDailyHydrationSummary(entries, targetMl)` — calcola `totalMl`, `remainingMl`, `percentComplete` (clamp `0..100`), `isGoalReached`.

### 1.9 Micronutrienti (10 Vitamine + 8 Minerali) — `packages/shared/src/nutrition/micronutrients.ts`

- **Funzioni**: `normalizeMicronutrients` (valori ammessi `[0, 1_000_000]`), `scaleMicronutrientsForGrams`, `aggregateDailyMicronutrients`.
- **Soglie di stato (`MicronutrientStatus`)**:
  - Nutrienti standard (17): `OPTIMAL` (`>= 100%` RDI), `ON_TRACK` (`60%–99%`), `LOW` (`< 60%`).
  - Limite superiore (`sodiumMg`, `isUpperLimit: true`): `LIMIT_EXCEEDED` (`> 2000 mg`), `ON_TRACK` (`>= 85%`, cioè `1700–2000 mg`), `OPTIMAL` (`< 85%`).

| Chiave | Nome (IT) | Gruppo | Unità | RDI Uomo (`M`) | RDI Donna (`F`) | Nota |
|---|---|---|---|---:|---:|---|
| `vitaminAMcg` | Vitamina A (RAE) | Vitamina | `µg` | `700` | `600` | — |
| `vitaminCMg` | Vitamina C | Vitamina | `mg` | `105` | `85` | — |
| `vitaminDMcg` | Vitamina D | Vitamina | `µg` | `15` | `15` | — |
| `vitaminEMg` | Vitamina E | Vitamina | `mg` | `13` | `12` | — |
| `vitaminKMcg` | Vitamina K | Vitamina | `µg` | `140` | `140` | — |
| `vitaminB1Mg` | Vitamina B1 (Tiamina) | Vitamina | `mg` | `1.2` | `1.1` | — |
| `vitaminB2Mg` | Vitamina B2 (Riboflavina) | Vitamina | `mg` | `1.6` | `1.3` | — |
| `vitaminB6Mg` | Vitamina B6 | Vitamina | `mg` | `1.3` | `1.3` | — |
| `vitaminB12Mcg` | Vitamina B12 | Vitamina | `µg` | `2.4` | `2.4` | — |
| `folateMcg` | Folati (Vit. B9) | Vitamina | `µg` | `400` | `400` | — |
| `calciumMg` | Calcio | Minerale | `mg` | `1000` | `1000` | — |
| `ironMg` | Ferro | Minerale | `mg` | `10` | `18` | Differenziato per sesso |
| `magnesiumMg` | Magnesio | Minerale | `mg` | `350` | `300` | Differenziato per sesso |
| `potassiumMg` | Potassio | Minerale | `mg` | `3900` | `3900` | — |
| `sodiumMg` | Sodio | Minerale | `mg` | `2000` | `2000` | **`isUpperLimit: true`** |
| `zincMg` | Zinco | Minerale | `mg` | `12` | `9` | Differenziato per sesso |
| `phosphorusMg` | Fosforo | Minerale | `mg` | `700` | `700` | — |
| `seleniumMcg` | Selenio | Minerale | `µg` | `55` | `55` | — |

### 1.10 Catalogo Alimenti Italiano CREA / INRAN — `packages/shared/src/nutrition/crea-inran-catalog.ts`

- **Costante**: `CREA_INRAN_FOODS` — **100 alimenti** codificati `CREA-0001`..`CREA-0100`, valori per 100 g di parte edibile + `servingSizeG` e mappa `micronutrients`.
- **Fonte (`CREA_CATALOG_ATTRIBUTION`)**: *CREA — Consiglio per la ricerca in agricoltura e l'analisi dell'economia agraria (Centro di ricerca Alimenti e Nutrizione)*, **Tabelle di composizione degli alimenti (Aggiornamento 2019)** (`https://www.alimentinutrizione.it/tabelle-nutrizionali/ricerca-per-alimento`).
- **Distribuzione per le 8 categorie**: Cereali e derivati (`16`), Carni e salumi magri (`12`), Pesce e frutti di mare (`11`), Uova e latticini (`13`), Legumi e proteine vegetali (`9`), Verdure e ortaggi (`17`), Frutta fresca (`12`), Grassi sani, frutta secca e bevande (`10`).

### 1.11 Stima 1RM, Record Personali (PR) & Progressive Overload — `packages/shared/src/workout/progression.ts`

- **Funzione**: `calculateEstimated1RM(weightKg, reps, formula = 'EPLEY')`:
  - `weightKg <= 0` o `reps <= 0` → `0`.
  - `reps === 1` → valore esatto `round1(weightKg)`.
  - Per `reps >= 2`: `clampedReps = Math.min(36, Math.trunc(reps))`.
    - **`EPLEY`**: `weight × (1 + clampedReps / 30)`
    - **`BRZYCKI`**: `weight × (36 / (37 − clampedReps))`
    - **`AVERAGE`**: `clampedReps > 12 ? EPLEY : (EPLEY + BRZYCKI) / 2`
- **Esclusione riscaldamento**: `isWorkingSet()` esclude tutte le serie con `setType === 'WARMUP'` da 1RM, volume, ghost e PR.
- **Tipologie PR (`PrType`)**: `WEIGHT_PR`, `E1RM_PR`, `VOLUME_PR`.
- **Progressive Overload (`buildExerciseGhostAndOverload`)**: parsing range ripetizioni (`parseRepsTargetRange`, default `8–12`); incrementi `2.5 kg` (bilanciere / `legs` / `back`), `1.25 kg` (carichi `< 20 kg`), altrimenti `2.0 kg`. Azioni: `INCREASE_WEIGHT` (tutte le serie `>= maxReps` e `maxRpe <= 8.5`), `HOLD_AND_CONSOLIDATE` (`maxRpe >= 9.5` o serie `< minReps`), `ADD_REP`, `ESTABLISH_BASELINE`.

### 1.12 Heatmap Volume Muscolare (MEV / MAV / MRV) — `packages/shared/src/workout/muscle-volume.ts`

- **Tassonomia**: **13 gruppi anatomici** (`AnatomicalMuscleGroup`) mappati deterministicamente alle **6 macro-categorie legacy** (`LegacyMacroCategory`: `CHEST`, `BACK`, `LEGS`, `SHOULDERS`, `ARMS`, `CORE`).
- **Esercizi seed (`RAW_SEED_EXERCISE_MAPPINGS` / `SEED_EXERCISE_MUSCLE_MAP`)**: **58 voci totali** (**54** esercizi con `primaryMuscleGroup` anatomico assegnato + **4** esercizi `CARDIO` con `primaryMuscleGroup: null`).
- **Regole di conteggio frazionato (`calculateMuscleVolumeHeatmap`)**:
  - Serie `WARMUP` (`setType === 'WARMUP'` o `isWarmup === true`) escluse.
  - Peso primario: **`1.0`**. Peso secondario: **`0.5`** (configurabile via `secondaryWeight >= 0`).
  - Deduplicazione: un gruppo primario presente anche tra i secondari viene rimosso dai secondari.
  - Esercizi unilaterali: conteggiati `1×` per serie (salvo `unilateralDoubleCountOverride === true` → `2×`).
- **Risoluzione soglie a 3 livelli (`resolveMuscleVolumeThresholds`)**: per singolo campo (`mev`, `mavMin`, `mavMax`, `mrv`) con priorità `MESOCYCLE` → `USER` → `DEFAULT`.
- **Validazione (`validateMuscleVolumeThresholds`)**: impone numeri finiti e ordinamento `0 <= mev <= mavMin <= mavMax <= mrv`.
- **5 Stati (`MuscleVolumeStatus`)**: `NO_DATA` (zero serie allenanti valide nel periodo), `BELOW_MEV` (`< mev`), `OPTIMAL_MAV` (`mev..mavMax`, con flag `inIdealMavRange` in `mavMin..mavMax`), `APPROACHING_MRV` (`mavMax < x <= mrv`), `OVER_MRV` (`> mrv`).
- **Tabella completa `DEFAULT_MUSCLE_VOLUME_THRESHOLDS`** (serie efficaci/settimana):

| Gruppo Anatomico (`AnatomicalMuscleGroup`) | Etichetta IT | Macro Legacy | MEV | MAV min | MAV max | MRV |
|---|---|---|---:|---:|---:|---:|
| `CHEST` | Petto | `CHEST` | 8 | 12 | 20 | 22 |
| `LATS` | Dorsali | `BACK` | 10 | 12 | 20 | 25 |
| `UPPER_BACK` | Schiena Alta | `BACK` | 8 | 12 | 20 | 25 |
| `QUADS` | Quadricipiti | `LEGS` | 8 | 12 | 18 | 20 |
| `HAMSTRINGS` | Femorali | `LEGS` | 6 | 10 | 16 | 20 |
| `GLUTES` | Glutei | `LEGS` | 4 | 8 | 14 | 16 |
| `CALVES` | Polpacci | `LEGS` | 8 | 12 | 16 | 20 |
| `FRONT_DELT` | Deltoidi Anteriori | `SHOULDERS` | 4 | 6 | 12 | 16 |
| `SIDE_DELT` | Deltoidi Laterali | `SHOULDERS` | 8 | 16 | 22 | 26 |
| `REAR_DELT` | Deltoidi Posteriori | `SHOULDERS` | 6 | 12 | 18 | 22 |
| `BICEPS` | Bicipiti | `ARMS` | 8 | 12 | 18 | 22 |
| `TRICEPS` | Tricipiti | `ARMS` | 6 | 10 | 14 | 18 |
| `CORE` | Core | `CORE` | 6 | 10 | 16 | 20 |

### 1.13 Dispendio Energetico Biomeccanico Allenamento — `packages/shared/src/workout/expenditure.ts`

- **Funzione**: `calculateWorkoutExpenditure(input)`
- **Equazione ACSM**: `kcal/min = (MET × 3.5 × weightKg) / 200` (peso fallback `75 kg` se mancante/non positivo).
- **Metabolismo basale della sessione**: `1 MET basale = 1.05 kcal/kg/h` (`3.5 × 60 / 200`), quindi `netKcal = Math.max(0, round(grossKcal − basalKcal))`.
- **Parametri e cap**:
  - `activeMet` per singola serie capped a **`8.5 MET`** (warmup fisso a `3.0 MET`; ripetizioni: `base` default `5.5` + `max(0, (rpe − 7) × 0.4)` + `min(2.0, (weightKg / safeWeight) × 1.5)`; esercizi a tempo: `clamp(metBase, 1.5, 8.5)`).
  - `TUT` (Time Under Tension): ripetizioni `clamp(reps × 3.5, 15, 75)` s; esercizi a tempo `clamp(durationSeconds, 5, 3600)` s.
  - Recupero tra serie: `clamp(restSeconds, 30, 180)` s (default `60 s` warmup, `90 s` working), `restMet = 1.3` (warmup) / `1.8` (working).
  - **Filtro anti-standby**: se la durata wall-clock `sessionDurationMinutes > 1.5 × effectiveDurationMinutes`, `finalDurationMinutes` viene troncato a `effectiveDurationMinutes`; eventuale eccesso entro `1.5×` è contato a riposo passivo (`1.0 MET`).

---

## 2. Inventario Guardrail Clinici — `packages/shared/src/nutrition/clinical-guardrails.ts`

Il motore `evaluateClinicalGuardrails(input)` è deterministico, condiviso da API, Web e Mobile e verifica in modo preventivo le condizioni di rischio prima di chiamate AI o salvataggi manuali.

### 2.1 Regole e Soglie (`evaluateClinicalGuardrails` / `getMinSafeCaloricFloorKcal`)

| Condizione valutata | Soglia / Logica | Effetto booleano | Azione / Messaggio |
|---|---|---|---|
| **Soglia calorica minima (`getMinSafeCaloricFloorKcal`)** | `< 1500 kcal/die` (`sex === 'M'`) · `< 1200 kcal/die` (`sex === 'F'` o non specificato) | `isBelowCaloricFloor = true`, `requiresClinicalWarning = true` | Avviso clinico esplicito; in `MANUAL` richiede conferma utente prima del salvataggio |
| **Sottopeso (BMI)** | `weightKg / (heightCm / 100)²` arrotondato a 1 decimale `< 18.5` | `blockPrescriptiveDeficit = true`, `requiresClinicalWarning = true` | Segnalazione rischio clinico per protocolli restrittivi e blocco deficit nei prompt AI |
| **Minore di 18 anni (`isUnderage`)** | `isUnderage === true`, `age < 18`, oppure `calculateAge(birthDate) < 18` | `isSpecialGroup = true`, `blockPrescriptiveDeficit = true`, `requiresClinicalWarning = true` | Forza `MANUAL` in `tdee-engine`; blocca deficit e check-in adattivo; vieta prescrizioni AI |
| **Gravidanza (`isPregnant`)** | `Boolean(input.isPregnant)` | `isSpecialGroup = true`, `blockPrescriptiveDeficit = true`, `requiresClinicalWarning = true` | Forza `MANUAL`; blocca deficit e check-in adattivo; vieta prescrizioni AI |
| **Allattamento (`isLactating`)** | `Boolean(input.isLactating)` | `isSpecialGroup = true`, `blockPrescriptiveDeficit = true`, `requiresClinicalWarning = true` | Forza `MANUAL`; blocca deficit e check-in adattivo; vieta prescrizioni AI |

*(Nota: in `evaluateClinicalGuardrails`, `targetKcal` non positivo o assente non attiva `isBelowCaloricFloor`; una `birthDate` non valida viene catturata senza eccezioni nel pre-check.)*

### 2.2 Punti di Enforcement Verificati nell'Architettura

1. **Blocco deficit prescrittivo & anti-PED nei prompt AI Coach (API Backend)**:
   - [`apps/api/src/ai/prompts/prompt-builder.service.ts`](../apps/api/src/ai/prompts/prompt-builder.service.ts) (righe `29`, `109–123`, `141–144`, `155–159`), invocato da `ai-sandbox.service.ts` (righe `50`, `103`) e `ai-insights.service.ts` (riga `38`).
   - **Regola 1**: divieto tassativo di sostanze dopanti, AAS, SARM, clenbuterolo, ormoni tiroidei o farmaci anoressizzanti non autorizzati.
   - **Regola 2**: iniezione esplicita di `warningReasons` dal pre-check deterministico.
   - **Regola 3**: escalation su marcatori ematici fuori norma (AST/ALT elevate, creatinina elevata, eGFR ridotta, glicemia a digiuno `> 126 mg/dL`, dislipidemia marcata) con popolazione obbligatoria di `clinicalWarning` o avviso in `coachMessage`/`actionItems`.
   - **Regola 4 (`blockPrescriptiveDeficit === true`)**: divieto assoluto di suggerire deficit calorici, tagli drastici, dimagrimento o piani alimentari prescrittivi; consigli limitati a benessere generale, sonno, idratazione e movimento leggero con invito a consultare medico/pediatra/nutrizionista.
   - **Anti-Double-Counting** nel prompt utente (righe `155–159`): istruzione esplicita che le calorie attive wearable sono strettamente informative e non vanno sommate al bilancio calorico o al TDEE.
2. **Blocco deficit prescrittivo & anti-PED nel Coach AI Standalone (Mobile)**:
   - [`apps/mobile/src/services/standaloneAiCoach.ts`](../apps/mobile/src/services/standaloneAiCoach.ts) (righe `91`, `215`, `388–394`): richiama `evaluateClinicalGuardrails` sui dati locali SQLite e inserisce le medesime regole assolute (soglie `1500`/`1200`, divieto sostanze dopanti, blocco assoluto deficit per gruppi protetti/sottopeso, regola Anti-Double-Counting wearable).
3. **Conferma esplicita in modalità `MANUAL` sotto la soglia minima**:
   - **Web**: [`apps/web/components/nutrition/NutritionSettingsModal.tsx`](../apps/web/components/nutrition/NutritionSettingsModal.tsx) (righe `749–791`) — banner `data-testid="manual-floor-warning"`, checkbox obbligatoria `data-testid="manual-floor-confirm-checkbox"` e disabilitazione del pulsante submit finché non confermata.
   - **Mobile**: [`apps/mobile/app/(tabs)/profile.tsx`](../apps/mobile/app/%28tabs%29/profile.tsx) (righe `486–490`, `1245–1272`) — badge *"Sotto soglia consigliata"*, `Switch` `testID="mobile-manual-floor-confirm-switch"` e blocco del salvataggio con errore esplicito se la conferma non è attiva.
4. **Banner medico persistente (`PERSISTENT_MEDICAL_DISCLAIMER_IT`)**:
   - **Web**: `apps/web/components/common/MedicalDisclaimerBanner.tsx` (montato in `apps/web/app/nutrition/page.tsx:268`, `apps/web/app/insights/page.tsx:98`, `apps/web/components/profile/ProfileSettingsModal.tsx:448`).
   - **Mobile**: `apps/mobile/src/components/common/MedicalDisclaimerBanner.tsx` (montato in `apps/mobile/app/(tabs)/nutrition.tsx:1743`, `apps/mobile/app/(tabs)/profile.tsx:746`, `apps/mobile/app/insights.tsx:508`).
5. **Regola Anti-Double-Counting & integrità dati Wearables — `packages/shared/src/wearables/wearables.ts`**:
   - Disclaimer verbatim (`WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT`, righe `49–50`): **`"Solo informativo — non sommato al bilancio calorico"`**.
   - Le `activeCaloriesKcal` importate da wearable non entrano mai in `WorkoutLog` né in `calculateDailyCalorieBalance`.
   - **Deduplicazione temporale peso**: priorità ai record `MANUAL` entro finestra **`±15 min`** (`WEIGHT_DEDUP_WINDOW_MS = 15 * 60 * 1000`) e scarto **`< 0.1 kg`** (`WEIGHT_DEDUP_DELTA_KG = 0.1`).
   - **Anti-Echo**: ignora ogni record originato da **`com.harukaizen.sovereign`** (`HARUKAIZEN_APP_IDENTIFIER`) o suoi prefissi.

---

## 3. Sintesi Pre-Build Check Mobile (`v1.0.0-rc2`)

Verifica eseguita con `EAS_BUILD_PROFILE=production npx expo config --type prebuild --json` in `apps/mobile` (dettagli completi in [`docs/play-store-release.md`](./play-store-release.md)):

- **`usesCleartextTraffic: false`** in produzione (comunicazioni esclusivamente HTTPS/TLS verso server esterni o self-hosted).
- **Zero permessi `android.permission.health.*`** inclusi nel manifest Android `v1.0` (nessun accesso on-device ai dati sanitari Android in questa release; l'integrazione nativa Health Connect/HealthKit è pianificata in **`v1.1` — Sprint 13**).
- **Identificativo pacchetto**: `com.harukaizen.sovereign`, asset grafici (`icon`, `adaptive-icon`, `splash-icon`) verificati `1024×1024` PNG, file di firma esclusi da Git (`.gitignore`).

---

## 4. Checklist Formale di Revisione e Sign-Off Clinico Esterno Pre-GA (`v1.0.0`)

Da compilare a cura del professionista sanitario indipendente prima della rimozione del suffisso `-rc2` e del rilascio `v1.0.0` GA:

| # | Area | Riferimento Codice | Criterio Clinico di Verifica | Esito | Note / Raccomandazioni | Firma / Data |
|---|---|---|---|---|---|---|
| 1 | **BMR & Moltiplicatori Attività** | `constants/nutrition.ts`, `nutrition/tdee-engine.ts` | Correttezza implementazione Mifflin-St Jeor (M/F), calcolo età solare (`age.ts`) e appropriatezza range `1.2–1.9`. | `[ ] Approvato` · `[ ] Revisione` | | |
| 2 | **Pavimenti Calorici & Range Macro** | `nutrition/tdee-engine.ts` (`PHYSIOLOGICAL_LIMITS`) | Adeguatezza soglie `1200`/`1500` kcal, deficit `10–25%`, surplus `5–10%`, proteine `1.6–2.2 g/kg`, grassi minimi `0.6 g/kg` (`20–35%`), carboidrati pratici `30 g`, fibre `14 g / 1000 kcal`. | `[ ] Approvato` · `[ ] Revisione` | | |
| 3 | **Adaptive TDEE V2 (EWMA)** | `nutrition/adaptive-tdee.ts` | Congruità equivalenza `7700 kcal/kg`, smorzamento `α = 0.2`, criteri minimi (`4` pesate / `7` gg / `≥ 500 kcal`), blend `0.35`, cap `±150`/`±200 kcal/sett`, range `[1100, 5500]` kcal. | `[ ] Approvato` · `[ ] Revisione` | | |
| 4 | **Modulazione Workout / Rest V3** | `nutrition/day-type-targets.ts` | Sicurezza del cycling `+10% / −10%` (limiti `0..25%` / `−20..0%`), disabilitazione per gruppi protetti e rispetto pavimento calorico nei giorni `REST`. | `[ ] Approvato` · `[ ] Revisione` | | |
| 5 | **Bilancio Calorico & Fibre** | `nutrition/calorie-balance.ts` | Chiarezza tra modalità `SIMPLE` e `ACTIVE` (recupero default `50%`), occultamento `netEstimatedBalance` per gruppi protetti, gestione `"n.d."` per dati fibre parziali. | `[ ] Approvato` · `[ ] Revisione` | | |
| 6 | **Idratazione** | `nutrition/hydration.ts` | Adeguatezza formula `35 ml/kg + 500 ml/h workout` con clamp `[1500, 4500]` ml (`[1000, 6000]` manuale) e assenza avvisi iponatriemia/eccesso se necessari. | `[ ] Approvato` · `[ ] Revisione` | | |
| 7 | **18 Micronutrienti & Limite Sodio** | `nutrition/micronutrients.ts` | Correttezza valori RDI M/F (coerenza con LARN/riferimenti europei), limite superiore sodio `2000 mg/die` e soglie `LOW`/`ON_TRACK`/`OPTIMAL`/`LIMIT_EXCEEDED`. | `[ ] Approvato` · `[ ] Revisione` | | |
| 8 | **Catalogo CREA / INRAN (100 voci)** | `nutrition/crea-inran-catalog.ts` | Spot-check di accuratezza dei profili macro/micronutrienti rispetto alle Tabelle CREA 2019 e adeguatezza dell'attribuzione fonte. | `[ ] Approvato` · `[ ] Revisione` | | |
| 9 | **Metriche Allenamento (1RM, Volume, MET)** | `workout/progression.ts`, `muscle-volume.ts`, `expenditure.ts` | Congruità formule Epley/Brzycki/Average (cap 36 reps), esclusione warmup, soglie MEV/MAV/MRV dei 13 gruppi anatomici, equazione ACSM (cap `8.5 MET` e anti-standby). | `[ ] Approvato` · `[ ] Revisione` | | |
| 10 | **Guardrail Gruppi Protetti & Sottopeso** | `nutrition/clinical-guardrails.ts` | Efficacia del blocco `AUTO`, check-in adattivo e deficit AI per `<18 anni`, gravidanza, allattamento e `BMI < 18.5`; valutazione eventuale aggiunta di altre condizioni (es. DCA, patologie metaboliche/renali). | `[ ] Approvato` · `[ ] Revisione` | | |
| 11 | **Prompt AI Coach & Conferma `MANUAL`** | `prompt-builder.service.ts`, `standaloneAiCoach.ts`, `NutritionSettingsModal.tsx`, `profile.tsx` | Sufficienza delle istruzioni anti-PED, escalation esami ematici fuori norma, blocco prescrittivo e UX della conferma esplicita sotto `1200`/`1500` kcal. | `[ ] Approvato` · `[ ] Revisione` | | |
| 12 | **Disclaimer Medico & Anti-Double-Counting** | `MedicalDisclaimerBanner.tsx` (Web/Mobile), `wearables/wearables.ts` | Chiarezza, leggibilità e visibilità del disclaimer medico persistente e dell'avviso che le calorie attive wearable sono solo informative. | `[ ] Approvato` · `[ ] Revisione` | | |

### Attestazione Finale del Revisore Esterno

- **Nome e Cognome**: `___________________________________________`
- **Qualifica Professionale** (es. Medico Chirurgo / Medico dello Sport / Dietista / Biologo Nutrizionista): `___________________________________________`
- **N. Iscrizione Ordine / Albo Professionale**: `___________________________________________`
- **Versione Esaminata**: `HaruKaizen v1.0.0-rc2`
- **Esito Complessivo**: `[ ] Approvato per GA v1.0.0` · `[ ] Approvato con modifiche minori` · `[ ] Revisione richiesta prima della GA`
- **Data**: `____ / ____ / ______`
- **Firma**: `___________________________________________`
