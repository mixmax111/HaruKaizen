import {
  MuscleVolumeStatus,
  WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT,
  evaluateClinicalGuardrails,
  type ClinicalGuardrailsResult,
} from '@harukaizen/shared';
import { isDatabaseInitialized } from '../db/client';
import { getLatestAvailableBiometricsCard } from '../db/repositories/biometricsRepository';
import { getDailyHydrationSummary } from '../db/repositories/hydrationRepository';
import { getLocalMuscleVolumeHeatmap } from '../db/repositories/muscleVolumeRepository';
import { getDailyNutritionSummary } from '../db/repositories/nutritionLogRepository';
import { listMeasurements } from '../db/repositories/measurementRepository';
import { getProfile } from '../db/repositories/profileRepository';
import { listProgressMedia } from '../db/repositories/progressMediaRepository';
import { getSettings } from '../db/repositories/settingsRepository';
import { getSyncState, setSyncState } from '../db/repositories/syncStateRepository';
import { countWorkoutsInLastDays, listWorkoutLogs } from '../db/repositories/workoutRepository';
import { getLocalLlmApiKey } from './secureTokenStorage';

export type StandaloneLlmProvider = 'gemini' | 'openai' | 'anthropic' | 'custom';

export interface StandaloneWellnessSnapshot {
  todayCalories: number;
  targetCalories: number;
  proteinG: number;
  targetProteinG: number;
  carbsG: number;
  targetCarbsG: number;
  fatG: number;
  targetFatG: number;
  hydrationMl: number;
  hydrationTargetMl: number;
  latestWeightKg: number | null;
  weightDelta14dKg: number | null;
  workoutsLast7d: number;
  recentWorkoutCalories: number;
  progressPhotosCount: number;
  biometrics: {
    dateKey: string;
    steps: number | null;
    sleepMinutes: number | null;
    restingHeartRateBpm: number | null;
    hrvMs: number | null;
    hrvType: string | null;
    activeCaloriesKcal: number | null;
    activeCaloriesDisclaimer: string;
  } | null;
  muscleVolume: {
    totalEffectiveSets: number;
    optimalMavGroups: string[];
    overMrvGroups: string[];
    belowMevGroups: string[];
  } | null;
  clinicalGuardrails: ClinicalGuardrailsResult;
  goalType: string;
  experienceMode: string;
  contextText: string;
}

export interface StandaloneReportData {
  generatedAt: string;
  headline: string;
  summary: string;
  highlights: string[];
  nextStep: string;
  isByokAi: boolean;
}

const REPORT_STATE_KEY = 'standalone_ai_last_report_v1';

export function buildLocalWellnessContext(): StandaloneWellnessSnapshot {
  if (!isDatabaseInitialized()) {
    return {
      todayCalories: 0,
      targetCalories: 2000,
      proteinG: 0,
      targetProteinG: 140,
      carbsG: 0,
      targetCarbsG: 200,
      fatG: 0,
      targetFatG: 65,
      hydrationMl: 0,
      hydrationTargetMl: 2500,
      latestWeightKg: null,
      weightDelta14dKg: null,
      workoutsLast7d: 0,
      recentWorkoutCalories: 0,
      progressPhotosCount: 0,
      biometrics: null,
      muscleVolume: null,
      clinicalGuardrails: evaluateClinicalGuardrails({ targetKcal: 2000 }),
      goalType: 'MAINTENANCE',
      experienceMode: 'SIMPLE',
      contextText: 'Dati locali non ancora inizializzati.',
    };
  }

  const todayYmd = new Date().toISOString().slice(0, 10);
  const nutrition = getDailyNutritionSummary(todayYmd);
  const profile = getProfile();
  const settings = getSettings();
  const measurements = listMeasurements(30);
  const workouts = listWorkoutLogs(15);
  const workoutsLast7d = countWorkoutsInLastDays(7);
  const photos = listProgressMedia(50);

  let hydrationMl = 0;
  let hydrationTargetMl = settings.dailyWaterTargetMl ?? 2500;
  try {
    const hydration = getDailyHydrationSummary(todayYmd);
    hydrationMl = hydration.totalMl;
    hydrationTargetMl = hydration.targetMl;
  } catch {
    // Tabella idratazione opzionale su DB molto vecchi
  }

  let biometrics: StandaloneWellnessSnapshot['biometrics'] = null;
  try {
    const card = getLatestAvailableBiometricsCard();
    if (card.sources.length > 0) {
      biometrics = {
        dateKey: card.dateKey,
        steps: card.steps,
        sleepMinutes: card.sleepMinutes,
        restingHeartRateBpm: card.restingHeartRateBpm,
        hrvMs: card.hrv.ms,
        hrvType: card.hrv.type,
        activeCaloriesKcal: card.activeCalories.kcal,
        activeCaloriesDisclaimer: card.activeCalories.disclaimer || WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT,
      };
    }
  } catch {
    // Tabella biometria opzionale su DB non migrati
  }

  let muscleVolume: StandaloneWellnessSnapshot['muscleVolume'] = null;
  try {
    const heatmap = getLocalMuscleVolumeHeatmap({ weeks: 1 });
    const totalEffectiveSets =
      Math.round(heatmap.muscles.reduce((acc, m) => acc + m.effectiveSets, 0) * 10) / 10;
    if (totalEffectiveSets > 0) {
      muscleVolume = {
        totalEffectiveSets,
        optimalMavGroups: heatmap.muscles
          .filter((m) => m.status === MuscleVolumeStatus.OPTIMAL_MAV)
          .map((m) => m.labelIt),
        overMrvGroups: heatmap.muscles
          .filter((m) => m.status === MuscleVolumeStatus.OVER_MRV)
          .map((m) => m.labelIt),
        belowMevGroups: heatmap.muscles
          .filter((m) => m.status === MuscleVolumeStatus.BELOW_MEV && m.effectiveSets > 0)
          .map((m) => m.labelIt),
      };
    }
  } catch {
    // Heatmap opzionale se lo schema è parziale
  }

  const latestWeightKg = measurements[0]?.weightKg ?? null;
  let weightDelta14dKg: number | null = null;
  if (latestWeightKg !== null && measurements.length > 1) {
    const fourteenDaysAgo = Date.now() - 14 * 86400_000;
    const baseline =
      measurements.find((m) => new Date(m.recordedAt).getTime() <= fourteenDaysAgo) ??
      measurements[measurements.length - 1];
    if (baseline && baseline.id !== measurements[0].id) {
      weightDelta14dKg = Math.round((latestWeightKg - baseline.weightKg) * 100) / 100;
    }
  }

  const sevenDaysAgoIso = new Date(Date.now() - 7 * 86400_000).toISOString();
  const recentWorkoutCalories = workouts
    .filter((w) => w.date >= sevenDaysAgoIso)
    .reduce((acc, w) => acc + (w.manualCaloriesBurned ?? w.caloriesBurned ?? 0), 0);

  const contextLines = [
    `Obiettivo nutrizionale: ${settings.goalType} (modalità ${settings.experienceMode})`,
    `Oggi (${todayYmd}): ${nutrition.consumed.calories} / ${nutrition.targets.calories} kcal`,
    `Macro oggi: Proteine ${nutrition.consumed.protein}/${nutrition.targets.proteinG}g, Carboidrati ${nutrition.consumed.carbs}/${nutrition.targets.carbsG}g, Grassi ${nutrition.consumed.fat}/${nutrition.targets.fatG}g`,
    `Idratazione oggi: ${hydrationMl} / ${hydrationTargetMl} ml`,
    latestWeightKg !== null
      ? `Peso attuale: ${latestWeightKg} kg${weightDelta14dKg !== null ? ` (variazione ${weightDelta14dKg > 0 ? '+' : ''}${weightDelta14dKg} kg rispetto a ~14 giorni fa)` : ''}`
      : 'Peso attuale: non registrato',
    `Allenamenti ultimi 7 giorni: ${workoutsLast7d} sessioni (${Math.round(recentWorkoutCalories)} kcal stimate)`,
    `Altezza profilo: ${profile.heightCm ? `${profile.heightCm} cm` : 'non impostata'}`,
    `Foto progresso salvate localmente: ${photos.length}`,
  ];

  if (biometrics) {
    const bioParts: string[] = [];
    if (biometrics.steps !== null) bioParts.push(`passi ${biometrics.steps}`);
    if (biometrics.sleepMinutes !== null) bioParts.push(`sonno ${(biometrics.sleepMinutes / 60).toFixed(1)}h`);
    if (biometrics.restingHeartRateBpm !== null) bioParts.push(`FC riposo ${biometrics.restingHeartRateBpm} bpm`);
    if (biometrics.hrvMs !== null) {
      bioParts.push(`HRV ${biometrics.hrvMs} ms${biometrics.hrvType ? ` (${biometrics.hrvType})` : ''}`);
    }
    if (biometrics.activeCaloriesKcal !== null) {
      bioParts.push(
        `calorie attive ${biometrics.activeCaloriesKcal} kcal (${biometrics.activeCaloriesDisclaimer})`,
      );
    }
    if (bioParts.length > 0) {
      contextLines.push(`Biometria wearable (${biometrics.dateKey}): ${bioParts.join(', ')}`);
    }
  }

  if (muscleVolume) {
    contextLines.push(
      `Volume muscolare ultimi 7 giorni: ${muscleVolume.totalEffectiveSets} serie efficaci` +
        (muscleVolume.optimalMavGroups.length > 0 ? ` | MAV ottimale: ${muscleVolume.optimalMavGroups.join(', ')}` : '') +
        (muscleVolume.overMrvGroups.length > 0 ? ` | Oltre MRV (recupero consigliato): ${muscleVolume.overMrvGroups.join(', ')}` : ''),
    );
  }

  const clinicalGuardrails = evaluateClinicalGuardrails({
    sex: profile.sex,
    heightCm: profile.heightCm,
    weightKg: latestWeightKg,
    targetKcal: nutrition.targets.calories,
    birthDate: profile.birthDate,
    isPregnant: settings.isPregnant,
    isLactating: settings.isLactating,
    targetMode: settings.targetMode,
  });

  if (clinicalGuardrails.requiresClinicalWarning) {
    contextLines.push(
      `Guardie cliniche attive: ${clinicalGuardrails.warningReasons.join(' | ')}`,
    );
  }

  return {
    todayCalories: nutrition.consumed.calories,
    targetCalories: nutrition.targets.calories,
    proteinG: nutrition.consumed.protein,
    targetProteinG: nutrition.targets.proteinG,
    carbsG: nutrition.consumed.carbs,
    targetCarbsG: nutrition.targets.carbsG,
    fatG: nutrition.consumed.fat,
    targetFatG: nutrition.targets.fatG,
    hydrationMl,
    hydrationTargetMl,
    latestWeightKg,
    weightDelta14dKg,
    workoutsLast7d,
    recentWorkoutCalories: Math.round(recentWorkoutCalories),
    progressPhotosCount: photos.length,
    biometrics,
    muscleVolume,
    clinicalGuardrails,
    goalType: settings.goalType,
    experienceMode: settings.experienceMode,
    contextText: contextLines.join('\n'),
  };
}

export function generateDeterministicStandaloneReport(
  snapshot: StandaloneWellnessSnapshot = buildLocalWellnessContext(),
): StandaloneReportData {
  const highlights: string[] = [];

  if (snapshot.todayCalories > 0) {
    const pct = snapshot.targetCalories > 0
      ? Math.round((snapshot.todayCalories / snapshot.targetCalories) * 100)
      : 0;
    highlights.push(
      `Apporto odierno: ${snapshot.todayCalories} kcal (${pct}% del target di ${snapshot.targetCalories} kcal).`,
    );
  } else {
    highlights.push(
      `Nessun pasto registrato oggi: target giornaliero impostato a ${snapshot.targetCalories} kcal.`,
    );
  }

  highlights.push(
    `Idratazione: ${snapshot.hydrationMl} / ${snapshot.hydrationTargetMl} ml oggi.`,
  );

  if (snapshot.latestWeightKg !== null) {
    const deltaLabel =
      snapshot.weightDelta14dKg !== null
        ? ` (${snapshot.weightDelta14dKg > 0 ? '+' : ''}${snapshot.weightDelta14dKg} kg nel periodo recente)`
        : '';
    highlights.push(`Peso più recente: ${snapshot.latestWeightKg} kg${deltaLabel}.`);
  } else {
    highlights.push('Registra il primo peso per sbloccare il trend corporeo e il calcolo preciso delle calorie.');
  }

  highlights.push(
    `Allenamenti ultimi 7 giorni: ${snapshot.workoutsLast7d} sessioni (${snapshot.recentWorkoutCalories} kcal attive stimate).`,
  );

  if (snapshot.biometrics) {
    const parts: string[] = [];
    if (snapshot.biometrics.steps !== null) parts.push(`${snapshot.biometrics.steps} passi`);
    if (snapshot.biometrics.sleepMinutes !== null) parts.push(`${(snapshot.biometrics.sleepMinutes / 60).toFixed(1)}h sonno`);
    if (snapshot.biometrics.activeCaloriesKcal !== null) {
      parts.push(`${snapshot.biometrics.activeCaloriesKcal} kcal attive (${snapshot.biometrics.activeCaloriesDisclaimer})`);
    }
    if (parts.length > 0) {
      highlights.push(`Biometria (${snapshot.biometrics.dateKey}): ${parts.join(' • ')}.`);
    }
  }

  if (snapshot.muscleVolume && snapshot.muscleVolume.totalEffectiveSets > 0) {
    highlights.push(
      `Volume muscolare settimanale: ${snapshot.muscleVolume.totalEffectiveSets} serie efficaci.` +
        (snapshot.muscleVolume.overMrvGroups.length > 0
          ? ` Attenzione recupero: ${snapshot.muscleVolume.overMrvGroups.join(', ')}.`
          : ''),
    );
  }

  let nextStep = 'Continua con passi piccoli e regolari: registra un pasto o una pesata oggi.';
  if (snapshot.muscleVolume && snapshot.muscleVolume.overMrvGroups.length > 0) {
    nextStep = `Valuta una giornata di recupero attivo o deload per: ${snapshot.muscleVolume.overMrvGroups.join(', ')}.`;
  } else if (snapshot.hydrationMl < snapshot.hydrationTargetMl * 0.5) {
    nextStep = `Bevi un bicchiere d'acqua ora: sei a ${snapshot.hydrationMl} / ${snapshot.hydrationTargetMl} ml oggi.`;
  } else if (snapshot.proteinG < snapshot.targetProteinG * 0.5 && snapshot.todayCalories > 0) {
    nextStep = `Concentrati su una fonte proteica nei prossimi pasti (sei a ${snapshot.proteinG}g su ${snapshot.targetProteinG}g target).`;
  } else if (snapshot.workoutsLast7d === 0) {
    nextStep = 'Pianifica una sessione leggera nella scheda Allenamento per riattivare la settimana.';
  }

  return {
    generatedAt: new Date().toISOString(),
    headline: 'Analisi locale Kaizen (Solo telefono)',
    summary:
      'Report elaborato interamente sul tuo dispositivo dai dati SQLite locali, senza inviare dati a nessun server.',
    highlights,
    nextStep,
    isByokAi: false,
  };
}

export function loadSavedStandaloneReport(): StandaloneReportData | null {
  if (!isDatabaseInitialized()) return null;
  try {
    const raw = getSyncState(REPORT_STATE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as StandaloneReportData;
  } catch {
    return null;
  }
}

export function saveStandaloneReport(report: StandaloneReportData): void {
  if (!isDatabaseInitialized()) return;
  try {
    setSyncState(REPORT_STATE_KEY, JSON.stringify(report));
  } catch {
    // Ignore local persistence error
  }
}

export interface StandaloneAiRequest {
  userMessage: string;
  history?: { role: 'user' | 'assistant'; content: string }[];
  provider?: StandaloneLlmProvider | string;
  model?: string;
  customBaseUrl?: string | null;
  apiKey?: string | null;
  coachTone?: string;
}

export async function sendStandaloneByokChat(
  req: StandaloneAiRequest,
): Promise<string> {
  const settings = isDatabaseInitialized() ? getSettings() : null;
  const provider = (
    req.provider ||
    settings?.preferredLlmProvider ||
    'gemini'
  ).toLowerCase() as StandaloneLlmProvider;
  const apiKey = (req.apiKey ?? (await getLocalLlmApiKey()) ?? '').trim();

  if (!apiKey) {
    throw new Error(
      'Inserisci una chiave API personale (BYOK) per interrogare il coach AI direttamente dal telefono.',
    );
  }

  const snapshot = buildLocalWellnessContext();
  const coachTone = req.coachTone || settings?.coachTone || 'KAIZEN';
  const systemPrompt = [
    'Sei HaruKaizen Coach, un assistente italiano gentile, pragmatico ed empatico (filosofia Kaizen: miglioramento graduale e sostenibile).',
    `Tono richiesto: ${coachTone}.`,
    'Regole cliniche assolute: non formulare mai diagnosi mediche né sostituirti a un medico o dietista; non consigliare mai sostanze dopanti (AAS, SARM, farmaci non autorizzati); rispetta le soglie caloriche minime di sicurezza (1500 kcal uomini / 1200 kcal donne).',
    ...(snapshot.clinicalGuardrails.blockPrescriptiveDeficit
      ? [
          'DIVIETO ASSOLUTO DI DEFICIT E PIANI PRESCRITTIVI (GRUPPO CLINICO PROTETTO): È TASSATIVAMENTE VIETATO suggerire deficit calorici, tagli drastici, protocolli di dimagrimento o piani alimentari prescrittivi. Limita i consigli a benessere generale, sonno, idratazione e movimento leggero, invitando a consultare un medico, pediatra o nutrizionista abilitato.',
        ]
      : []),
    'Regola Anti-Double-Counting: eventuali calorie attive wearable sono strettamente informative e NON vanno sommate al bilancio calorico o al TDEE.',
    'Contesto attuale letto localmente dal dispositivo:',
    snapshot.contextText,
  ].join('\n');

  const history = (req.history ?? []).slice(-8);

  if (provider === 'gemini') {
    const model = (req.model || settings?.preferredLlmModel || 'gemini-2.5-flash').trim();
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const contents = [
      ...history.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
      { role: 'user', parts: [{ text: req.userMessage }] },
    ];
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: { temperature: 0.6, maxOutputTokens: 900 },
      }),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Errore Gemini (${res.status}): ${txt.slice(0, 140)}`);
    }
    const json = await res.json();
    const text = json?.candidates?.[0]?.content?.parts
      ?.map((p: any) => p?.text || '')
      .join('')
      .trim();
    if (!text) throw new Error('Risposta vuota da Gemini.');
    return text;
  }

  if (provider === 'anthropic') {
    const model = (req.model || settings?.preferredLlmModel || 'claude-3-5-sonnet-latest').trim();
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 900,
        system: systemPrompt,
        messages: [
          ...history.map((m) => ({
            role: m.role,
            content: m.content,
          })),
          { role: 'user', content: req.userMessage },
        ],
      }),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Errore Anthropic (${res.status}): ${txt.slice(0, 140)}`);
    }
    const json = await res.json();
    const text = Array.isArray(json?.content)
      ? json.content.map((c: any) => c?.text || '').join('').trim()
      : '';
    if (!text) throw new Error('Risposta vuota da Anthropic.');
    return text;
  }

  // OpenAI or Custom OpenAI-compatible endpoint
  const rawBase = (
    req.customBaseUrl ||
    settings?.customLlmBaseUrl ||
    'https://api.openai.com/v1'
  )
    .trim()
    .replace(/\/+$/, '');
  const endpoint = rawBase.endsWith('/chat/completions')
    ? rawBase
    : `${rawBase}/chat/completions`;
  const model = (req.model || settings?.preferredLlmModel || 'gpt-4o-mini').trim();

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.6,
      max_tokens: 900,
      messages: [
        { role: 'system', content: systemPrompt },
        ...history.map((m) => ({ role: m.role, content: m.content })),
        { role: 'user', content: req.userMessage },
      ],
    }),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Errore AI (${res.status}): ${txt.slice(0, 140)}`);
  }
  const json = await res.json();
  const text = json?.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('Risposta AI vuota.');
  return text;
}
