import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ANATOMICAL_MUSCLE_GROUPS,
  ANATOMICAL_MUSCLE_LABELS_IT,
  AnatomicalMuscleGroup,
  DEFAULT_MUSCLE_VOLUME_THRESHOLDS,
  LEGACY_MACRO_LABELS_IT,
  MUSCLE_TO_LEGACY_MACRO,
  resolveMuscleVolumeThresholds,
  validateMuscleVolumeThresholds,
  type MuscleVolumeThresholdOverride,
  type MuscleVolumeThresholdValues,
  type ResolvedMuscleVolumeThresholds,
  type ThresholdResolutionSource,
} from '@harukaizen/shared';
import { isDatabaseInitialized } from '../../db/client';
import {
  deleteMuscleVolumeThreshold,
  getResolvedMuscleVolumeThresholds,
  listMuscleVolumeThresholds,
  upsertMuscleVolumeThreshold,
  type LocalMuscleVolumeThresholdRecord,
} from '../../db/repositories/muscleVolumeRepository';
import { useOfflineSyncStore } from '../../services/offlineSyncQueue';
import { useAuthStore } from '../../stores/authStore';
import { useExperienceModeStore } from '../../stores/experienceModeStore';
import { ThemeColors, useThemeColors } from '../../stores/themeStore';
import { hapticFeedback } from '../../utils/haptics';

export interface MuscleThresholdPlanOption {
  id: string;
  name: string;
  isActive?: boolean;
}

export interface MuscleThresholdEditorModalProps {
  visible: boolean;
  muscleGroup: AnatomicalMuscleGroup;
  mesocycleKey?: string;
  plans?: readonly MuscleThresholdPlanOption[];
  onClose: () => void;
  onSaved: () => void;
}

type ThresholdFieldKey = keyof MuscleVolumeThresholdValues;
type DraftRow = Record<ThresholdFieldKey, string>;
type DraftMap = Record<AnatomicalMuscleGroup, DraftRow>;

const FIELD_CONFIG: readonly {
  key: ThresholdFieldKey;
  label: string;
  testID: string;
  hint: string;
}[] = [
  {
    key: 'mev',
    label: 'MEV',
    testID: 'threshold-input-mev',
    hint: 'Minimo efficace',
  },
  {
    key: 'mavMin',
    label: 'MAV min',
    testID: 'threshold-input-mav-min',
    hint: 'Inizio zona ottimale',
  },
  {
    key: 'mavMax',
    label: 'MAV max',
    testID: 'threshold-input-mav-max',
    hint: 'Fine zona ottimale',
  },
  {
    key: 'mrv',
    label: 'MRV',
    testID: 'threshold-input-mrv',
    hint: 'Massimo recuperabile',
  },
];

const SOURCE_LABELS_IT: Record<ThresholdResolutionSource, string> = {
  DEFAULT: 'Default',
  USER: 'Utente',
  MESOCYCLE: 'Mesociclo',
};

function createEmptyDraftRow(): DraftRow {
  return { mev: '', mavMin: '', mavMax: '', mrv: '' };
}

function createEmptyDraftMap(): DraftMap {
  const map = {} as DraftMap;
  for (const group of ANATOMICAL_MUSCLE_GROUPS) {
    map[group] = createEmptyDraftRow();
  }
  return map;
}

function formatInputNumber(val: number | null | undefined): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '';
  return String(Math.round(val * 100) / 100);
}

function toOverride(
  row: LocalMuscleVolumeThresholdRecord | null | undefined,
): MuscleVolumeThresholdOverride | null {
  if (!row) return null;
  return {
    mev: row.mev,
    mavMin: row.mavMin,
    mavMax: row.mavMax,
    mrv: row.mrv,
  };
}

function parseThresholdInput(raw: string): {
  value: number | null;
  parseError: string | null;
} {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { value: null, parseError: null };
  }
  const normalized = trimmed.replace(',', '.');
  if (!/^-?\d+(?:\.\d+)?$/.test(normalized)) {
    return { value: null, parseError: 'Inserisci un numero valido.' };
  }
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) {
    return { value: null, parseError: 'Inserisci un numero valido.' };
  }
  if (parsed < 0) {
    return { value: null, parseError: 'I valori devono essere >= 0.' };
  }
  if (parsed > 200) {
    return { value: null, parseError: 'I valori devono essere <= 200.' };
  }
  return { value: parsed, parseError: null };
}

interface LoadedThresholdsSnapshot {
  resolvedMap: Record<AnatomicalMuscleGroup, ResolvedMuscleVolumeThresholds>;
  userOverrides: Map<AnatomicalMuscleGroup, LocalMuscleVolumeThresholdRecord>;
  mesoOverrides: Map<AnatomicalMuscleGroup, LocalMuscleVolumeThresholdRecord>;
  drafts: DraftMap;
}

function loadThresholdsSnapshot(scopeKey: string): LoadedThresholdsSnapshot {
  const cleanKey = scopeKey.trim();
  const userOverrides = new Map<
    AnatomicalMuscleGroup,
    LocalMuscleVolumeThresholdRecord
  >();
  const mesoOverrides = new Map<
    AnatomicalMuscleGroup,
    LocalMuscleVolumeThresholdRecord
  >();
  const drafts = createEmptyDraftMap();

  if (!isDatabaseInitialized()) {
    const resolvedMap = {} as Record<
      AnatomicalMuscleGroup,
      ResolvedMuscleVolumeThresholds
    >;
    for (const group of ANATOMICAL_MUSCLE_GROUPS) {
      resolvedMap[group] = resolveMuscleVolumeThresholds(group);
    }
    return { resolvedMap, userOverrides, mesoOverrides, drafts };
  }

  const resolvedMap = getResolvedMuscleVolumeThresholds(cleanKey);
  const rows = listMuscleVolumeThresholds(cleanKey);

  for (const row of rows) {
    if (row.mesocycleKey === '') {
      userOverrides.set(row.muscleGroup, row);
    } else if (cleanKey !== '' && row.mesocycleKey === cleanKey) {
      mesoOverrides.set(row.muscleGroup, row);
    }
  }

  const activeMap = cleanKey === '' ? userOverrides : mesoOverrides;
  for (const group of ANATOMICAL_MUSCLE_GROUPS) {
    const row = activeMap.get(group);
    if (row) {
      drafts[group] = {
        mev: formatInputNumber(row.mev),
        mavMin: formatInputNumber(row.mavMin),
        mavMax: formatInputNumber(row.mavMax),
        mrv: formatInputNumber(row.mrv),
      };
    }
  }

  return { resolvedMap, userOverrides, mesoOverrides, drafts };
}

export const MuscleThresholdEditorModal: React.FC<
  MuscleThresholdEditorModalProps
> = ({ visible, muscleGroup, mesocycleKey = '', plans = [], onClose, onSaved }) => {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      {visible ? (
        <MuscleThresholdEditorContent
          key={`${muscleGroup}-${mesocycleKey.trim()}`}
          muscleGroup={muscleGroup}
          mesocycleKey={mesocycleKey}
          plans={plans}
          onClose={onClose}
          onSaved={onSaved}
        />
      ) : null}
    </Modal>
  );
};

const MuscleThresholdEditorContent: React.FC<
  Omit<MuscleThresholdEditorModalProps, 'visible'>
> = ({ muscleGroup, mesocycleKey = '', plans = [], onClose, onSaved }) => {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const isAdvanced = useExperienceModeStore((state) => state.isAdvanced);
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [selectedMuscle, setSelectedMuscle] =
    useState<AnatomicalMuscleGroup>(muscleGroup);
  const [selectedMesocycleKey, setSelectedMesocycleKey] = useState<string>(
    () => mesocycleKey.trim(),
  );

  const effectiveMesocycleKey = selectedMesocycleKey.trim();

  const [snapshot, setSnapshot] = useState<LoadedThresholdsSnapshot>(() =>
    loadThresholdsSnapshot(effectiveMesocycleKey),
  );
  const [drafts, setDrafts] = useState<DraftMap>(() => snapshot.drafts);
  const [dirtyMuscles, setDirtyMuscles] = useState<Set<AnatomicalMuscleGroup>>(
    () => new Set(),
  );
  const [isSaving, setIsSaving] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const reloadFromDb = useCallback((scopeKey: string) => {
    const nextSnapshot = loadThresholdsSnapshot(scopeKey);
    setSnapshot(nextSnapshot);
    setDrafts(nextSnapshot.drafts);
    setDirtyMuscles(new Set());
    setSubmitError(null);
  }, []);

  const handleSelectMesocycle = useCallback(
    (nextKey: string) => {
      const trimmed = nextKey.trim();
      setSelectedMesocycleKey(trimmed);
      reloadFromDb(trimmed);
    },
    [reloadFromDb],
  );

  const validationAnalysis = useMemo(() => {
    const perGroupErrors: Partial<Record<AnatomicalMuscleGroup, string[]>> = {};
    const parsedOverrides = {} as Record<
      AnatomicalMuscleGroup,
      MuscleVolumeThresholdOverride
    >;
    const resolvedByGroup = {} as Record<
      AnatomicalMuscleGroup,
      ResolvedMuscleVolumeThresholds
    >;
    const parentValuesByGroup = {} as Record<
      AnatomicalMuscleGroup,
      MuscleVolumeThresholdValues
    >;
    const allErrors: string[] = [];

    for (const group of ANATOMICAL_MUSCLE_GROUPS) {
      const draft = drafts[group] ?? createEmptyDraftRow();
      const userOv = toOverride(snapshot.userOverrides.get(group));

      parentValuesByGroup[group] =
        effectiveMesocycleKey === ''
          ? DEFAULT_MUSCLE_VOLUME_THRESHOLDS[group]
          : resolveMuscleVolumeThresholds(group, userOv, null).values;

      const mevParsed = parseThresholdInput(draft.mev);
      const mavMinParsed = parseThresholdInput(draft.mavMin);
      const mavMaxParsed = parseThresholdInput(draft.mavMax);
      const mrvParsed = parseThresholdInput(draft.mrv);

      const parseErrors = [
        mevParsed.parseError ? `MEV: ${mevParsed.parseError}` : null,
        mavMinParsed.parseError ? `MAV min: ${mavMinParsed.parseError}` : null,
        mavMaxParsed.parseError ? `MAV max: ${mavMaxParsed.parseError}` : null,
        mrvParsed.parseError ? `MRV: ${mrvParsed.parseError}` : null,
      ].filter((msg): msg is string => msg !== null);

      const candidate: MuscleVolumeThresholdOverride = {
        mev: mevParsed.value,
        mavMin: mavMinParsed.value,
        mavMax: mavMaxParsed.value,
        mrv: mrvParsed.value,
      };
      parsedOverrides[group] = candidate;

      const resolved =
        effectiveMesocycleKey === ''
          ? resolveMuscleVolumeThresholds(group, candidate, null)
          : resolveMuscleVolumeThresholds(group, userOv, candidate);

      resolvedByGroup[group] = resolved;

      const validation =
        parseErrors.length > 0
          ? { valid: false, errors: parseErrors }
          : validateMuscleVolumeThresholds(resolved.values);

      if (!validation.valid) {
        perGroupErrors[group] = validation.errors;
        for (const errMsg of validation.errors) {
          allErrors.push(`${ANATOMICAL_MUSCLE_LABELS_IT[group]}: ${errMsg}`);
        }
      }
    }

    return {
      isValid: allErrors.length === 0,
      allErrors,
      perGroupErrors,
      parsedOverrides,
      resolvedByGroup,
      parentValuesByGroup,
    };
  }, [drafts, snapshot.userOverrides, effectiveMesocycleKey]);

  const activeDraft = drafts[selectedMuscle] ?? createEmptyDraftRow();
  const activeResolved =
    validationAnalysis.resolvedByGroup[selectedMuscle] ??
    snapshot.resolvedMap[selectedMuscle];
  const activeParentValues =
    validationAnalysis.parentValuesByGroup[selectedMuscle] ??
    DEFAULT_MUSCLE_VOLUME_THRESHOLDS[selectedMuscle];
  const activeErrors = validationAnalysis.perGroupErrors[selectedMuscle] ?? [];
  const hasAnyError =
    !validationAnalysis.isValid ||
    activeErrors.length > 0 ||
    Boolean(submitError);

  const handleFieldChange = (field: ThresholdFieldKey, text: string) => {
    setSubmitError(null);
    setDrafts((prev) => ({
      ...prev,
      [selectedMuscle]: {
        ...(prev[selectedMuscle] ?? createEmptyDraftRow()),
        [field]: text,
      },
    }));
    setDirtyMuscles((prev) => {
      const next = new Set(prev);
      next.add(selectedMuscle);
      return next;
    });
  };

  const handleSave = async () => {
    if (!validationAnalysis.isValid || isSaving || isResetting) {
      return;
    }

    setSubmitError(null);
    setIsSaving(true);

    try {
      const isCloudPaired = useAuthStore.getState().appMode === 'CLOUD_PAIRED';
      const groupsToPersist = ANATOMICAL_MUSCLE_GROUPS.filter((group) =>
        dirtyMuscles.has(group),
      );

      if (isDatabaseInitialized() && groupsToPersist.length > 0) {
        for (const group of groupsToPersist) {
          const ov = validationAnalysis.parsedOverrides[group];
          const saved = upsertMuscleVolumeThreshold({
            muscleGroup: group,
            mesocycleKey: effectiveMesocycleKey,
            mev: ov.mev ?? null,
            mavMin: ov.mavMin ?? null,
            mavMax: ov.mavMax ?? null,
            mrv: ov.mrv ?? null,
            syncStatus: isCloudPaired ? 'PENDING_SYNC' : 'LOCAL_ONLY',
          });

          if (isCloudPaired) {
            const cid = saved.clientSideId || saved.id;
            await useOfflineSyncStore.getState().enqueueMutation(
              'UPSERT_MUSCLE_THRESHOLD',
              {
                clientSideId: cid,
                mesocycleKey: saved.mesocycleKey,
                muscleGroup: saved.muscleGroup,
                mev: saved.mev,
                mavMin: saved.mavMin,
                mavMax: saved.mavMax,
                mrv: saved.mrv,
                clientUpdatedAt: saved.clientUpdatedAt || saved.updatedAt,
              },
              cid,
            );
          }
        }
      }

      await hapticFeedback.success();
      onSaved();
      onClose();
    } catch (err: unknown) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Impossibile salvare le soglie di volume.';
      setSubmitError(message);
      await hapticFeedback.warning();
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetDefault = async () => {
    if (isSaving || isResetting) return;
    setSubmitError(null);
    setIsResetting(true);

    try {
      const isCloudPaired = useAuthStore.getState().appMode === 'CLOUD_PAIRED';
      if (isDatabaseInitialized()) {
        const deleted = deleteMuscleVolumeThreshold(
          selectedMuscle,
          effectiveMesocycleKey,
        );
        if (deleted && deleted.serverId && isCloudPaired) {
          const cid = deleted.clientSideId || deleted.id;
          await useOfflineSyncStore.getState().enqueueMutation(
            'DELETE_RECORD',
            {
              entityType: 'MUSCLE_VOLUME_THRESHOLD',
              serverId: deleted.serverId,
              clientSideId: cid,
              clientUpdatedAt: deleted.clientUpdatedAt || deleted.updatedAt,
            },
            `delete-muscle-threshold-${cid}`,
          );
        }
      }

      reloadFromDb(effectiveMesocycleKey);
      await hapticFeedback.medium();
      onSaved();
    } catch (err: unknown) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Impossibile ripristinare le soglie predefinite.';
      setSubmitError(message);
      await hapticFeedback.warning();
    } finally {
      setIsResetting(false);
    }
  };

  const hasCurrentOverride =
    effectiveMesocycleKey === ''
      ? snapshot.userOverrides.has(selectedMuscle)
      : snapshot.mesoOverrides.has(selectedMuscle);

  return (
    <KeyboardAvoidingView
      style={styles.backdrop}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View
        testID="threshold-editor-modal"
        style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 20) }]}
      >
        {/* Header */}
        <View style={styles.headerRow}>
          <View style={styles.headerTextWrap}>
            <Text style={styles.title}>Modifica Soglie MEV / MAV / MRV</Text>
            <Text style={styles.subtitle}>
              Lascia vuoto un campo per ereditare dal livello superiore
            </Text>
          </View>
          <TouchableOpacity
            testID="threshold-close-btn"
            style={styles.closeBtn}
            onPress={onClose}
            disabled={isSaving || isResetting}
            activeOpacity={0.8}
          >
            <Text style={styles.closeBtnText}>Chiudi</Text>
          </TouchableOpacity>
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.scrollBody}
        >
          {/* Mesocycle Scope Selector (Advanced Mode when plans exist) */}
          {isAdvanced && plans.length > 0 && (
            <View style={styles.scopeCard}>
              <Text style={styles.scopeLabel}>Ambito soglie</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipsRow}
              >
                <TouchableOpacity
                  style={[
                    styles.chipBtn,
                    effectiveMesocycleKey === '' && styles.chipBtnActive,
                  ]}
                  onPress={() => handleSelectMesocycle('')}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.chipText,
                      effectiveMesocycleKey === '' && styles.chipTextActive,
                    ]}
                  >
                    Globale
                  </Text>
                </TouchableOpacity>
                {plans.map((plan) => {
                  const active = effectiveMesocycleKey === plan.id;
                  return (
                    <TouchableOpacity
                      key={plan.id}
                      style={[styles.chipBtn, active && styles.chipBtnActive]}
                      onPress={() => handleSelectMesocycle(plan.id)}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[styles.chipText, active && styles.chipTextActive]}
                      >
                        {plan.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          )}

          {/* 13 Anatomical Muscle Selector Chips */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipsRow}
          >
            {ANATOMICAL_MUSCLE_GROUPS.map((group) => {
              const active = group === selectedMuscle;
              const hasGroupErr = Boolean(
                validationAnalysis.perGroupErrors[group]?.length,
              );
              return (
                <TouchableOpacity
                  key={group}
                  testID={`threshold-muscle-chip-${group}`}
                  style={[
                    styles.chipBtn,
                    active && styles.chipBtnActive,
                    hasGroupErr && styles.chipBtnError,
                  ]}
                  onPress={() => {
                    hapticFeedback.light();
                    setSelectedMuscle(group);
                  }}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.chipText,
                      active && styles.chipTextActive,
                      hasGroupErr && styles.chipTextError,
                    ]}
                  >
                    {ANATOMICAL_MUSCLE_LABELS_IT[group]}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* Active Muscle Summary */}
          <View style={styles.muscleBanner}>
            <View style={styles.muscleBannerTop}>
              <View>
                <Text style={styles.muscleBannerTitle}>
                  {ANATOMICAL_MUSCLE_LABELS_IT[selectedMuscle]}
                </Text>
                <Text style={styles.muscleBannerMacro}>
                  Categoria: {LEGACY_MACRO_LABELS_IT[MUSCLE_TO_LEGACY_MACRO[selectedMuscle]]}
                </Text>
              </View>
              <View style={styles.sourcePill}>
                <Text style={styles.sourcePillText}>
                  Sorgente: {SOURCE_LABELS_IT[activeResolved.source]}
                </Text>
              </View>
            </View>
            <Text style={styles.resolvedSummary}>
              Valori effettivi: MEV {activeResolved.values.mev} · MAV{' '}
              {activeResolved.values.mavMin}–{activeResolved.values.mavMax} · MRV{' '}
              {activeResolved.values.mrv} serie
            </Text>
          </View>

          {/* Inline Validation / Submit Error Banner */}
          {hasAnyError && (
            <View testID="threshold-validation-error" style={styles.errorBanner}>
              <Text style={styles.errorBannerTitle}>
                Regola richiesta: 0 ≤ MEV ≤ MAV min ≤ MAV max ≤ MRV
              </Text>
              {submitError ? (
                <Text style={styles.errorBannerLine}>• {submitError}</Text>
              ) : null}
              {(activeErrors.length > 0
                ? activeErrors
                : validationAnalysis.allErrors
              ).map((errMsg, idx) => (
                <Text key={`${errMsg}-${idx}`} style={styles.errorBannerLine}>
                  • {errMsg}
                </Text>
              ))}
            </View>
          )}

          {/* 4 Threshold Inputs */}
          <View style={styles.inputsGrid}>
            {FIELD_CONFIG.map((field) => {
              const placeholderVal = String(activeParentValues[field.key]);
              const fieldSource = activeResolved.fieldSources[field.key];
              return (
                <View key={field.key} style={styles.inputCard}>
                  <View style={styles.inputLabelRow}>
                    <Text style={styles.inputLabel}>{field.label}</Text>
                    <Text style={styles.inputSourceBadge}>
                      {SOURCE_LABELS_IT[fieldSource]}
                    </Text>
                  </View>
                  <TextInput
                    testID={field.testID}
                    value={activeDraft[field.key]}
                    onChangeText={(text) => handleFieldChange(field.key, text)}
                    placeholder={placeholderVal}
                    placeholderTextColor={colors.textDim}
                    keyboardType="decimal-pad"
                    editable={!isSaving && !isResetting}
                    style={[
                      styles.inputField,
                      activeErrors.length > 0 && styles.inputFieldError,
                    ]}
                  />
                  <Text style={styles.inputHint}>
                    {field.hint} (eredita {placeholderVal})
                  </Text>
                </View>
              );
            })}
          </View>
        </ScrollView>

        {/* Footer Actions */}
        <View style={styles.footerRow}>
          <TouchableOpacity
            testID="threshold-reset-default-btn"
            style={[
              styles.resetBtn,
              (isSaving || isResetting) && styles.btnDisabled,
            ]}
            onPress={() => void handleResetDefault()}
            disabled={isSaving || isResetting}
            activeOpacity={0.8}
          >
            {isResetting ? (
              <ActivityIndicator size="small" color={colors.textMuted} />
            ) : (
              <Text style={styles.resetBtnText}>
                {hasCurrentOverride ? 'Ripristina Default' : 'Reset Default'}
              </Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            testID="threshold-save-btn"
            style={[
              styles.saveBtn,
              (!validationAnalysis.isValid || isSaving || isResetting) &&
                styles.btnDisabled,
            ]}
            onPress={() => void handleSave()}
            disabled={!validationAnalysis.isValid || isSaving || isResetting}
            activeOpacity={0.85}
          >
            {isSaving ? (
              <ActivityIndicator size="small" color={colors.onPrimary} />
            ) : (
              <Text style={styles.saveBtnText}>Salva Soglie</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(15, 20, 18, 0.58)',
      justifyContent: 'flex-end',
    },
    sheet: {
      backgroundColor: colors.background,
      borderTopLeftRadius: 26,
      borderTopRightRadius: 26,
      paddingTop: 18,
      paddingHorizontal: 18,
      maxHeight: '92%',
      borderTopWidth: 1,
      borderColor: colors.cardBorder,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 12,
    },
    headerTextWrap: {
      flex: 1,
      paddingRight: 12,
    },
    title: {
      color: colors.text,
      fontSize: 18,
      fontWeight: '700',
    },
    subtitle: {
      color: colors.textMuted,
      fontSize: 12,
      marginTop: 2,
    },
    closeBtn: {
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 999,
      paddingHorizontal: 14,
      paddingVertical: 7,
    },
    closeBtnText: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '600',
    },
    scrollBody: {
      gap: 12,
      paddingBottom: 14,
    },
    scopeCard: {
      backgroundColor: colors.card,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 10,
      gap: 8,
    },
    scopeLabel: {
      color: colors.textMuted,
      fontSize: 11,
      fontWeight: '700',
      textTransform: 'uppercase',
      letterSpacing: 0.4,
    },
    chipsRow: {
      flexDirection: 'row',
      gap: 8,
      paddingVertical: 2,
    },
    chipBtn: {
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 7,
    },
    chipBtnActive: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    chipBtnError: {
      borderColor: colors.danger,
      backgroundColor: colors.dangerSoft,
    },
    chipText: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    chipTextActive: {
      color: colors.primary,
      fontWeight: '700',
    },
    chipTextError: {
      color: colors.danger,
      fontWeight: '700',
    },
    muscleBanner: {
      backgroundColor: colors.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 12,
      gap: 6,
    },
    muscleBannerTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    muscleBannerTitle: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '700',
    },
    muscleBannerMacro: {
      color: colors.textMuted,
      fontSize: 12,
      marginTop: 1,
    },
    sourcePill: {
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: colors.cardBorderGlow,
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 4,
    },
    sourcePillText: {
      color: colors.primary,
      fontSize: 11,
      fontWeight: '700',
    },
    resolvedSummary: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
    },
    errorBanner: {
      backgroundColor: colors.dangerSoft,
      borderWidth: 1,
      borderColor: colors.danger,
      borderRadius: 14,
      padding: 12,
      gap: 4,
    },
    errorBannerTitle: {
      color: colors.danger,
      fontSize: 12,
      fontWeight: '700',
    },
    errorBannerLine: {
      color: colors.danger,
      fontSize: 12,
      lineHeight: 17,
    },
    inputsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
    },
    inputCard: {
      width: '48%',
      flexGrow: 1,
      backgroundColor: colors.card,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 11,
      gap: 6,
    },
    inputLabelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    inputLabel: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '700',
    },
    inputSourceBadge: {
      color: colors.textDim,
      fontSize: 10,
      fontWeight: '600',
    },
    inputField: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 9,
      color: colors.text,
      fontSize: 15,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    inputFieldError: {
      borderColor: colors.danger,
    },
    inputHint: {
      color: colors.textDim,
      fontSize: 10,
    },
    footerRow: {
      flexDirection: 'row',
      gap: 10,
      paddingTop: 12,
      borderTopWidth: 1,
      borderTopColor: colors.cardBorder,
    },
    resetBtn: {
      flex: 1,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 14,
      paddingVertical: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    resetBtnText: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '700',
    },
    saveBtn: {
      flex: 1.3,
      backgroundColor: colors.primary,
      borderRadius: 14,
      paddingVertical: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    saveBtnText: {
      color: colors.onPrimary,
      fontSize: 14,
      fontWeight: '700',
    },
    btnDisabled: {
      opacity: 0.45,
    },
  });
