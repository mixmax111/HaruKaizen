import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  DEFAULT_TARGET_MODE_SETTINGS,
  HYDRATION_LIMITS,
  TargetModeSettings,
  normalizeTargetModeSettings,
} from '@harukaizen/shared';
import { ThemeColors, useThemeColors } from '../../stores/themeStore';
import { hapticFeedback } from '../../utils/haptics';
import { FlameIcon } from '../ZenIcons';

interface DayTypeSettingsModalProps {
  visible: boolean;
  onClose: () => void;
  settings: TargetModeSettings;
  todayIsoWeekday: number;
  hasWorkoutLogToday: boolean;
  dailyWaterTargetMl?: number | null;
  onSave: (
    nextSettings: TargetModeSettings,
    nextDailyWaterTargetMl: number | null,
  ) => Promise<void> | void;
}

const WEEKDAY_CHIPS: { isoDay: number; label: string }[] = [
  { isoDay: 1, label: 'Lun' },
  { isoDay: 2, label: 'Mar' },
  { isoDay: 3, label: 'Mer' },
  { isoDay: 4, label: 'Gio' },
  { isoDay: 5, label: 'Ven' },
  { isoDay: 6, label: 'Sab' },
  { isoDay: 7, label: 'Dom' },
];

const DayTypeSettingsContent: React.FC<Omit<DayTypeSettingsModalProps, 'visible'>> = ({
  onClose,
  settings,
  todayIsoWeekday,
  hasWorkoutLogToday,
  dailyWaterTargetMl = null,
  onSave,
}) => {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [draft, setDraft] = useState<TargetModeSettings>(() =>
    normalizeTargetModeSettings(settings),
  );
  const [waterTargetInput, setWaterTargetInput] = useState<string>(() =>
    dailyWaterTargetMl != null ? String(dailyWaterTargetMl) : '',
  );
  const [waterError, setWaterError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const toggleScheduledDay = (isoDay: number) => {
    hapticFeedback.light();
    setDraft((prev) => {
      const exists = prev.scheduledWorkoutDays.includes(isoDay);
      const nextDays = exists
        ? prev.scheduledWorkoutDays.filter((d) => d !== isoDay)
        : [...prev.scheduledWorkoutDays, isoDay].sort((a, b) => a - b);
      return normalizeTargetModeSettings({
        ...prev,
        scheduledWorkoutDays: nextDays,
      });
    });
  };

  const adjustWorkoutPct = (delta: number) => {
    hapticFeedback.light();
    setDraft((prev) =>
      normalizeTargetModeSettings({
        ...prev,
        workoutDayCalorieDeltaPct: prev.workoutDayCalorieDeltaPct + delta,
      }),
    );
  };

  const adjustRestPct = (delta: number) => {
    hapticFeedback.light();
    setDraft((prev) =>
      normalizeTargetModeSettings({
        ...prev,
        restDayCalorieDeltaPct: prev.restDayCalorieDeltaPct + delta,
      }),
    );
  };

  const handleToggleTodayQuickState = () => {
    hapticFeedback.light();
    setDraft((prev) => {
      const isTodayScheduled = prev.scheduledWorkoutDays.includes(todayIsoWeekday);
      const nextDays = isTodayScheduled
        ? prev.scheduledWorkoutDays.filter((d) => d !== todayIsoWeekday)
        : [...prev.scheduledWorkoutDays, todayIsoWeekday].sort((a, b) => a - b);
      return normalizeTargetModeSettings({
        ...prev,
        dayTypeCyclingEnabled: true,
        scheduledWorkoutDays: nextDays,
      });
    });
  };

  const handleResetAdaptiveOverride = () => {
    hapticFeedback.light();
    setDraft((prev) =>
      normalizeTargetModeSettings({
        ...prev,
        activeAdaptiveTdeeKcal: null,
      }),
    );
  };

  const handleConfirmSave = async () => {
    const trimmedWater = waterTargetInput.trim();
    let parsedWaterTarget: number | null = null;
    if (trimmedWater.length > 0) {
      const numericWater = Number(trimmedWater.replace(',', '.'));
      if (
        !Number.isFinite(numericWater) ||
        numericWater < HYDRATION_LIMITS.MIN_TARGET_ML ||
        numericWater > HYDRATION_LIMITS.MAX_TARGET_ML
      ) {
        setWaterError(
          `Inserisci un valore tra ${HYDRATION_LIMITS.MIN_TARGET_ML} e ${HYDRATION_LIMITS.MAX_TARGET_ML} ml, oppure lascia vuoto per il calcolo automatico.`,
        );
        return;
      }
      parsedWaterTarget = Math.round(numericWater);
    }
    setWaterError(null);
    setIsSaving(true);
    try {
      await onSave(normalizeTargetModeSettings(draft), parsedWaterTarget);
      hapticFeedback.success();
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  const isTodayScheduled = draft.scheduledWorkoutDays.includes(todayIsoWeekday);
  const effectiveTodayType =
    (draft.autoDetectFromWorkoutLogs && hasWorkoutLogToday) || isTodayScheduled
      ? 'WORKOUT'
      : 'REST';

  return (
    <View style={styles.overlay}>
      <View style={styles.sheet}>
        <View style={styles.headerRow}>
          <View style={styles.titleCluster}>
            <View style={styles.iconBadge}>
              <FlameIcon color={colors.primary} size={18} />
            </View>
            <View>
              <Text style={styles.title}>Modalità Target &amp; Giorni</Text>
              <Text style={styles.subtitle}>Calorie cycling Workout vs Riposo</Text>
            </View>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Text style={styles.closeBtnText}>Chiudi</Text>
          </TouchableOpacity>
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
        >
          <View style={styles.card}>
            <View style={styles.switchRow}>
              <View style={styles.switchLabelBox}>
                <Text style={styles.cardTitle}>Calorie Cycling Workout / Riposo</Text>
                <Text style={styles.cardHint}>
                  Modula i target calorici e i carboidrati in base ai giorni attivi.
                </Text>
              </View>
              <Switch
                value={draft.dayTypeCyclingEnabled}
                onValueChange={(val) =>
                  setDraft((prev) =>
                    normalizeTargetModeSettings({ ...prev, dayTypeCyclingEnabled: val }),
                  )
                }
                trackColor={{ false: colors.cardBorder, true: colors.primary }}
                thumbColor={colors.onPrimary}
              />
            </View>

            <View style={styles.todayBanner}>
              <Text style={styles.todayText}>
                Oggi:{' '}
                <Text style={styles.todayStrong}>
                  {effectiveTodayType === 'WORKOUT' ? 'Giorno Allenamento' : 'Giorno Riposo'}
                </Text>
                {draft.autoDetectFromWorkoutLogs && hasWorkoutLogToday
                  ? ' (sessione registrata oggi)'
                  : ''}
              </Text>
              {!(draft.autoDetectFromWorkoutLogs && hasWorkoutLogToday) && (
                <TouchableOpacity
                  style={styles.quickToggleBtn}
                  onPress={handleToggleTodayQuickState}
                >
                  <Text style={styles.quickToggleText}>
                    {isTodayScheduled ? 'Imposta Riposo oggi' : 'Imposta Allenamento oggi'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Delta calorici per tipo giorno</Text>

            <View style={styles.stepperRow}>
              <View style={styles.stepperInfo}>
                <Text style={styles.stepperLabel}>Giorno Allenamento</Text>
                <Text style={styles.stepperSub}>Intervallo consigliato: 0% ... +25%</Text>
              </View>
              <View style={styles.stepperControls}>
                <TouchableOpacity
                  style={styles.stepBtn}
                  onPress={() => adjustWorkoutPct(-2)}
                >
                  <Text style={styles.stepBtnText}>-</Text>
                </TouchableOpacity>
                <Text style={[styles.stepValue, { color: colors.primary }]}>
                  +{draft.workoutDayCalorieDeltaPct}%
                </Text>
                <TouchableOpacity
                  style={styles.stepBtn}
                  onPress={() => adjustWorkoutPct(2)}
                >
                  <Text style={styles.stepBtnText}>+</Text>
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.divider} />

            <View style={styles.stepperRow}>
              <View style={styles.stepperInfo}>
                <Text style={styles.stepperLabel}>Giorno Riposo</Text>
                <Text style={styles.stepperSub}>Intervallo consigliato: -20% ... 0%</Text>
              </View>
              <View style={styles.stepperControls}>
                <TouchableOpacity
                  style={styles.stepBtn}
                  onPress={() => adjustRestPct(-2)}
                >
                  <Text style={styles.stepBtnText}>-</Text>
                </TouchableOpacity>
                <Text style={[styles.stepValue, { color: colors.secondary }]}>
                  {draft.restDayCalorieDeltaPct}%
                </Text>
                <TouchableOpacity
                  style={styles.stepBtn}
                  onPress={() => adjustRestPct(2)}
                >
                  <Text style={styles.stepBtnText}>+</Text>
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.divider} />

            <View style={styles.switchRow}>
              <View style={styles.switchLabelBox}>
                <Text style={styles.stepperLabel}>Priorità modulazione Carboidrati</Text>
                <Text style={styles.stepperSub}>
                  Assorbe la variazione principalmente sui carboidrati preservando proteine e grassi
                  essenziali.
                </Text>
              </View>
              <Switch
                value={draft.carbsModulationPriority}
                onValueChange={(val) =>
                  setDraft((prev) =>
                    normalizeTargetModeSettings({ ...prev, carbsModulationPriority: val }),
                  )
                }
                trackColor={{ false: colors.cardBorder, true: colors.primary }}
                thumbColor={colors.onPrimary}
              />
            </View>
          </View>

          <View style={styles.card}>
            <View style={styles.switchRow}>
              <View style={styles.switchLabelBox}>
                <Text style={styles.cardTitle}>Rilevamento da allenamenti</Text>
                <Text style={styles.cardHint}>
                  Considera automaticamente il giorno come Allenamento quando registri una sessione.
                </Text>
              </View>
              <Switch
                value={draft.autoDetectFromWorkoutLogs}
                onValueChange={(val) =>
                  setDraft((prev) =>
                    normalizeTargetModeSettings({
                      ...prev,
                      autoDetectFromWorkoutLogs: val,
                    }),
                  )
                }
                trackColor={{ false: colors.cardBorder, true: colors.primary }}
                thumbColor={colors.onPrimary}
              />
            </View>

            <Text style={styles.scheduleTitle}>Giorni programmati settimanali</Text>
            <View style={styles.weekdayRow}>
              {WEEKDAY_CHIPS.map((day) => {
                const active = draft.scheduledWorkoutDays.includes(day.isoDay);
                const isToday = day.isoDay === todayIsoWeekday;
                return (
                  <TouchableOpacity
                    key={day.isoDay}
                    style={[
                      styles.weekdayChip,
                      active && styles.weekdayChipActive,
                      isToday && !active && styles.weekdayChipToday,
                    ]}
                    onPress={() => toggleScheduledDay(day.isoDay)}
                  >
                    <Text
                      style={[
                        styles.weekdayText,
                        active && styles.weekdayTextActive,
                      ]}
                    >
                      {day.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {draft.activeAdaptiveTdeeKcal !== null && (
            <View style={styles.card}>
              <View style={styles.switchRow}>
                <View style={styles.switchLabelBox}>
                  <Text style={styles.cardTitle}>
                    TDEE Adattivo attivo: {draft.activeAdaptiveTdeeKcal} kcal
                  </Text>
                  <Text style={styles.cardHint}>
                    Puoi ripristinare la stima iniziale basata su Mifflin-St Jeor in qualsiasi
                    momento.
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.resetChip}
                  onPress={handleResetAdaptiveOverride}
                >
                  <Text style={styles.resetChipText}>Ripristina</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          <View style={styles.card}>
            <View style={styles.switchRow}>
              <View style={styles.switchLabelBox}>
                <Text style={styles.cardTitle}>Obiettivo acqua giornaliero (ml)</Text>
                <Text style={styles.cardHint}>
                  Opzionale ({HYDRATION_LIMITS.MIN_TARGET_ML}–{HYDRATION_LIMITS.MAX_TARGET_ML}{' '}
                  ml). Vuoto = calcolo automatico (35 ml/kg + allenamento).
                </Text>
              </View>
              {waterTargetInput.trim().length > 0 && (
                <TouchableOpacity
                  style={styles.quickToggleBtn}
                  onPress={() => {
                    hapticFeedback.light();
                    setWaterTargetInput('');
                    setWaterError(null);
                  }}
                >
                  <Text style={styles.quickToggleText}>Auto</Text>
                </TouchableOpacity>
              )}
            </View>

            <TextInput
              style={[styles.waterInput, waterError ? styles.waterInputError : null]}
              value={waterTargetInput}
              onChangeText={(text) => {
                setWaterError(null);
                setWaterTargetInput(text);
              }}
              placeholder="Auto (es. 2500)"
              placeholderTextColor={colors.textDim}
              keyboardType="numeric"
              maxLength={5}
            />
            {waterError ? <Text style={styles.waterErrorText}>{waterError}</Text> : null}
          </View>

          <View style={styles.footerActions}>
            <TouchableOpacity
              style={styles.defaultBtn}
              onPress={() => {
                setDraft(
                  normalizeTargetModeSettings({
                    ...DEFAULT_TARGET_MODE_SETTINGS,
                    activeAdaptiveTdeeKcal: draft.activeAdaptiveTdeeKcal,
                  }),
                );
                setWaterTargetInput('');
                setWaterError(null);
              }}
            >
              <Text style={styles.defaultBtnText}>Predefiniti</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.saveBtn, isSaving && styles.disabledBtn]}
              disabled={isSaving}
              onPress={handleConfirmSave}
            >
              {isSaving ? (
                <ActivityIndicator size="small" color={colors.onPrimary} />
              ) : (
                <Text style={styles.saveBtnText}>Salva impostazioni</Text>
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
      </View>
    </View>
  );
};

export const DayTypeSettingsModal: React.FC<DayTypeSettingsModalProps> = ({
  visible,
  onClose,
  ...rest
}) => (
  <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
    {visible ? <DayTypeSettingsContent onClose={onClose} {...rest} /> : null}
  </Modal>
);

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: 'rgba(24, 30, 26, 0.46)',
      justifyContent: 'flex-end',
    },
    sheet: {
      backgroundColor: colors.card,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      paddingHorizontal: 20,
      paddingTop: 18,
      paddingBottom: 28,
      maxHeight: '88%',
      borderTopWidth: 1,
      borderColor: colors.cardBorder,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 14,
    },
    titleCluster: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    iconBadge: {
      width: 36,
      height: 36,
      borderRadius: 12,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    title: {
      fontSize: 18,
      fontWeight: '700',
      color: colors.text,
    },
    subtitle: {
      fontSize: 12,
      color: colors.textMuted,
      marginTop: 1,
    },
    closeBtn: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 10,
      backgroundColor: colors.surface,
    },
    closeBtnText: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.textMuted,
    },
    scrollContent: {
      gap: 12,
      paddingBottom: 16,
    },
    card: {
      backgroundColor: colors.surface,
      borderRadius: 16,
      padding: 14,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      gap: 10,
    },
    cardTitle: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.text,
    },
    cardHint: {
      fontSize: 12,
      lineHeight: 17,
      color: colors.textMuted,
      marginTop: 2,
    },
    switchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
    },
    switchLabelBox: {
      flex: 1,
    },
    todayBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: 8,
      backgroundColor: colors.card,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    todayText: {
      fontSize: 12,
      color: colors.textMuted,
    },
    todayStrong: {
      fontWeight: '700',
      color: colors.text,
    },
    quickToggleBtn: {
      backgroundColor: colors.primarySoft,
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    quickToggleText: {
      fontSize: 11,
      fontWeight: '700',
      color: colors.primary,
    },
    stepperRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    },
    stepperInfo: {
      flex: 1,
    },
    stepperLabel: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.text,
    },
    stepperSub: {
      fontSize: 11,
      color: colors.textMuted,
      marginTop: 2,
    },
    stepperControls: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    stepBtn: {
      width: 30,
      height: 30,
      borderRadius: 10,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepBtnText: {
      fontSize: 16,
      fontWeight: '700',
      color: colors.text,
    },
    stepValue: {
      minWidth: 46,
      textAlign: 'center',
      fontSize: 14,
      fontWeight: '700',
    },
    divider: {
      height: 1,
      backgroundColor: colors.cardBorder,
    },
    scheduleTitle: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.textMuted,
    },
    weekdayRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: 6,
    },
    weekdayChip: {
      flex: 1,
      paddingVertical: 9,
      borderRadius: 10,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
    },
    weekdayChipActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    weekdayChipToday: {
      borderColor: colors.secondary,
    },
    weekdayText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.textMuted,
    },
    weekdayTextActive: {
      color: colors.onPrimary,
    },
    resetChip: {
      backgroundColor: colors.dangerSoft,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    resetChipText: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.danger,
    },
    waterInput: {
      backgroundColor: colors.card,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 15,
      fontWeight: '600',
      color: colors.text,
      fontVariant: ['tabular-nums'],
    },
    waterInputError: {
      borderColor: colors.danger,
    },
    waterErrorText: {
      fontSize: 11,
      lineHeight: 16,
      color: colors.danger,
      fontWeight: '600',
    },
    footerActions: {
      flexDirection: 'row',
      gap: 10,
      marginTop: 4,
    },
    defaultBtn: {
      paddingHorizontal: 16,
      paddingVertical: 13,
      borderRadius: 14,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      justifyContent: 'center',
      alignItems: 'center',
    },
    defaultBtnText: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.textMuted,
    },
    saveBtn: {
      flex: 1,
      paddingVertical: 13,
      borderRadius: 14,
      backgroundColor: colors.primary,
      justifyContent: 'center',
      alignItems: 'center',
    },
    disabledBtn: {
      opacity: 0.65,
    },
    saveBtnText: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.onPrimary,
    },
  });
