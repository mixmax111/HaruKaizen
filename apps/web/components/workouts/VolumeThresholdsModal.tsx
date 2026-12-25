'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  ANATOMICAL_MUSCLE_GROUPS,
  ANATOMICAL_MUSCLE_LABELS_IT,
  AnatomicalMuscleGroup,
  DEFAULT_MUSCLE_VOLUME_THRESHOLDS,
  LEGACY_MACRO_LABELS_IT,
  MUSCLE_TO_LEGACY_MACRO,
  MuscleVolumeThresholdOverride,
  MuscleVolumeThresholdValues,
  ThresholdResolutionSource,
  resolveMuscleVolumeThresholds,
  validateMuscleVolumeThresholds,
} from '@harukaizen/shared';
import {
  AlertCircle,
  Loader2,
  RotateCcw,
  Save,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { apiClient, getApiErrorMessage, isCanceledError } from '../../lib/api';

export interface VolumeThresholdPlanOption {
  id: string;
  name: string;
  isActive?: boolean;
}

export interface VolumeThresholdsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
  initialMesocycleKey?: string;
  plans?: readonly VolumeThresholdPlanOption[];
  isAdvanced?: boolean;
}

type ThresholdFieldKey = keyof MuscleVolumeThresholdValues;

interface ThresholdOverrideRow {
  id: string;
  mesocycleKey: string;
  muscleGroup: string;
  mev: number | null;
  mavMin: number | null;
  mavMax: number | null;
  mrv: number | null;
}

interface ResolvedThresholdEntryDto {
  muscleGroup: AnatomicalMuscleGroup;
  labelIt: string;
  values: MuscleVolumeThresholdValues;
  source: ThresholdResolutionSource;
}

interface ThresholdsApiResponse {
  mesocycleKey: string;
  thresholds: ResolvedThresholdEntryDto[];
  userOverrides: ThresholdOverrideRow[];
  mesocycleOverrides: ThresholdOverrideRow[];
}

type DraftRow = Record<ThresholdFieldKey, string>;
type DraftMap = Record<AnatomicalMuscleGroup, DraftRow>;

const FIELD_META: ReadonlyArray<{
  key: ThresholdFieldKey;
  label: string;
}> = [
  { key: 'mev', label: 'MEV' },
  { key: 'mavMin', label: 'MAV min' },
  { key: 'mavMax', label: 'MAV max' },
  { key: 'mrv', label: 'MRV' },
];

const SOURCE_LABELS_IT: Record<ThresholdResolutionSource, string> = {
  DEFAULT: 'Default',
  USER: 'Utente',
  MESOCYCLE: 'Mesociclo',
};

function unwrapApiData<T>(payload: unknown): T | null {
  if (typeof payload === 'object' && payload !== null && 'data' in payload) {
    return (payload as { data: T }).data;
  }
  return (payload as T) ?? null;
}

function createEmptyDrafts(): DraftMap {
  const result = {} as DraftMap;
  for (const group of ANATOMICAL_MUSCLE_GROUPS) {
    result[group] = { mev: '', mavMin: '', mavMax: '', mrv: '' };
  }
  return result;
}

function formatInputNum(val: number | null | undefined): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '';
  return String(Math.round(val * 100) / 100);
}

function buildDraftsFromResponse(
  payload: ThresholdsApiResponse | null,
  mesocycleKey: string,
): DraftMap {
  const drafts = createEmptyDrafts();
  if (!payload) return drafts;

  const activeRows =
    mesocycleKey !== '' ? payload.mesocycleOverrides : payload.userOverrides;

  for (const row of activeRows ?? []) {
    if (
      ANATOMICAL_MUSCLE_GROUPS.includes(
        row.muscleGroup as AnatomicalMuscleGroup,
      )
    ) {
      const group = row.muscleGroup as AnatomicalMuscleGroup;
      drafts[group] = {
        mev: formatInputNum(row.mev),
        mavMin: formatInputNum(row.mavMin),
        mavMax: formatInputNum(row.mavMax),
        mrv: formatInputNum(row.mrv),
      };
    }
  }
  return drafts;
}

function parseFieldInput(raw: string): {
  value: number | null;
  parseError: string | null;
} {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { value: null, parseError: null };
  }
  const normalized = trimmed.replace(',', '.');
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) {
    return { value: null, parseError: 'Inserisci un numero valido.' };
  }
  if (parsed < 0 || parsed > 100) {
    return { value: null, parseError: 'I valori devono essere tra 0 e 100.' };
  }
  return { value: parsed, parseError: null };
}

export function VolumeThresholdsModal({
  isOpen,
  onClose,
  onSaved,
  initialMesocycleKey = '',
  plans = [],
  isAdvanced = false,
}: VolumeThresholdsModalProps) {
  const [selectedMesocycleKey, setSelectedMesocycleKey] = useState<string>(
    isAdvanced ? initialMesocycleKey : '',
  );
  const [reloadNonce, setReloadNonce] = useState(0);
  const [fetchedState, setFetchedState] = useState<{
    key: string;
    data: ThresholdsApiResponse | null;
    error: string | null;
  } | null>(null);
  const [draftsByKey, setDraftsByKey] = useState<Record<string, DraftMap>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [resettingGroup, setResettingGroup] =
    useState<AnatomicalMuscleGroup | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const effectiveMesocycleKey = isAdvanced ? selectedMesocycleKey : '';
  const currentKey = isOpen
    ? `${effectiveMesocycleKey}::${reloadNonce}`
    : null;

  useEffect(() => {
    if (!isOpen || !currentKey) return;
    const controller = new AbortController();

    apiClient
      .get('/workout/volume/thresholds', {
        params: { mesocycleKey: effectiveMesocycleKey },
        signal: controller.signal,
      })
      .then((res) => {
        if (controller.signal.aborted) return;
        const payload = unwrapApiData<ThresholdsApiResponse>(res.data);
        setFetchedState({
          key: currentKey,
          data: payload,
          error: null,
        });
        setDraftsByKey((prev) => ({
          ...prev,
          [currentKey]: buildDraftsFromResponse(
            payload,
            effectiveMesocycleKey,
          ),
        }));
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || isCanceledError(err)) return;
        setFetchedState({
          key: currentKey,
          data: null,
          error: getApiErrorMessage(
            err,
            'Impossibile caricare le soglie di volume muscolare.',
          ),
        });
      });

    return () => controller.abort();
  }, [isOpen, currentKey, effectiveMesocycleKey]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSaving && resettingGroup === null) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSaving, resettingGroup, onClose]);

  const isLoading = Boolean(currentKey) && fetchedState?.key !== currentKey;
  const activePayload =
    currentKey && fetchedState?.key === currentKey ? fetchedState.data : null;
  const loadError =
    currentKey && fetchedState?.key === currentKey ? fetchedState.error : null;

  const activeDrafts = useMemo<DraftMap>(() => {
    if (currentKey && draftsByKey[currentKey]) {
      return draftsByKey[currentKey];
    }
    return buildDraftsFromResponse(activePayload, effectiveMesocycleKey);
  }, [currentKey, draftsByKey, activePayload, effectiveMesocycleKey]);

  const userOverrideMap = useMemo(() => {
    const map = new Map<AnatomicalMuscleGroup, MuscleVolumeThresholdOverride>();
    for (const row of activePayload?.userOverrides ?? []) {
      if (
        ANATOMICAL_MUSCLE_GROUPS.includes(
          row.muscleGroup as AnatomicalMuscleGroup,
        )
      ) {
        map.set(row.muscleGroup as AnatomicalMuscleGroup, {
          mev: row.mev,
          mavMin: row.mavMin,
          mavMax: row.mavMax,
          mrv: row.mrv,
        });
      }
    }
    return map;
  }, [activePayload]);

  const serverMesocycleOverrideSet = useMemo(() => {
    const set = new Set<AnatomicalMuscleGroup>();
    for (const row of activePayload?.mesocycleOverrides ?? []) {
      set.add(row.muscleGroup as AnatomicalMuscleGroup);
    }
    return set;
  }, [activePayload]);

  const validationAnalysis = useMemo(() => {
    const perGroupErrors: Partial<Record<AnatomicalMuscleGroup, string[]>> = {};
    const parsedOverrides: Record<
      AnatomicalMuscleGroup,
      MuscleVolumeThresholdOverride
    > = {} as Record<AnatomicalMuscleGroup, MuscleVolumeThresholdOverride>;
    const resolvedByGroup: Record<
      AnatomicalMuscleGroup,
      ReturnType<typeof resolveMuscleVolumeThresholds>
    > = {} as Record<
      AnatomicalMuscleGroup,
      ReturnType<typeof resolveMuscleVolumeThresholds>
    >;
    const parentValuesByGroup: Record<
      AnatomicalMuscleGroup,
      MuscleVolumeThresholdValues
    > = {} as Record<AnatomicalMuscleGroup, MuscleVolumeThresholdValues>;

    const allErrorMessages: string[] = [];

    for (const group of ANATOMICAL_MUSCLE_GROUPS) {
      const draft = activeDrafts[group];
      const userOv = userOverrideMap.get(group) ?? null;

      parentValuesByGroup[group] =
        effectiveMesocycleKey === ''
          ? DEFAULT_MUSCLE_VOLUME_THRESHOLDS[group]
          : resolveMuscleVolumeThresholds(group, userOv, null).values;

      const mevParsed = parseFieldInput(draft.mev);
      const mavMinParsed = parseFieldInput(draft.mavMin);
      const mavMaxParsed = parseFieldInput(draft.mavMax);
      const mrvParsed = parseFieldInput(draft.mrv);

      const fieldParseErrors = [
        mevParsed.parseError ? `MEV: ${mevParsed.parseError}` : null,
        mavMinParsed.parseError ? `MAV min: ${mavMinParsed.parseError}` : null,
        mavMaxParsed.parseError ? `MAV max: ${mavMaxParsed.parseError}` : null,
        mrvParsed.parseError ? `MRV: ${mrvParsed.parseError}` : null,
      ].filter((msg): msg is string => msg !== null);

      const incomingOverride: MuscleVolumeThresholdOverride = {
        mev: mevParsed.value,
        mavMin: mavMinParsed.value,
        mavMax: mavMaxParsed.value,
        mrv: mrvParsed.value,
      };
      parsedOverrides[group] = incomingOverride;

      const resolved =
        effectiveMesocycleKey === ''
          ? resolveMuscleVolumeThresholds(group, incomingOverride, null)
          : resolveMuscleVolumeThresholds(group, userOv, incomingOverride);

      resolvedByGroup[group] = resolved;

      const validation = validateMuscleVolumeThresholds(resolved.values);
      const groupErrors = [...fieldParseErrors, ...validation.errors];

      if (groupErrors.length > 0) {
        perGroupErrors[group] = groupErrors;
        allErrorMessages.push(
          `${ANATOMICAL_MUSCLE_LABELS_IT[group]}: ${groupErrors.join(' ')}`,
        );
      }
    }

    return {
      isValid: allErrorMessages.length === 0,
      allErrorMessages,
      perGroupErrors,
      parsedOverrides,
      resolvedByGroup,
      parentValuesByGroup,
    };
  }, [activeDrafts, userOverrideMap, effectiveMesocycleKey]);

  if (!isOpen) return null;

  const handleFieldChange = (
    group: AnatomicalMuscleGroup,
    field: ThresholdFieldKey,
    value: string,
  ) => {
    if (!currentKey) return;
    setSubmitError(null);
    setDraftsByKey((prev) => {
      const base =
        prev[currentKey] ??
        buildDraftsFromResponse(activePayload, effectiveMesocycleKey);
      return {
        ...prev,
        [currentKey]: {
          ...base,
          [group]: {
            ...base[group],
            [field]: value,
          },
        },
      };
    });
  };

  const handleResetGroup = async (group: AnatomicalMuscleGroup) => {
    if (isSaving || resettingGroup !== null) return;
    setSubmitError(null);
    setResettingGroup(group);
    try {
      await apiClient.delete(`/workout/volume/thresholds/${group}`, {
        params: { mesocycleKey: effectiveMesocycleKey },
      });
      if (currentKey) {
        setDraftsByKey((prev) => {
          const base =
            prev[currentKey] ??
            buildDraftsFromResponse(activePayload, effectiveMesocycleKey);
          return {
            ...prev,
            [currentKey]: {
              ...base,
              [group]: { mev: '', mavMin: '', mavMax: '', mrv: '' },
            },
          };
        });
      }
      setReloadNonce((n) => n + 1);
      await onSaved();
    } catch (err: unknown) {
      setSubmitError(
        getApiErrorMessage(
          err,
          `Impossibile ripristinare le soglie per ${ANATOMICAL_MUSCLE_LABELS_IT[group]}.`,
        ),
      );
    } finally {
      setResettingGroup(null);
    }
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!validationAnalysis.isValid || isSaving || isLoading) return;

    setSubmitError(null);
    setIsSaving(true);

    try {
      const entries = ANATOMICAL_MUSCLE_GROUPS.filter((group) => {
        const ov = validationAnalysis.parsedOverrides[group];
        const hasAnyValue =
          ov.mev !== null ||
          ov.mavMin !== null ||
          ov.mavMax !== null ||
          ov.mrv !== null;
        const hadExistingOverride =
          effectiveMesocycleKey === ''
            ? userOverrideMap.has(group)
            : serverMesocycleOverrideSet.has(group);
        return hasAnyValue || hadExistingOverride;
      }).map((group) => {
        const ov = validationAnalysis.parsedOverrides[group];
        return {
          muscleGroup: group,
          mev: ov.mev ?? null,
          mavMin: ov.mavMin ?? null,
          mavMax: ov.mavMax ?? null,
          mrv: ov.mrv ?? null,
        };
      });

      const payloadToSave =
        entries.length > 0
          ? entries
          : ANATOMICAL_MUSCLE_GROUPS.map((group) => ({
              muscleGroup: group,
              mev: null,
              mavMin: null,
              mavMax: null,
              mrv: null,
            }));

      await apiClient.put('/workout/volume/thresholds', {
        mesocycleKey: effectiveMesocycleKey,
        thresholds: payloadToSave,
      });

      await onSaved();
      onClose();
    } catch (err: unknown) {
      setSubmitError(
        getApiErrorMessage(
          err,
          'Errore durante il salvataggio delle soglie di volume.',
        ),
      );
    } finally {
      setIsSaving(false);
    }
  };

  const hasCombinedValidationError =
    !validationAnalysis.isValid || Boolean(submitError);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-on-surface/40 dark:bg-black/65 backdrop-blur-sm"
      onClick={() => {
        if (!isSaving && resettingGroup === null) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="volume-thresholds-modal-title"
        data-testid="threshold-editor-modal"
        className="relative w-full max-w-4xl max-h-[92vh] bg-surface-container border border-outline-variant text-on-surface rounded-2xl shadow-xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-outline-variant bg-surface-container-low">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-primary/10 text-primary border border-primary/20 shrink-0">
              <SlidersHorizontal className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="volume-thresholds-modal-title"
                className="font-display text-lg font-semibold text-on-surface truncate"
              >
                Soglie Volume Muscolare (MEV / MAV / MRV)
              </h2>
              <p className="text-xs text-on-surface-variant truncate">
                Personalizza le serie settimanali target. Lascia vuoto per ereditare dal livello superiore.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSaving || resettingGroup !== null}
            aria-label="Chiudi editor soglie"
            className="p-2 rounded-xl text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer disabled:opacity-50 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSave} className="flex flex-col flex-1 min-h-0">
          <div className="p-5 sm:p-6 overflow-y-auto space-y-4 flex-1">
            {/* Scope Selector (Advanced Mode) */}
            {isAdvanced && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3.5 rounded-xl bg-surface-container-low border border-outline-variant">
                <div>
                  <p className="text-xs font-semibold text-on-surface">
                    Ambito delle soglie
                  </p>
                  <p className="text-[11px] text-on-surface-variant">
                    Le soglie per mesociclo ereditano i campi vuoti dalle tue soglie globali.
                  </p>
                </div>
                <select
                  aria-label="Ambito mesociclo soglie"
                  value={effectiveMesocycleKey}
                  onChange={(e) => {
                    setSubmitError(null);
                    setSelectedMesocycleKey(e.target.value);
                  }}
                  disabled={isSaving || resettingGroup !== null}
                  className="px-3 py-2 rounded-xl bg-surface-container border border-outline-variant text-xs font-medium text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/40"
                >
                  <option value="">Globale (Tutte le schede)</option>
                  {plans.map((plan) => (
                    <option key={plan.id} value={plan.id}>
                      Mesociclo: {plan.name}
                      {plan.isActive ? ' (Attiva)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Validation / Server Error Banner */}
            {hasCombinedValidationError && (
              <div
                role="alert"
                data-testid="threshold-validation-error"
                className="p-3.5 rounded-xl bg-error-container border border-error/35 text-on-error-container text-xs flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-error shrink-0 mt-0.5" />
                <div className="space-y-1">
                  {submitError && <p className="font-semibold">{submitError}</p>}
                  {!validationAnalysis.isValid && (
                    <div className="space-y-0.5">
                      <p className="font-semibold">
                        Regola richiesta: 0 &le; MEV &le; MAV min &le; MAV max &le; MRV
                      </p>
                      <ul className="list-disc pl-4 space-y-0.5">
                        {validationAnalysis.allErrorMessages.map((msg, idx) => (
                          <li key={idx}>{msg}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            )}

            {isLoading ? (
              <div className="py-12 text-center text-xs text-on-surface-variant animate-pulse">
                Caricamento soglie in corso...
              </div>
            ) : loadError ? (
              <div className="p-4 rounded-xl bg-error-container/70 border border-error/30 text-on-error-container text-xs flex items-center justify-between gap-3">
                <span>{loadError}</span>
                <button
                  type="button"
                  onClick={() => setReloadNonce((n) => n + 1)}
                  className="px-3 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant text-on-surface font-semibold cursor-pointer"
                >
                  Riprova
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {ANATOMICAL_MUSCLE_GROUPS.map((group) => {
                  const draft = activeDrafts[group];
                  const resolved = validationAnalysis.resolvedByGroup[group];
                  const parentValues =
                    validationAnalysis.parentValuesByGroup[group];
                  const groupErrors = validationAnalysis.perGroupErrors[group];
                  const macroLabel =
                    LEGACY_MACRO_LABELS_IT[MUSCLE_TO_LEGACY_MACRO[group]];
                  const isResettingThis = resettingGroup === group;

                  return (
                    <div
                      key={group}
                      className={`p-3.5 rounded-xl border transition-colors ${
                        groupErrors && groupErrors.length > 0
                          ? 'bg-error-container/30 border-error/50'
                          : 'bg-surface-container-low border-outline-variant'
                      }`}
                    >
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="min-w-0 lg:w-56 shrink-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-on-surface">
                              {ANATOMICAL_MUSCLE_LABELS_IT[group]}
                            </span>
                            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-surface-container border border-outline-variant text-on-surface-variant">
                              {macroLabel}
                            </span>
                            <span
                              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                                resolved.source === 'MESOCYCLE'
                                  ? 'bg-secondary-container text-on-secondary-container border-secondary/30'
                                  : resolved.source === 'USER'
                                    ? 'bg-primary/10 text-primary border-primary/25'
                                    : 'bg-surface-container text-on-surface-variant border-outline-variant'
                              }`}
                            >
                              {SOURCE_LABELS_IT[resolved.source]}
                            </span>
                          </div>
                          <p className="text-[11px] text-on-surface-variant mt-0.5 tabular-nums">
                            Effettivo: {resolved.values.mev} /{' '}
                            {resolved.values.mavMin}–{resolved.values.mavMax} /{' '}
                            {resolved.values.mrv} serie
                          </p>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 flex-1">
                          {FIELD_META.map((field) => (
                            <label key={field.key} className="block">
                              <span className="block text-[10px] font-semibold text-on-surface-variant mb-1">
                                {field.label}
                              </span>
                              <input
                                type="number"
                                step="0.5"
                                min="0"
                                max="100"
                                inputMode="decimal"
                                data-testid={`threshold-input-${group}-${field.key}`}
                                value={draft[field.key]}
                                placeholder={String(parentValues[field.key])}
                                onChange={(e) =>
                                  handleFieldChange(
                                    group,
                                    field.key,
                                    e.target.value,
                                  )
                                }
                                disabled={isSaving || isResettingThis}
                                className="w-full px-2.5 py-1.5 rounded-lg bg-surface-container border border-outline-variant text-xs font-medium text-on-surface placeholder:text-outline focus:outline-none focus:ring-2 focus:ring-primary/40 tabular-nums"
                              />
                            </label>
                          ))}
                        </div>

                        <div className="flex items-end lg:items-center justify-end shrink-0">
                          <button
                            type="button"
                            data-testid={`threshold-reset-btn-${group}`}
                            onClick={() => void handleResetGroup(group)}
                            disabled={isSaving || resettingGroup !== null}
                            title="Ripristina al valore ereditato"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-surface-container hover:bg-surface-container-high border border-outline-variant text-[11px] font-medium text-on-surface-variant hover:text-on-surface transition-colors disabled:opacity-50 cursor-pointer"
                          >
                            {isResettingThis ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <RotateCcw className="w-3.5 h-3.5" />
                            )}
                            <span>Ripristina</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between gap-3 px-5 py-4 border-t border-outline-variant bg-surface-container-low">
            <span className="text-[11px] text-on-surface-variant hidden sm:inline">
              0 &le; MEV &le; MAV min &le; MAV max &le; MRV
            </span>
            <div className="flex items-center gap-2.5 ml-auto">
              <button
                type="button"
                onClick={onClose}
                disabled={isSaving || resettingGroup !== null}
                className="px-4 py-2 rounded-xl bg-surface-container hover:bg-surface-container-high border border-outline-variant text-xs font-semibold text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer disabled:opacity-50"
              >
                Annulla
              </button>
              <button
                type="submit"
                data-testid="threshold-save-btn"
                disabled={
                  !validationAnalysis.isValid ||
                  isSaving ||
                  isLoading ||
                  Boolean(loadError) ||
                  resettingGroup !== null
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary hover:bg-primary-container text-on-primary text-xs font-semibold shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {isSaving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                <span>Salva Soglie</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
