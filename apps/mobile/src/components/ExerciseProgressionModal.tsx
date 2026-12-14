import React, { useMemo, useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';
import type { OneRmFormula } from '@harukaizen/shared';
import { isDatabaseInitialized } from '../db/client';
import {
  getExerciseHistoryAndProgression,
  listExercisePersonalRecords,
  type ExerciseHistoryAndProgressionResult,
  type ExercisePersonalRecordItem,
} from '../db/repositories/workoutRepository';
import { ThemeColors, useThemeColors } from '../stores/themeStore';
import { hapticFeedback } from '../utils/haptics';

interface ExerciseProgressionModalProps {
  visible: boolean;
  onClose: () => void;
  initialExerciseId?: string | null;
  initialExerciseName?: string | null;
  initialRepsTarget?: string | null;
}

type ChartMetric = 'E1RM' | 'WEIGHT' | 'VOLUME';

const FORMULAS: { value: OneRmFormula; label: string }[] = [
  { value: 'EPLEY', label: 'Epley' },
  { value: 'BRZYCKI', label: 'Brzycki' },
  { value: 'AVERAGE', label: 'Media' },
];

const METRICS: { value: ChartMetric; label: string }[] = [
  { value: 'E1RM', label: '1RM Stimato' },
  { value: 'WEIGHT', label: 'Carico Max' },
  { value: 'VOLUME', label: 'Volume' },
];

export const ExerciseProgressionModal: React.FC<ExerciseProgressionModalProps> = ({
  visible,
  onClose,
  initialExerciseId,
  initialExerciseName,
  initialRepsTarget,
}) => {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      {visible ? (
        <ExerciseProgressionContent
          onClose={onClose}
          initialExerciseId={initialExerciseId}
          initialExerciseName={initialExerciseName}
          initialRepsTarget={initialRepsTarget}
        />
      ) : null}
    </Modal>
  );
};

const ExerciseProgressionContent: React.FC<Omit<ExerciseProgressionModalProps, 'visible'>> = ({
  onClose,
  initialExerciseId,
  initialExerciseName,
  initialRepsTarget,
}) => {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const records = useMemo<ExercisePersonalRecordItem[]>(() => {
    if (!isDatabaseInitialized()) return [];
    return listExercisePersonalRecords();
  }, []);

  const [formula, setFormula] = useState<OneRmFormula>('EPLEY');
  const [metric, setMetric] = useState<ChartMetric>('E1RM');
  const [selectedId, setSelectedId] = useState<string | null>(
    () => initialExerciseId ?? records[0]?.exerciseId ?? null,
  );
  const [selectedName, setSelectedName] = useState<string | null>(
    () => initialExerciseName ?? records[0]?.exerciseName ?? null,
  );

  const progression: ExerciseHistoryAndProgressionResult | null = useMemo(() => {
    if (!isDatabaseInitialized() || !selectedId) return null;
    try {
      return getExerciseHistoryAndProgression(selectedId, {
        exerciseName: selectedName,
        repsTarget: initialRepsTarget,
        formula,
        limit: 24,
      });
    } catch {
      return null;
    }
  }, [selectedId, selectedName, initialRepsTarget, formula]);

  const chartData = useMemo(() => {
    const points = progression?.points ?? [];
    if (points.length === 0) return null;

    const width = 300;
    const height = 132;
    const padX = 18;
    const padY = 18;
    const innerW = width - padX * 2;
    const innerH = height - padY * 2;

    const values = points.map((pt) => {
      if (metric === 'WEIGHT') return pt.maxWeightKg;
      if (metric === 'VOLUME') return pt.totalVolumeKg;
      return pt.estimated1RmKg;
    });

    const minV = Math.min(...values);
    const maxV = Math.max(...values);
    const span = maxV - minV;

    const coords = points.map((pt, idx) => {
      const val = values[idx];
      const x =
        points.length === 1
          ? width / 2
          : padX + (idx / (points.length - 1)) * innerW;
      const y =
        span < 0.01
          ? height / 2
          : padY + innerH - ((val - minV) / span) * innerH;
      const isPr =
        metric === 'WEIGHT'
          ? pt.isPrWeight
          : metric === 'VOLUME'
            ? pt.isPrVolume
            : pt.isPr1Rm;
      return { x, y, val, isPr, date: pt.date, logId: pt.logId };
    });

    const polylinePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
    return { width, height, coords, polylinePoints, minV, maxV };
  }, [progression, metric]);

  return (
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.headerRow}>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={styles.title}>Progressione & Record Personali</Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {progression?.exerciseName || selectedName || 'Storico locale SQLite'}
              </Text>
            </View>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose} activeOpacity={0.8}>
              <Text style={styles.closeBtnText}>Chiudi</Text>
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollBody}>
            {records.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.exerciseChipsRow}
              >
                {records.map((rec) => {
                  const active = rec.exerciseId === selectedId;
                  return (
                    <TouchableOpacity
                      key={rec.exerciseId}
                      style={[styles.chipBtn, active && styles.chipBtnActive]}
                      onPress={() => {
                        hapticFeedback.light();
                        setSelectedId(rec.exerciseId);
                        setSelectedName(rec.exerciseName);
                      }}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {rec.exerciseName}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}

            {/* Formula Selector */}
            <View style={styles.segmentRow}>
              {FORMULAS.map((f) => {
                const active = formula === f.value;
                return (
                  <TouchableOpacity
                    key={f.value}
                    style={[styles.segmentBtn, active && styles.segmentBtnActive]}
                    onPress={() => {
                      hapticFeedback.light();
                      setFormula(f.value);
                    }}
                  >
                    <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                      {f.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {!progression || progression.totalSessions === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>Nessuna sessione completata registrata</Text>
                <Text style={styles.emptyDesc}>
                  Completa almeno un allenamento per questo esercizio per calcolare 1RM stimato, trend e badge PR.
                </Text>
              </View>
            ) : (
              <>
                {/* All-Time PR KPIs */}
                <View style={styles.kpiRow}>
                  <View style={styles.kpiCard}>
                    <Text style={styles.kpiLabel}>1RM Stimato</Text>
                    <Text style={styles.kpiValue}>{progression.allTimeBest1RmKg} kg</Text>
                  </View>
                  <View style={styles.kpiCard}>
                    <Text style={styles.kpiLabel}>Carico Max</Text>
                    <Text style={styles.kpiValue}>{progression.allTimeBestWeightKg} kg</Text>
                  </View>
                  <View style={styles.kpiCard}>
                    <Text style={styles.kpiLabel}>Volume Top</Text>
                    <Text style={styles.kpiValue}>{progression.allTimeBestSessionVolumeKg} kg</Text>
                  </View>
                </View>

                {/* Overload Suggestion Card */}
                <View style={styles.overloadCard}>
                  <Text style={styles.overloadTitle}>
                    Prossimo step suggerito · {progression.overload.action.replaceAll('_', ' ')}
                  </Text>
                  <Text style={styles.overloadBody}>{progression.overload.rationale}</Text>
                </View>

                {/* Chart Card */}
                <View style={styles.sectionCard}>
                  <View style={styles.chartHeaderRow}>
                    <Text style={styles.sectionTitle}>Andamento ({progression.totalSessions} sedute)</Text>
                    {progression.trendDelta1RmPct !== null && (
                      <Text
                        style={[
                          styles.trendBadge,
                          progression.trendDelta1RmPct >= 0
                            ? styles.trendPositive
                            : styles.trendNegative,
                        ]}
                      >
                        {progression.trendDelta1RmPct >= 0 ? '+' : ''}
                        {progression.trendDelta1RmPct}%
                      </Text>
                    )}
                  </View>

                  <View style={styles.segmentRow}>
                    {METRICS.map((m) => {
                      const active = metric === m.value;
                      return (
                        <TouchableOpacity
                          key={m.value}
                          style={[styles.segmentBtn, active && styles.segmentBtnActive]}
                          onPress={() => {
                            hapticFeedback.light();
                            setMetric(m.value);
                          }}
                        >
                          <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                            {m.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  {chartData && (
                    <View style={styles.svgBox}>
                      <Svg width="100%" height={chartData.height} viewBox={`0 0 ${chartData.width} ${chartData.height}`}>
                        <Line
                          x1={18}
                          y1={chartData.height - 18}
                          x2={chartData.width - 18}
                          y2={chartData.height - 18}
                          stroke={colors.cardBorder}
                          strokeWidth={1}
                        />
                        {chartData.coords.length >= 2 && (
                          <Polyline
                            points={chartData.polylinePoints}
                            fill="none"
                            stroke={colors.primary}
                            strokeWidth={2.5}
                          />
                        )}
                        {chartData.coords.map((pt) => (
                          <Circle
                            key={pt.logId}
                            cx={pt.x}
                            cy={pt.y}
                            r={pt.isPr ? 5 : 3.5}
                            fill={pt.isPr ? colors.secondary : colors.primary}
                            stroke={colors.card}
                            strokeWidth={1.5}
                          />
                        ))}
                      </Svg>
                      <View style={styles.chartRangeRow}>
                        <Text style={styles.chartRangeText}>Min: {chartData.minV} kg</Text>
                        <Text style={styles.chartRangeText}>★ Punti ambra = PR</Text>
                        <Text style={styles.chartRangeText}>Max: {chartData.maxV} kg</Text>
                      </View>
                    </View>
                  )}
                </View>

                {/* Session History Breakdown */}
                <View style={styles.sectionCard}>
                  <Text style={styles.sectionTitle}>Ultime sessioni</Text>
                  {[...progression.points].reverse().slice(0, 8).map((pt) => (
                    <View key={pt.logId} style={styles.sessionRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.sessionTitle}>
                          {new Date(pt.date).toLocaleDateString('it-IT')} · {pt.dayNameSnapshot}
                        </Text>
                        <Text style={styles.sessionMeta}>
                          Max {pt.maxWeightKg} kg × {pt.bestSetReps} rip. · Vol {pt.totalVolumeKg} kg
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={styles.sessionE1rm}>{pt.estimated1RmKg} kg</Text>
                        {(pt.isPr1Rm || pt.isPrWeight || pt.isPrVolume) && (
                          <Text style={styles.sessionPrTag}>PR!</Text>
                        )}
                      </View>
                    </View>
                  ))}
                </View>
              </>
            )}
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
      marginBottom: 12,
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
    exerciseChipsRow: {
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
    chipText: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    chipTextActive: {
      color: colors.primary,
      fontWeight: '700',
    },
    segmentRow: {
      flexDirection: 'row',
      gap: 8,
    },
    segmentBtn: {
      flex: 1,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 12,
      paddingVertical: 8,
      alignItems: 'center',
    },
    segmentBtnActive: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    segmentText: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    segmentTextActive: {
      color: colors.primary,
      fontWeight: '700',
    },
    emptyCard: {
      backgroundColor: colors.card,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 20,
      alignItems: 'center',
    },
    emptyTitle: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '700',
      marginBottom: 6,
      textAlign: 'center',
    },
    emptyDesc: {
      color: colors.textMuted,
      fontSize: 13,
      textAlign: 'center',
      lineHeight: 19,
    },
    kpiRow: {
      flexDirection: 'row',
      gap: 8,
    },
    kpiCard: {
      flex: 1,
      backgroundColor: colors.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 12,
      alignItems: 'center',
    },
    kpiLabel: {
      color: colors.textMuted,
      fontSize: 11,
      fontWeight: '600',
      marginBottom: 4,
    },
    kpiValue: {
      color: colors.primary,
      fontSize: 15,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    overloadCard: {
      backgroundColor: colors.secondaryContainer,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 12,
    },
    overloadTitle: {
      color: colors.secondary,
      fontSize: 12,
      fontWeight: '700',
      marginBottom: 4,
    },
    overloadBody: {
      color: colors.text,
      fontSize: 12,
      lineHeight: 18,
    },
    sectionCard: {
      backgroundColor: colors.card,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 14,
      gap: 10,
    },
    chartHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    sectionTitle: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '700',
    },
    trendBadge: {
      fontSize: 12,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    trendPositive: {
      color: colors.primary,
    },
    trendNegative: {
      color: colors.danger,
    },
    svgBox: {
      backgroundColor: colors.surface,
      borderRadius: 14,
      padding: 10,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    chartRangeRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginTop: 4,
    },
    chartRangeText: {
      color: colors.textDim,
      fontSize: 10,
      fontWeight: '600',
    },
    sessionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 8,
      borderBottomWidth: 1,
      borderBottomColor: colors.surface,
    },
    sessionTitle: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '600',
    },
    sessionMeta: {
      color: colors.textMuted,
      fontSize: 11,
      marginTop: 2,
    },
    sessionE1rm: {
      color: colors.primary,
      fontSize: 13,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    sessionPrTag: {
      color: colors.secondary,
      fontSize: 10,
      fontWeight: '700',
      marginTop: 2,
    },
  });
