import { isDatabaseInitialized } from '../db/client';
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
  latestWeightKg: number | null;
  weightDelta14dKg: number | null;
  workoutsLast7d: number;
  recentWorkoutCalories: number;
  progressPhotosCount: number;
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
      latestWeightKg: null,
      weightDelta14dKg: null,
      workoutsLast7d: 0,
      recentWorkoutCalories: 0,
      progressPhotosCount: 0,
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
    latestWeightKg !== null
      ? `Peso attuale: ${latestWeightKg} kg${weightDelta14dKg !== null ? ` (variazione ${weightDelta14dKg > 0 ? '+' : ''}${weightDelta14dKg} kg rispetto a ~14 giorni fa)` : ''}`
      : 'Peso attuale: non registrato',
    `Allenamenti ultimi 7 giorni: ${workoutsLast7d} sessioni (${Math.round(recentWorkoutCalories)} kcal stimate)`,
    `Altezza profilo: ${profile.heightCm ? `${profile.heightCm} cm` : 'non impostata'}`,
    `Foto progresso salvate localmente: ${photos.length}`,
  ];

  return {
    todayCalories: nutrition.consumed.calories,
    targetCalories: nutrition.targets.calories,
    proteinG: nutrition.consumed.protein,
    targetProteinG: nutrition.targets.proteinG,
    carbsG: nutrition.consumed.carbs,
    targetCarbsG: nutrition.targets.carbsG,
    fatG: nutrition.consumed.fat,
    targetFatG: nutrition.targets.fatG,
    latestWeightKg,
    weightDelta14dKg,
    workoutsLast7d,
    recentWorkoutCalories: Math.round(recentWorkoutCalories),
    progressPhotosCount: photos.length,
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

  let nextStep = 'Continua con passi piccoli e regolari: registra un pasto o una pesata oggi.';
  if (snapshot.proteinG < snapshot.targetProteinG * 0.5 && snapshot.todayCalories > 0) {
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
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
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
    'Non formulare mai diagnosi mediche né sostituirti a un medico o dietista.',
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
