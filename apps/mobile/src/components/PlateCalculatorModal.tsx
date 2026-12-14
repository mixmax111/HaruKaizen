import React, { useMemo, useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import {
  STANDARD_METRIC_PLATES_KG,
  calculateBarbellPlates,
  generateWarmupRamp,
  normalizeGymPlatePreferences,
  type GymPlatePreferences,
  type PlateColorToken,
  type WarmupRampStep,
} from '@harukaizen/shared';
import { ThemeColors, useThemeColors } from '../stores/themeStore';
import { hapticFeedback } from '../utils/haptics';

interface PlateCalculatorModalProps {
  visible: boolean;
  onClose: () => void;
  exerciseName?: string;
  initialTargetWeightKg?: number;
  initialWorkingReps?: number;
  preferences: GymPlatePreferences;
  onSavePreferences?: (nextPrefs: GymPlatePreferences) => void;
  onInsertWarmupSets?: (steps: WarmupRampStep[]) => void;
}

const BARBELL_PRESETS = [20, 15, 10] as const;

function getPlateStyle(weightKg: number, color: PlateColorToken): { fill: string; height: number; width: number } {
  if (weightKg === 25 || color === 'red') return { fill: '#D9534F', height: 54, width: 11 };
  if (weightKg === 20 || color === 'blue') return { fill: '#3B82F6', height: 52, width: 10 };
  if (weightKg === 15 || color === 'yellow') return { fill: '#EAB308', height: 46, width: 9 };
  if (weightKg === 10 || color === 'green') return { fill: '#22C55E', height: 40, width: 8 };
  if (weightKg === 5 || color === 'white') return { fill: '#E5E7EB', height: 34, width: 7 };
  if (weightKg === 2.5 || color === 'charcoal') return { fill: '#4B5563', height: 28, width: 6 };
  return { fill: '#9CA3AF', height: 24, width: 5 };
}

export const PlateCalculatorModal: React.FC<PlateCalculatorModalProps> = ({
  visible,
  onClose,
  exerciseName,
  initialTargetWeightKg = 80,
  initialWorkingReps = 8,
  preferences,
  onSavePreferences,
  onInsertWarmupSets,
}) => {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      {visible ? (
        <PlateCalculatorContent
          onClose={onClose}
          exerciseName={exerciseName}
          initialTargetWeightKg={initialTargetWeightKg}
          initialWorkingReps={initialWorkingReps}
          preferences={preferences}
          onSavePreferences={onSavePreferences}
          onInsertWarmupSets={onInsertWarmupSets}
        />
      ) : null}
    </Modal>
  );
};

const PlateCalculatorContent: React.FC<Omit<PlateCalculatorModalProps, 'visible'>> = ({
  onClose,
  exerciseName,
  initialTargetWeightKg = 80,
  initialWorkingReps = 8,
  preferences,
  onSavePreferences,
  onInsertWarmupSets,
}) => {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const initialPrefs = useMemo(
    () => normalizeGymPlatePreferences(preferences),
    [preferences],
  );

  const [targetWeightText, setTargetWeightText] = useState<string>(() =>
    String(initialTargetWeightKg > 0 ? initialTargetWeightKg : 60),
  );
  const [barbellText, setBarbellText] = useState<string>(() =>
    String(initialPrefs.barbellWeightKg),
  );
  const [draftPrefs, setDraftPrefs] = useState<GymPlatePreferences>(initialPrefs);
  const [savedFeedback, setSavedFeedback] = useState(false);

  const parsedTargetWeight = useMemo(() => {
    const num = Number(targetWeightText.replace(',', '.'));
    return Number.isFinite(num) && num >= 0 ? Math.round(num * 100) / 100 : 0;
  }, [targetWeightText]);

  const calculation = useMemo(
    () => calculateBarbellPlates(parsedTargetWeight, draftPrefs),
    [parsedTargetWeight, draftPrefs],
  );

  const warmupSteps = useMemo(
    () => generateWarmupRamp(parsedTargetWeight, initialWorkingReps, draftPrefs),
    [parsedTargetWeight, initialWorkingReps, draftPrefs],
  );

  const expandedSidePlates = useMemo(() => {
    const list: { weightKg: number; color: PlateColorToken }[] = [];
    for (const alloc of calculation.platesPerSide) {
      for (let i = 0; i < alloc.count; i += 1) {
        list.push({ weightKg: alloc.weightKg, color: alloc.color });
      }
    }
    return list;
  }, [calculation.platesPerSide]);

  const handleStepWeight = (delta: number) => {
    hapticFeedback.light();
    const next = Math.max(0, Math.round((parsedTargetWeight + delta) * 100) / 100);
    setTargetWeightText(String(next));
  };

  const handleSelectBarbell = (barWeight: number) => {
    hapticFeedback.light();
    const next = normalizeGymPlatePreferences({
      ...draftPrefs,
      barbellWeightKg: barWeight,
    });
    setDraftPrefs(next);
    setBarbellText(String(next.barbellWeightKg));
    setSavedFeedback(false);
  };

  const handleBarbellInputChange = (val: string) => {
    setBarbellText(val);
    const parsed = Number(val.replace(',', '.'));
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 50) {
      setDraftPrefs((prev) =>
        normalizeGymPlatePreferences({
          ...prev,
          barbellWeightKg: parsed,
        }),
      );
      setSavedFeedback(false);
    }
  };

  const handleTogglePlate = (plateKg: number) => {
    hapticFeedback.light();
    setDraftPrefs((prev) => {
      const exists = prev.availablePlatesKg.includes(plateKg);
      if (exists && prev.availablePlatesKg.length === 1) {
        return prev;
      }
      const nextPlates = exists
        ? prev.availablePlatesKg.filter((p) => p !== plateKg)
        : [...prev.availablePlatesKg, plateKg];
      return normalizeGymPlatePreferences({
        ...prev,
        availablePlatesKg: nextPlates,
      });
    });
    setSavedFeedback(false);
  };

  const handleSavePrefs = () => {
    hapticFeedback.success();
    onSavePreferences?.(draftPrefs);
    setSavedFeedback(true);
  };

  const handleInsertWarmup = () => {
    if (!onInsertWarmupSets || warmupSteps.length === 0) return;
    hapticFeedback.success();
    onInsertWarmupSets(warmupSteps);
    onClose();
  };

  return (
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.headerRow}>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={styles.title}>Calcolatore Dischi & Warm-up</Text>
              {exerciseName ? (
                <Text style={styles.subtitle} numberOfLines={1}>
                  {exerciseName}
                </Text>
              ) : null}
            </View>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose} activeOpacity={0.8}>
              <Text style={styles.closeBtnText}>Chiudi</Text>
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollBody}>
            {/* Target weight controls */}
            <View style={styles.sectionCard}>
              <Text style={styles.sectionLabel}>Carico bersaglio totale (kg)</Text>
              <View style={styles.weightStepperRow}>
                <TouchableOpacity
                  style={styles.stepPill}
                  onPress={() => handleStepWeight(-2.5)}
                  activeOpacity={0.8}
                >
                  <Text style={styles.stepPillText}>−2.5</Text>
                </TouchableOpacity>
                <TextInput
                  style={styles.weightInput}
                  value={targetWeightText}
                  onChangeText={setTargetWeightText}
                  keyboardType="decimal-pad"
                  placeholder="80"
                  placeholderTextColor={colors.textDim}
                />
                <TouchableOpacity
                  style={styles.stepPill}
                  onPress={() => handleStepWeight(2.5)}
                  activeOpacity={0.8}
                >
                  <Text style={styles.stepPillText}>+2.5</Text>
                </TouchableOpacity>
              </View>

              {/* Barbell SVG Diagram */}
              <View style={styles.diagramBox}>
                <Svg width="100%" height={76} viewBox="0 0 280 76">
                  {/* Left sleeve & bar */}
                  <Rect x={14} y={35} width={252} height={6} rx={3} fill={colors.outline} />
                  {/* Inner collars */}
                  <Rect x={74} y={29} width={6} height={18} rx={2} fill={colors.textMuted} />
                  <Rect x={200} y={29} width={6} height={18} rx={2} fill={colors.textMuted} />
                  {/* Left plates (inside -> outside) */}
                  {expandedSidePlates.slice(0, 7).map((plate, idx) => {
                    const spec = getPlateStyle(plate.weightKg, plate.color);
                    let offset = 0;
                    for (let j = 0; j < idx; j += 1) {
                      offset += getPlateStyle(
                        expandedSidePlates[j].weightKg,
                        expandedSidePlates[j].color,
                      ).width + 2;
                    }
                    const x = 72 - offset - spec.width;
                    const y = (76 - spec.height) / 2;
                    return (
                      <Rect
                        key={`l-${idx}-${plate.weightKg}`}
                        x={Math.max(4, x)}
                        y={y}
                        width={spec.width}
                        height={spec.height}
                        rx={2}
                        fill={spec.fill}
                      />
                    );
                  })}
                  {/* Right plates */}
                  {expandedSidePlates.slice(0, 7).map((plate, idx) => {
                    const spec = getPlateStyle(plate.weightKg, plate.color);
                    let offset = 0;
                    for (let j = 0; j < idx; j += 1) {
                      offset += getPlateStyle(
                        expandedSidePlates[j].weightKg,
                        expandedSidePlates[j].color,
                      ).width + 2;
                    }
                    const x = 208 + offset;
                    const y = (76 - spec.height) / 2;
                    return (
                      <Rect
                        key={`r-${idx}-${plate.weightKg}`}
                        x={Math.min(272, x)}
                        y={y}
                        width={spec.width}
                        height={spec.height}
                        rx={2}
                        fill={spec.fill}
                      />
                    );
                  })}
                </Svg>

                <Text style={styles.summaryTitle}>{calculation.summaryText}</Text>
                <Text style={styles.summaryMeta}>
                  Totale reale: {calculation.achievedWeightKg} kg · Bilanciere {calculation.barbellWeightKg} kg
                  {calculation.status === 'APPROXIMATE'
                    ? ` · Scarto ${calculation.remainderKg > 0 ? '+' : ''}${calculation.remainderKg} kg`
                    : calculation.status === 'BELOW_BARBELL'
                      ? ' · Sotto peso bilanciere'
                      : ' · Carico esatto'}
                </Text>

                {calculation.platesPerSide.length > 0 && (
                  <View style={styles.badgesWrap}>
                    {calculation.platesPerSide.map((p) => {
                      const spec = getPlateStyle(p.weightKg, p.color);
                      return (
                        <View key={`badge-${p.weightKg}`} style={styles.plateBadge}>
                          <View style={[styles.plateDot, { backgroundColor: spec.fill }]} />
                          <Text style={styles.plateBadgeText}>
                            {p.count} × {p.weightKg} kg
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
            </View>

            {/* Barbell & Plates Inventory */}
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeaderRow}>
                <Text style={styles.sectionLabel}>Bilanciere & Dischi palestra</Text>
                {onSavePreferences && (
                  <TouchableOpacity
                    style={[styles.savePrefsBtn, savedFeedback && styles.savePrefsBtnSaved]}
                    onPress={handleSavePrefs}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.savePrefsBtnText}>
                      {savedFeedback ? 'Salvato ✓' : 'Salva default'}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>

              <View style={styles.presetsRow}>
                {BARBELL_PRESETS.map((preset) => {
                  const active = Math.abs(draftPrefs.barbellWeightKg - preset) < 0.01;
                  return (
                    <TouchableOpacity
                      key={preset}
                      style={[styles.chipBtn, active && styles.chipBtnActive]}
                      onPress={() => handleSelectBarbell(preset)}
                    >
                      <Text style={[styles.chipBtnText, active && styles.chipBtnTextActive]}>
                        {preset} kg
                      </Text>
                    </TouchableOpacity>
                  );
                })}
                <TextInput
                  style={styles.customBarInput}
                  value={barbellText}
                  onChangeText={handleBarbellInputChange}
                  keyboardType="decimal-pad"
                  placeholder="Custom"
                  placeholderTextColor={colors.textDim}
                />
              </View>

              <Text style={styles.subHint}>Dischi disponibili (tocca per attivare/disattivare)</Text>
              <View style={styles.platesGrid}>
                {STANDARD_METRIC_PLATES_KG.map((plateKg) => {
                  const enabled = draftPrefs.availablePlatesKg.includes(plateKg);
                  return (
                    <TouchableOpacity
                      key={`toggle-${plateKg}`}
                      style={[styles.chipBtn, enabled && styles.chipBtnActive]}
                      onPress={() => handleTogglePlate(plateKg)}
                    >
                      <Text style={[styles.chipBtnText, enabled && styles.chipBtnTextActive]}>
                        {plateKg} kg
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Warm-up Ramp Generator */}
            <View style={styles.sectionCard}>
              <Text style={styles.sectionLabel}>Rampa di Riscaldamento ({parsedTargetWeight} kg)</Text>
              {warmupSteps.length === 0 ? (
                <Text style={styles.subHint}>
                  Imposta un carico di lavoro superiore al peso del bilanciere ({draftPrefs.barbellWeightKg} kg) per generare la rampa.
                </Text>
              ) : (
                <>
                  {warmupSteps.map((step) => (
                    <View key={`wu-${step.orderIndex}`} style={styles.warmupRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.warmupTitle}>
                          {step.label} · {step.weightKg} kg × {step.reps} rip.
                        </Text>
                        <Text style={styles.warmupMeta}>
                          {step.platesSummary} · Rec. {step.restSeconds}s
                        </Text>
                      </View>
                      <View style={styles.warmupPctPill}>
                        <Text style={styles.warmupPctText}>{step.percentOfWorking}%</Text>
                      </View>
                    </View>
                  ))}

                  {onInsertWarmupSets && (
                    <TouchableOpacity
                      style={styles.btnInsertWarmup}
                      onPress={handleInsertWarmup}
                      activeOpacity={0.85}
                    >
                      <Text style={styles.btnInsertWarmupText}>
                        + Inserisci {warmupSteps.length} serie Warm-up nell’esercizio
                      </Text>
                    </TouchableOpacity>
                  )}
                </>
              )}
            </View>
          </ScrollView>
        </View>
      </View>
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
      paddingBottom: 26,
      maxHeight: '90%',
      borderTopWidth: 1,
      borderColor: colors.cardBorder,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 14,
    },
    title: {
      color: colors.text,
      fontSize: 18,
      fontWeight: '700',
    },
    subtitle: {
      color: colors.primary,
      fontSize: 13,
      fontWeight: '600',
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
      paddingBottom: 16,
    },
    sectionCard: {
      backgroundColor: colors.card,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 14,
    },
    sectionHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 10,
    },
    sectionLabel: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '700',
      marginBottom: 8,
    },
    weightStepperRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginBottom: 12,
    },
    stepPill: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    stepPillText: {
      color: colors.primary,
      fontSize: 14,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    weightInput: {
      flex: 1,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 12,
      paddingVertical: 9,
      textAlign: 'center',
      color: colors.text,
      fontSize: 18,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    diagramBox: {
      backgroundColor: colors.surface,
      borderRadius: 14,
      padding: 12,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
    },
    summaryTitle: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '700',
      textAlign: 'center',
      marginTop: 6,
    },
    summaryMeta: {
      color: colors.textMuted,
      fontSize: 12,
      textAlign: 'center',
      marginTop: 3,
    },
    badgesWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'center',
      gap: 6,
      marginTop: 10,
    },
    plateBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 4,
    },
    plateDot: {
      width: 9,
      height: 9,
      borderRadius: 4.5,
    },
    plateBadgeText: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
    },
    presetsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 8,
      marginBottom: 10,
    },
    platesGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 7,
      marginTop: 6,
    },
    chipBtn: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 10,
      paddingHorizontal: 11,
      paddingVertical: 7,
    },
    chipBtnActive: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    chipBtnText: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
    },
    chipBtnTextActive: {
      color: colors.primary,
      fontWeight: '700',
    },
    customBarInput: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 6,
      minWidth: 68,
      textAlign: 'center',
      color: colors.text,
      fontSize: 12,
      fontWeight: '700',
    },
    subHint: {
      color: colors.textMuted,
      fontSize: 12,
    },
    savePrefsBtn: {
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: colors.cardBorderGlow,
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 5,
    },
    savePrefsBtnSaved: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    savePrefsBtnText: {
      color: colors.primary,
      fontSize: 11,
      fontWeight: '700',
    },
    warmupRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 8,
      borderBottomWidth: 1,
      borderBottomColor: colors.surface,
    },
    warmupTitle: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
    },
    warmupMeta: {
      color: colors.textMuted,
      fontSize: 11,
      marginTop: 2,
    },
    warmupPctPill: {
      backgroundColor: colors.secondaryContainer,
      borderRadius: 999,
      paddingHorizontal: 9,
      paddingVertical: 4,
    },
    warmupPctText: {
      color: colors.secondary,
      fontSize: 11,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    btnInsertWarmup: {
      marginTop: 12,
      backgroundColor: colors.primary,
      borderRadius: 14,
      paddingVertical: 12,
      alignItems: 'center',
    },
    btnInsertWarmupText: {
      color: colors.onPrimary,
      fontSize: 13,
      fontWeight: '700',
    },
  });
