import {
  calculateAdaptiveTdee,
  MutationType,
  type AdaptiveCheckInProposal,
  type TargetModeSettings,
  type WeightTrendResult,
} from '@harukaizen/shared';
import type { SQLiteExecutor } from '../client';
import { getDatabase } from '../client';
import { generateUuid } from '../../utils/uuid';
import { getLatestMeasurement } from './measurementRepository';
import { getProfile } from './profileRepository';
import { getSettings, updateLocalSettings } from './settingsRepository';

export type AdaptiveCheckInActionDecision = 'ACCEPT' | 'DISMISS' | 'PENDING';
export type AdaptiveCheckInStoredDecision = 'PENDING' | 'ACCEPTED' | 'DISMISSED' | 'BLOCKED';

export interface LocalAdaptiveCheckInRecord {
  id: string;
  clientSideId: string | null;
  serverId: string | null;
  windowStart: string;
  windowEnd: string;
  weighInCount: number;
  nutritionDayCount: number;
  trendWeightStartKg: number;
  trendWeightEndKg: number;
  avgDailyIntakeKcal: number;
  priorTdeeKcal: number | null;
  estimatedTdeeKcal: number;
  confidence: string;
  previousTargetKcal: number;
  proposedTargetKcal: number;
  proposedProteinG: number;
  proposedCarbsG: number;
  proposedFatG: number;
  decision: AdaptiveCheckInStoredDecision | string;
  rationale: string;
  respondedAt: string | null;
  syncStatus: string;
  clientUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface LocalAdaptiveTdeeState {
  weightTrend: WeightTrendResult;
  proposal: AdaptiveCheckInProposal;
  activeAdaptiveTdeeKcal: number | null;
  targetModeSettings: TargetModeSettings;
  history: LocalAdaptiveCheckInRecord[];
}

export interface AdaptiveCheckInEnqueuePayload {
  mutationType: MutationType.CREATE_ADAPTIVE_CHECKIN;
  clientSideId: string;
  payload: Record<string, any>;
}

export interface LocalAdaptiveCheckInActionResult extends LocalAdaptiveTdeeState {
  checkIn: LocalAdaptiveCheckInRecord;
  enqueuePayload: AdaptiveCheckInEnqueuePayload;
}

interface RawAdaptiveCheckInRow {
  id: string;
  client_side_id: string | null;
  server_id: string | null;
  window_start: string;
  window_end: string;
  weigh_in_count: number;
  nutrition_day_count: number;
  trend_weight_start_kg: number;
  trend_weight_end_kg: number;
  avg_daily_intake_kcal: number;
  prior_tdee_kcal: number | null;
  estimated_tdee_kcal: number;
  confidence: string;
  previous_target_kcal: number;
  proposed_target_kcal: number;
  proposed_protein_g: number;
  proposed_carbs_g: number;
  proposed_fat_g: number;
  decision: string;
  rationale: string;
  responded_at: string | null;
  sync_status: string;
  client_updated_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

function mapAdaptiveCheckInRow(row: RawAdaptiveCheckInRow): LocalAdaptiveCheckInRecord {
  return {
    id: row.id,
    clientSideId: row.client_side_id,
    serverId: row.server_id,
    windowStart: row.window_start,
    windowEnd: row.window_end,
    weighInCount: row.weigh_in_count,
    nutritionDayCount: row.nutrition_day_count,
    trendWeightStartKg: row.trend_weight_start_kg,
    trendWeightEndKg: row.trend_weight_end_kg,
    avgDailyIntakeKcal: row.avg_daily_intake_kcal,
    priorTdeeKcal: row.prior_tdee_kcal,
    estimatedTdeeKcal: row.estimated_tdee_kcal,
    confidence: row.confidence,
    previousTargetKcal: row.previous_target_kcal,
    proposedTargetKcal: row.proposed_target_kcal,
    proposedProteinG: row.proposed_protein_g,
    proposedCarbsG: row.proposed_carbs_g,
    proposedFatG: row.proposed_fat_g,
    decision: row.decision,
    rationale: row.rationale,
    respondedAt: row.responded_at,
    syncStatus: row.sync_status,
    clientUpdatedAt: row.client_updated_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

function normalizeStoredDecision(decision: unknown): AdaptiveCheckInStoredDecision {
  const upper = typeof decision === 'string' ? decision.trim().toUpperCase() : '';
  if (upper === 'ACCEPT' || upper === 'ACCEPTED') return 'ACCEPTED';
  if (upper === 'DISMISS' || upper === 'DISMISSED') return 'DISMISSED';
  if (upper === 'BLOCKED') return 'BLOCKED';
  return 'PENDING';
}

function addDaysUtc(dateYmd: string, deltaDays: number): string {
  const d = new Date(`${dateYmd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function toDateKey(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return null;
  return trimmed.slice(0, 10);
}

export function listAdaptiveCheckIns(
  limit = 30,
  db: SQLiteExecutor = getDatabase(),
): LocalAdaptiveCheckInRecord[] {
  const rows = db.getAllSync<RawAdaptiveCheckInRow>(
    `SELECT * FROM local_adaptive_check_ins
     WHERE deleted_at IS NULL
     ORDER BY created_at DESC
     LIMIT ?`,
    [limit],
  );
  return rows.map(mapAdaptiveCheckInRow);
}

export function getLocalAdaptiveTdeeState(
  windowDays = 14,
  db: SQLiteExecutor = getDatabase(),
): LocalAdaptiveTdeeState {
  const safeWindowDays = Math.max(7, Math.trunc(windowDays) || 14);
  const settings = getSettings(db);
  const profile = getProfile(db);
  const latestMeasurement = getLatestMeasurement(undefined, db);
  const history = listAdaptiveCheckIns(30, db);

  const rawWeighIns = db.getAllSync<{ recorded_at: string; weight_kg: number }>(
    `SELECT recorded_at, weight_kg
     FROM local_measurements
     WHERE deleted_at IS NULL
     ORDER BY recorded_at ASC, created_at ASC`,
  );

  const rawDailyIntakes = db.getAllSync<{ date_key: string; total_kcal: number }>(
    `SELECT substr(logged_at, 1, 10) AS date_key,
            COALESCE(SUM(calories_consumed), 0) AS total_kcal
     FROM local_nutrition_logs
     WHERE deleted_at IS NULL
     GROUP BY substr(logged_at, 1, 10)
     ORDER BY date_key ASC`,
  );

  const weighIns = rawWeighIns.map((row) => ({
    date: row.recorded_at,
    weightKg: Number(row.weight_kg),
  }));

  const dailyIntakes = rawDailyIntakes.map((row) => ({
    date: row.date_key,
    calories: Number(row.total_kcal ?? 0),
  }));

  let maxDateKey: string | null = null;
  for (const w of weighIns) {
    const key = toDateKey(w.date);
    if (key && (!maxDateKey || key > maxDateKey)) maxDateKey = key;
  }
  for (const d of dailyIntakes) {
    const key = toDateKey(d.date);
    if (key && (!maxDateKey || key > maxDateKey)) maxDateKey = key;
  }

  const windowEndDate = maxDateKey ?? new Date().toISOString().slice(0, 10);
  const windowStartDate = addDaysUtc(windowEndDate, -safeWindowDays);

  const targetModeSettings = settings.targetModeSettings;
  const activeAdaptiveTdeeKcal = targetModeSettings.activeAdaptiveTdeeKcal ?? null;

  const { weightTrend, proposal } = calculateAdaptiveTdee({
    weighIns,
    dailyIntakes,
    previousAdaptiveTdeeKcal: activeAdaptiveTdeeKcal,
    windowStartDate,
    windowEndDate,
    tdeeInput: {
      heightCm: profile.heightCm ?? 170,
      birthDate: profile.birthDate,
      sex: profile.sex === 'F' ? 'F' : 'M',
      lifestyleMultiplier: profile.lifestyleMultiplier,
      targetMode: settings.targetMode === 'MANUAL' ? 'MANUAL' : 'AUTO',
      goalType:
        settings.goalType === 'CUT' || settings.goalType === 'BULK'
          ? settings.goalType
          : 'MAINTENANCE',
      deficitPct: settings.deficitPct,
      surplusPct: settings.surplusPct,
      proteinPerKg: settings.proteinPerKg,
      fatPct: settings.fatPct,
      isPregnant: settings.isPregnant,
      isLactating: settings.isLactating,
      fallbackWeightKg: latestMeasurement?.weightKg ?? 75,
      manualTargets: {
        targetCalories: settings.targetCalories,
        targetProteinG: settings.targetProteinG,
        targetCarbsG: settings.targetCarbsG,
        targetFatG: settings.targetFatG,
        targetFiberG: settings.targetFiberG,
      },
    },
  });

  return {
    weightTrend,
    proposal,
    activeAdaptiveTdeeKcal,
    targetModeSettings,
    history,
  };
}

export function buildAdaptiveCheckInSyncPayload(
  record: LocalAdaptiveCheckInRecord,
): Record<string, any> {
  return {
    clientSideId: record.clientSideId || record.id,
    windowStart: record.windowStart,
    windowEnd: record.windowEnd,
    weighInCount: record.weighInCount,
    nutritionDayCount: record.nutritionDayCount,
    trendWeightStartKg: record.trendWeightStartKg,
    trendWeightEndKg: record.trendWeightEndKg,
    avgDailyIntakeKcal: record.avgDailyIntakeKcal,
    priorTdeeKcal: record.priorTdeeKcal,
    estimatedTdeeKcal: record.estimatedTdeeKcal,
    confidence: record.confidence,
    previousTargetKcal: record.previousTargetKcal,
    proposedTargetKcal: record.proposedTargetKcal,
    proposedProteinG: record.proposedProteinG,
    proposedCarbsG: record.proposedCarbsG,
    proposedFatG: record.proposedFatG,
    decision: record.decision,
    rationale: record.rationale,
    respondedAt: record.respondedAt,
    clientUpdatedAt: record.clientUpdatedAt || record.updatedAt,
  };
}

export function createAndRespondAdaptiveCheckIn(
  decision: AdaptiveCheckInActionDecision,
  windowDays = 14,
  db: SQLiteExecutor = getDatabase(),
  options?: { syncStatus?: 'LOCAL_ONLY' | 'PENDING' | 'SYNCED' },
): LocalAdaptiveCheckInActionResult {
  const currentState = getLocalAdaptiveTdeeState(windowDays, db);
  const { proposal } = currentState;

  if (
    !proposal.canPropose ||
    proposal.status !== 'READY' ||
    proposal.estimatedTdeeKcal === null ||
    proposal.avgDailyIntakeKcal === null ||
    proposal.trendWeightStartKg === null ||
    proposal.trendWeightEndKg === null ||
    !proposal.windowStart ||
    !proposal.windowEnd
  ) {
    throw new Error(
      proposal.rationale || 'Dati insufficienti o non idonei per creare un check-in adattivo.',
    );
  }

  const now = new Date().toISOString();
  const id = generateUuid();
  const clientSideId = id;
  const storedDecision = normalizeStoredDecision(decision);
  const respondedAt = storedDecision === 'PENDING' ? null : now;
  const syncStatus = options?.syncStatus ?? 'LOCAL_ONLY';

  db.withTransactionSync(() => {
    db.runSync(
      `INSERT INTO local_adaptive_check_ins (
        id, client_side_id, server_id, window_start, window_end,
        weigh_in_count, nutrition_day_count, trend_weight_start_kg, trend_weight_end_kg,
        avg_daily_intake_kcal, prior_tdee_kcal, estimated_tdee_kcal, confidence,
        previous_target_kcal, proposed_target_kcal, proposed_protein_g,
        proposed_carbs_g, proposed_fat_g, decision, rationale, responded_at,
        sync_status, client_updated_at, created_at, updated_at, deleted_at
      ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      [
        id,
        clientSideId,
        proposal.windowStart!,
        proposal.windowEnd!,
        proposal.weighInDaysCount,
        proposal.nutritionDaysCount,
        proposal.trendWeightStartKg!,
        proposal.trendWeightEndKg!,
        proposal.avgDailyIntakeKcal!,
        proposal.priorTdeeKcal,
        proposal.estimatedTdeeKcal!,
        proposal.confidence,
        proposal.previousTargetKcal,
        proposal.proposedTargetKcal,
        proposal.proposedProteinG,
        proposal.proposedCarbsG,
        proposal.proposedFatG,
        storedDecision,
        proposal.rationale,
        respondedAt,
        syncStatus,
        now,
        now,
        now,
      ],
    );

    if (storedDecision === 'ACCEPTED') {
      updateLocalSettings(
        {
          targetModeSettings: {
            activeAdaptiveTdeeKcal: proposal.estimatedTdeeKcal,
          },
        },
        { clientUpdatedAt: now, syncStatus },
        db,
      );
    }
  });

  const savedRow = db.getFirstSync<RawAdaptiveCheckInRow>(
    `SELECT * FROM local_adaptive_check_ins WHERE id = ? LIMIT 1`,
    [id],
  );
  const checkIn = mapAdaptiveCheckInRow(savedRow!);
  const updatedState = getLocalAdaptiveTdeeState(windowDays, db);

  return {
    ...updatedState,
    checkIn,
    enqueuePayload: {
      mutationType: MutationType.CREATE_ADAPTIVE_CHECKIN,
      clientSideId,
      payload: buildAdaptiveCheckInSyncPayload(checkIn),
    },
  };
}

export function listUnsyncedAdaptiveCheckIns(
  db: SQLiteExecutor = getDatabase(),
): LocalAdaptiveCheckInRecord[] {
  const rows = db.getAllSync<RawAdaptiveCheckInRow>(
    `SELECT * FROM local_adaptive_check_ins
     WHERE sync_status IN ('LOCAL_ONLY', 'PENDING')
       AND deleted_at IS NULL
     ORDER BY created_at ASC`,
  );
  return rows.map(mapAdaptiveCheckInRow);
}

export function markAdaptiveCheckInSynced(
  idOrClientSideId: string,
  serverId?: string | null,
  db: SQLiteExecutor = getDatabase(),
): void {
  const now = new Date().toISOString();
  db.runSync(
    `UPDATE local_adaptive_check_ins
     SET sync_status = 'SYNCED',
         server_id = COALESCE(?, server_id),
         updated_at = ?
     WHERE id = ? OR client_side_id = ?`,
    [serverId ?? null, now, idOrClientSideId, idOrClientSideId],
  );
}

export function upsertAdaptiveCheckInFromServer(
  serverCheckIn: Record<string, any>,
  db: SQLiteExecutor = getDatabase(),
): LocalAdaptiveCheckInRecord | null {
  if (!serverCheckIn || typeof serverCheckIn !== 'object') return null;

  const serverId =
    typeof serverCheckIn.id === 'string' && serverCheckIn.id.trim()
      ? serverCheckIn.id.trim()
      : null;
  const cid =
    typeof serverCheckIn.clientSideId === 'string' && serverCheckIn.clientSideId.trim()
      ? serverCheckIn.clientSideId.trim()
      : null;
  if (!serverId && !cid) return null;

  const lookupId = cid ?? serverId!;
  const existing = db.getFirstSync<RawAdaptiveCheckInRow>(
    `SELECT * FROM local_adaptive_check_ins
     WHERE (server_id IS NOT NULL AND server_id = ?)
        OR (client_side_id IS NOT NULL AND client_side_id = ?)
        OR id = ?
     LIMIT 1`,
    [serverId, cid, lookupId],
  );

  const deletedAt =
    typeof serverCheckIn.deletedAt === 'string' && serverCheckIn.deletedAt.trim()
      ? serverCheckIn.deletedAt.trim()
      : null;

  const incomingTs =
    (typeof serverCheckIn.clientUpdatedAt === 'string' && serverCheckIn.clientUpdatedAt.trim()) ||
    (typeof serverCheckIn.updatedAt === 'string' && serverCheckIn.updatedAt.trim()) ||
    null;

  if (
    existing &&
    (existing.sync_status === 'PENDING' ||
      (existing.sync_status === 'LOCAL_ONLY' && Boolean(existing.client_updated_at)))
  ) {
    if (!incomingTs) {
      return existing.deleted_at ? null : mapAdaptiveCheckInRow(existing);
    }
    const localMs = existing.client_updated_at
      ? new Date(existing.client_updated_at).getTime()
      : NaN;
    const incomingMs = new Date(incomingTs).getTime();
    if (Number.isFinite(localMs) && Number.isFinite(incomingMs) && localMs > incomingMs) {
      return existing.deleted_at ? null : mapAdaptiveCheckInRow(existing);
    }
  }

  if (deletedAt) {
    if (existing) {
      db.runSync(
        `UPDATE local_adaptive_check_ins
         SET deleted_at = ?, sync_status = 'SYNCED', server_id = COALESCE(?, server_id), updated_at = ?
         WHERE id = ?`,
        [deletedAt, serverId, deletedAt, existing.id],
      );
    }
    return null;
  }

  const now = new Date().toISOString();
  const targetId = existing?.id || cid || serverId!;
  const toNum = (val: unknown, fallback = 0): number => {
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
  };
  const toOptInt = (val: unknown): number | null => {
    if (val === undefined || val === null || val === '') return null;
    const n = Number(val);
    return Number.isFinite(n) ? Math.round(n) : null;
  };

  const windowStart =
    toDateKey(typeof serverCheckIn.windowStart === 'string' ? serverCheckIn.windowStart : null) ??
    now.slice(0, 10);
  const windowEnd =
    toDateKey(typeof serverCheckIn.windowEnd === 'string' ? serverCheckIn.windowEnd : null) ??
    now.slice(0, 10);

  db.runSync(
    `INSERT INTO local_adaptive_check_ins (
      id, client_side_id, server_id, window_start, window_end,
      weigh_in_count, nutrition_day_count, trend_weight_start_kg, trend_weight_end_kg,
      avg_daily_intake_kcal, prior_tdee_kcal, estimated_tdee_kcal, confidence,
      previous_target_kcal, proposed_target_kcal, proposed_protein_g,
      proposed_carbs_g, proposed_fat_g, decision, rationale, responded_at,
      sync_status, client_updated_at, created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYNCED', ?, ?, ?, NULL)
    ON CONFLICT(id) DO UPDATE SET
      client_side_id = COALESCE(excluded.client_side_id, local_adaptive_check_ins.client_side_id),
      server_id = COALESCE(excluded.server_id, local_adaptive_check_ins.server_id),
      window_start = excluded.window_start,
      window_end = excluded.window_end,
      weigh_in_count = excluded.weigh_in_count,
      nutrition_day_count = excluded.nutrition_day_count,
      trend_weight_start_kg = excluded.trend_weight_start_kg,
      trend_weight_end_kg = excluded.trend_weight_end_kg,
      avg_daily_intake_kcal = excluded.avg_daily_intake_kcal,
      prior_tdee_kcal = excluded.prior_tdee_kcal,
      estimated_tdee_kcal = excluded.estimated_tdee_kcal,
      confidence = excluded.confidence,
      previous_target_kcal = excluded.previous_target_kcal,
      proposed_target_kcal = excluded.proposed_target_kcal,
      proposed_protein_g = excluded.proposed_protein_g,
      proposed_carbs_g = excluded.proposed_carbs_g,
      proposed_fat_g = excluded.proposed_fat_g,
      decision = excluded.decision,
      rationale = excluded.rationale,
      responded_at = excluded.responded_at,
      sync_status = 'SYNCED',
      client_updated_at = COALESCE(excluded.client_updated_at, local_adaptive_check_ins.client_updated_at),
      updated_at = excluded.updated_at,
      deleted_at = NULL`,
    [
      targetId,
      cid ?? existing?.client_side_id ?? null,
      serverId ?? existing?.server_id ?? null,
      windowStart,
      windowEnd,
      Math.max(0, Math.trunc(toNum(serverCheckIn.weighInCount, 0))),
      Math.max(0, Math.trunc(toNum(serverCheckIn.nutritionDayCount, 0))),
      toNum(serverCheckIn.trendWeightStartKg, 0),
      toNum(serverCheckIn.trendWeightEndKg, 0),
      toNum(serverCheckIn.avgDailyIntakeKcal, 0),
      toOptInt(serverCheckIn.priorTdeeKcal),
      Math.round(toNum(serverCheckIn.estimatedTdeeKcal, 2000)),
      typeof serverCheckIn.confidence === 'string' && serverCheckIn.confidence.trim()
        ? serverCheckIn.confidence.trim().toUpperCase()
        : 'LOW',
      Math.round(toNum(serverCheckIn.previousTargetKcal, 2000)),
      Math.round(toNum(serverCheckIn.proposedTargetKcal, 2000)),
      toNum(serverCheckIn.proposedProteinG, 150),
      toNum(serverCheckIn.proposedCarbsG, 200),
      toNum(serverCheckIn.proposedFatG, 65),
      normalizeStoredDecision(serverCheckIn.decision),
      typeof serverCheckIn.rationale === 'string' ? serverCheckIn.rationale : '',
      typeof serverCheckIn.respondedAt === 'string' && serverCheckIn.respondedAt.trim()
        ? serverCheckIn.respondedAt.trim()
        : null,
      incomingTs ?? existing?.client_updated_at ?? null,
      typeof serverCheckIn.createdAt === 'string'
        ? serverCheckIn.createdAt
        : (existing?.created_at ?? now),
      incomingTs ?? now,
    ],
  );

  const saved = db.getFirstSync<RawAdaptiveCheckInRow>(
    `SELECT * FROM local_adaptive_check_ins WHERE id = ? LIMIT 1`,
    [targetId],
  );
  return saved ? mapAdaptiveCheckInRow(saved) : null;
}
