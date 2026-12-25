import { createHash } from 'node:crypto';
import {
  BiometricSource,
  HrvMetricType,
  attributeSleepToWakeDateKey,
  normalizeEnergyToKcal,
  normalizeWeightToKg,
} from '@harukaizen/shared';

export type WearableImportFormat = 'csv' | 'json' | 'tcx';

export interface ParsedWearableDailyRecord {
  dateKey: string;
  source: BiometricSource;
  externalId: string;
  sourceApp?: string | null;
  steps?: number | null;
  sleepMinutes?: number | null;
  restingHeartRateBpm?: number | null;
  hrvMs?: number | null;
  hrvType?: HrvMetricType | null;
  weightKg?: number | null;
  measuredAt?: string | null;
  activeCaloriesKcal?: number | null;
}

export interface ParsedWearablePayloadResult {
  format: WearableImportFormat;
  records: ParsedWearableDailyRecord[];
  errors: string[];
}

export function computeFallbackExternalId(
  source: string,
  parts: readonly (string | number | null | undefined)[],
): string {
  const hash = createHash('sha256')
    .update(`${source}|${parts.map((p) => (p === null || p === undefined ? '' : String(p))).join('|')}`)
    .digest('hex')
    .slice(0, 32);
  return `sha256:${hash}`;
}

export function detectWearableFormat(
  filename: string | undefined,
  content: string,
  override?: string,
): WearableImportFormat {
  const ov = override?.trim().toLowerCase();
  if (ov === 'csv' || ov === 'json' || ov === 'tcx') return ov;

  const lowerName = (filename ?? '').trim().toLowerCase();
  if (lowerName.endsWith('.tcx') || lowerName.endsWith('.xml')) return 'tcx';
  if (lowerName.endsWith('.csv')) return 'csv';
  if (lowerName.endsWith('.json')) return 'json';

  const trimmed = content.trimStart();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return 'json';
  if (trimmed.startsWith('<')) return 'tcx';
  return 'csv';
}

function toFiniteNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const cleaned = String(raw).trim().replace(',', '.').replace(/[^\d.-]/g, '');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function toDateKey(raw: unknown, timeZone = 'Europe/Rome'): string | null {
  if (raw === null || raw === undefined) return null;
  const str = String(raw).trim();
  if (!str) return null;
  // Pure YYYY-MM-DD calendar date stays as-is; full ISO timestamps convert via wake-day timezone
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const parsed = Date.parse(str);
  if (!Number.isNaN(parsed)) {
    return attributeSleepToWakeDateKey(new Date(parsed), timeZone);
  }
  const ymd = str.match(/^(\d{4}-\d{2}-\d{2})/);
  return ymd ? ymd[1] : null;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function parseGarminCsv(content: string): ParsedWearablePayloadResult {
  const lines = content
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length < 2) {
    return { format: 'csv', records: [], errors: ['CSV vuoto o privo di righe dati.'] };
  }

  const headerLine = lines[0];
  const delimiter = headerLine.includes(';') && !headerLine.includes(',') ? ';' : ',';
  const headers = splitCsvLine(headerLine, delimiter).map((h) => h.toLowerCase());

  const findCol = (patterns: readonly string[]) =>
    headers.findIndex((h) => patterns.some((p) => h.includes(p)));

  const dateIdx = findCol(['date', 'data', 'calendar']);
  const stepsIdx = findCol(['step', 'passi']);
  const sleepIdx = findCol(['sleep', 'sonno']);
  const rhrIdx = findCol(['resting', 'rhr', 'riposo']);
  const hrvIdx = findCol(['hrv', 'rmssd', 'sdnn']);
  const weightIdx = findCol(['weight', 'peso']);
  const activeCalIdx = findCol(['active cal', 'calories', 'calorie attive', 'calorie']);
  const extIdx = findCol(['external_id', 'externalid', 'activity id', 'id']);

  const records: ParsedWearableDailyRecord[] = [];
  const errors: string[] = [];

  for (let i = 1; i < lines.length; i += 1) {
    const cols = splitCsvLine(lines[i], delimiter);
    const rawDate = dateIdx >= 0 ? cols[dateIdx] : cols[0];
    const dateKey = toDateKey(rawDate);
    if (!dateKey) {
      errors.push(`Riga ${i + 1}: data non valida ("${rawDate ?? ''}").`);
      continue;
    }

    const steps = stepsIdx >= 0 ? toFiniteNumber(cols[stepsIdx]) : null;
    const rawSleep = sleepIdx >= 0 ? toFiniteNumber(cols[sleepIdx]) : null;
    const sleepMinutes =
      rawSleep !== null ? (headers[sleepIdx]?.includes('hour') ? Math.round(rawSleep * 60) : Math.round(rawSleep)) : null;
    const restingHeartRateBpm = rhrIdx >= 0 ? toFiniteNumber(cols[rhrIdx]) : null;
    const hrvMs = hrvIdx >= 0 ? toFiniteNumber(cols[hrvIdx]) : null;
    const hrvType =
      hrvMs !== null ? (headers[hrvIdx]?.includes('sdnn') ? HrvMetricType.SDNN : HrvMetricType.RMSSD) : null;
    const rawWeight = weightIdx >= 0 ? toFiniteNumber(cols[weightIdx]) : null;
    const weightKg =
      rawWeight !== null && rawWeight > 0
        ? normalizeWeightToKg(rawWeight, headers[weightIdx]?.includes('lb') ? 'lb' : 'kg')
        : null;
    const rawCal = activeCalIdx >= 0 ? toFiniteNumber(cols[activeCalIdx]) : null;
    const activeCaloriesKcal =
      rawCal !== null && rawCal >= 0
        ? normalizeEnergyToKcal(rawCal, headers[activeCalIdx]?.includes('kj') ? 'kJ' : 'kcal')
        : null;

    if (
      steps === null &&
      sleepMinutes === null &&
      restingHeartRateBpm === null &&
      hrvMs === null &&
      weightKg === null &&
      activeCaloriesKcal === null
    ) {
      errors.push(`Riga ${i + 1}: nessuna metrica valida trovata.`);
      continue;
    }

    const rawExternal = extIdx >= 0 && cols[extIdx] ? cols[extIdx] : null;
    const externalId =
      rawExternal ??
      computeFallbackExternalId(BiometricSource.GARMIN_CSV, [
        dateKey,
        steps,
        sleepMinutes,
        restingHeartRateBpm,
        hrvMs,
        weightKg,
        activeCaloriesKcal,
      ]);

    records.push({
      dateKey,
      source: BiometricSource.GARMIN_CSV,
      externalId,
      sourceApp: 'garmin.csv',
      steps: steps !== null ? Math.round(steps) : null,
      sleepMinutes,
      restingHeartRateBpm: restingHeartRateBpm !== null ? Math.round(restingHeartRateBpm) : null,
      hrvMs,
      hrvType,
      weightKg,
      measuredAt: weightKg !== null ? `${dateKey}T07:00:00.000Z` : null,
      activeCaloriesKcal,
    });
  }

  return { format: 'csv', records, errors };
}

export function parseWearableJson(
  content: string,
  defaultSource: BiometricSource = BiometricSource.GARMIN_JSON,
): ParsedWearablePayloadResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch (err) {
    return {
      format: 'json',
      records: [],
      errors: [`JSON non valido: ${err instanceof Error ? err.message : 'errore sintassi'}`],
    };
  }

  const rawItems: unknown[] = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object'
      ? Array.isArray((parsed as Record<string, unknown>).records)
        ? ((parsed as Record<string, unknown>).records as unknown[])
        : Array.isArray((parsed as Record<string, unknown>).dailies)
          ? ((parsed as Record<string, unknown>).dailies as unknown[])
          : Array.isArray((parsed as Record<string, unknown>).data)
            ? ((parsed as Record<string, unknown>).data as unknown[])
            : [parsed]
      : [];

  const records: ParsedWearableDailyRecord[] = [];
  const errors: string[] = [];

  for (let i = 0; i < rawItems.length; i += 1) {
    const item = rawItems[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      errors.push(`Elemento ${i + 1}: oggetto non valido.`);
      continue;
    }
    const rec = item as Record<string, unknown>;
    const rawSleepEnd = rec.sleepEndTime ?? rec.sleep_end_time ?? rec.endTime;
    const dateKey =
      (rawSleepEnd ? toDateKey(rawSleepEnd) : null) ??
      toDateKey(rec.dateKey ?? rec.date_key ?? rec.calendarDate ?? rec.date ?? rec.measuredAt ?? rec.timestamp);

    if (!dateKey) {
      errors.push(`Elemento ${i + 1}: data mancante o non valida.`);
      continue;
    }

    const rawSource = typeof rec.source === 'string' ? rec.source.trim().toUpperCase() : '';
    const source: BiometricSource =
      rawSource === BiometricSource.OPEN_WEARABLES
        ? BiometricSource.OPEN_WEARABLES
        : defaultSource;

    const steps = toFiniteNumber(rec.steps ?? rec.totalSteps);
    const rawSleepSec = toFiniteNumber(rec.sleepDurationSeconds ?? rec.sleep_duration_seconds);
    const sleepMinutesRaw = toFiniteNumber(rec.sleepMinutes ?? rec.sleep_minutes);
    const sleepMinutes =
      sleepMinutesRaw !== null
        ? Math.round(sleepMinutesRaw)
        : rawSleepSec !== null
          ? Math.round(rawSleepSec / 60)
          : null;

    const restingHeartRateBpm = toFiniteNumber(
      rec.restingHeartRateBpm ?? rec.resting_heart_rate_bpm ?? rec.restingHeartRateInBeatsPerMinute,
    );
    const hrvMs = toFiniteNumber(rec.hrvMs ?? rec.hrv_ms ?? rec.rmssd ?? rec.sdnn);
    const rawHrvType = typeof rec.hrvType === 'string' ? rec.hrvType.toUpperCase() : typeof rec.hrv_type === 'string' ? rec.hrv_type.toUpperCase() : '';
    const hrvType =
      hrvMs !== null
        ? rawHrvType === HrvMetricType.SDNN || (rec.sdnn !== undefined && rec.rmssd === undefined)
          ? HrvMetricType.SDNN
          : HrvMetricType.RMSSD
        : null;

    const rawWeight = toFiniteNumber(rec.weightKg ?? rec.weight_kg ?? rec.weight);
    const weightUnit = typeof rec.weightUnit === 'string' ? rec.weightUnit : typeof rec.weight_unit === 'string' ? rec.weight_unit : 'kg';
    const weightKg = rawWeight !== null && rawWeight > 0 ? normalizeWeightToKg(rawWeight, weightUnit) : null;

    const rawCal = toFiniteNumber(
      rec.activeCaloriesKcal ?? rec.active_calories_kcal ?? rec.activeKilocalories ?? rec.activeCalories,
    );
    const calUnit = typeof rec.energyUnit === 'string' ? rec.energyUnit : 'kcal';
    const activeCaloriesKcal = rawCal !== null && rawCal >= 0 ? normalizeEnergyToKcal(rawCal, calUnit) : null;

    const measuredAt =
      typeof rec.measuredAt === 'string'
        ? rec.measuredAt
        : typeof rec.measured_at === 'string'
          ? rec.measured_at
          : typeof rec.timestamp === 'string'
            ? rec.timestamp
            : weightKg !== null
              ? `${dateKey}T07:00:00.000Z`
              : null;

    if (
      steps === null &&
      sleepMinutes === null &&
      restingHeartRateBpm === null &&
      hrvMs === null &&
      weightKg === null &&
      activeCaloriesKcal === null
    ) {
      errors.push(`Elemento ${i + 1}: nessuna metrica supportata presente.`);
      continue;
    }

    const explicitExt =
      typeof rec.externalId === 'string' && rec.externalId.trim()
        ? rec.externalId.trim()
        : typeof rec.external_id === 'string' && rec.external_id.trim()
          ? rec.external_id.trim()
          : typeof rec.summaryId === 'string' && rec.summaryId.trim()
            ? rec.summaryId.trim()
            : null;

    const externalId =
      explicitExt ??
      computeFallbackExternalId(source, [
        dateKey,
        steps,
        sleepMinutes,
        restingHeartRateBpm,
        hrvMs,
        weightKg,
        activeCaloriesKcal,
        measuredAt,
      ]);

    records.push({
      dateKey,
      source,
      externalId,
      sourceApp: typeof rec.sourceApp === 'string' ? rec.sourceApp : typeof rec.source_app === 'string' ? rec.source_app : null,
      steps: steps !== null ? Math.round(steps) : null,
      sleepMinutes,
      restingHeartRateBpm: restingHeartRateBpm !== null ? Math.round(restingHeartRateBpm) : null,
      hrvMs,
      hrvType,
      weightKg,
      measuredAt,
      activeCaloriesKcal,
    });
  }

  return { format: 'json', records, errors };
}

/**
 * Pure-TS XXE-safe TCX XML parser. Rejects any `<!DOCTYPE` or `<!ENTITY` declaration.
 */
export function parseTcxXml(content: string): ParsedWearablePayloadResult {
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(content)) {
    throw new Error('TCX XML rifiutato per sicurezza: dichiarazioni DOCTYPE/ENTITY non consentite (XXE).');
  }

  const activityRegex = /<Activity\b[^>]*>([\s\S]*?)<\/Activity>/gi;
  const records: ParsedWearableDailyRecord[] = [];
  const errors: string[] = [];

  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = activityRegex.exec(content)) !== null) {
    index += 1;
    const body = match[1];
    const idTag = body.match(/<Id>\s*([^<]+?)\s*<\/Id>/i)?.[1]?.trim() ?? null;
    const lapStart = body.match(/<Lap\b[^>]*StartTime="([^"]+)"/i)?.[1]?.trim() ?? null;
    const dateKey = toDateKey(idTag ?? lapStart);
    if (!dateKey) {
      errors.push(`Attività TCX ${index}: timestamp <Id>/StartTime non valido.`);
      continue;
    }

    let totalCalories = 0;
    let hasCalories = false;
    for (const calMatch of body.matchAll(/<Calories>\s*([\d.,]+)\s*<\/Calories>/gi)) {
      const n = toFiniteNumber(calMatch[1]);
      if (n !== null && n >= 0) {
        totalCalories += n;
        hasCalories = true;
      }
    }

    const avgHrMatch = body.match(
      /<AverageHeartRateBpm[^>]*>[\s\S]*?<Value>\s*([\d.,]+)\s*<\/Value>[\s\S]*?<\/AverageHeartRateBpm>/i,
    );
    const avgHr = avgHrMatch ? toFiniteNumber(avgHrMatch[1]) : null;

    const externalId =
      idTag !== null
        ? `tcx:${idTag}`
        : computeFallbackExternalId(BiometricSource.GARMIN_TCX, [dateKey, totalCalories, avgHr, index]);

    records.push({
      dateKey,
      source: BiometricSource.GARMIN_TCX,
      externalId,
      sourceApp: 'garmin.tcx',
      activeCaloriesKcal: hasCalories ? Math.round(totalCalories * 10) / 10 : null,
      restingHeartRateBpm: null,
      steps: null,
      sleepMinutes: null,
      hrvMs: null,
      hrvType: null,
      weightKg: null,
      measuredAt: idTag ?? lapStart ?? null,
    });
  }

  if (index === 0) {
    errors.push('Nessun blocco <Activity> valido trovato nel file TCX.');
  }

  return { format: 'tcx', records, errors };
}

export function parseWearableContent(
  content: string,
  filename?: string,
  formatOverride?: string,
  jsonDefaultSource: BiometricSource = BiometricSource.GARMIN_JSON,
): ParsedWearablePayloadResult {
  const format = detectWearableFormat(filename, content, formatOverride);
  if (format === 'tcx') return parseTcxXml(content);
  if (format === 'json') return parseWearableJson(content, jsonDefaultSource);
  return parseGarminCsv(content);
}
