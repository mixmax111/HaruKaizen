import React, { useMemo, useRef, useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type ScrollViewInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ANATOMICAL_MUSCLE_LABELS_IT,
  AnatomicalMuscleGroup,
  LEGACY_MACRO_CATEGORIES,
  LEGACY_MACRO_LABELS_IT,
  MuscleVolumeStatus,
  calculateMuscleVolumeHeatmap,
  type LegacyMacroCategory,
  type MuscleVolumeHeatmapEntry,
  type MuscleVolumeHeatmapResult,
  type ThresholdResolutionSource,
} from '@harukaizen/shared';
import { isDatabaseInitialized } from '../../db/client';
import { getLocalMuscleVolumeHeatmap } from '../../db/repositories/muscleVolumeRepository';
import { useExperienceModeStore } from '../../stores/experienceModeStore';
import { ThemeColors, useThemeColors } from '../../stores/themeStore';
import { hapticFeedback } from '../../utils/haptics';
import {
  MuscleThresholdEditorModal,
  type MuscleThresholdPlanOption,
} from './MuscleThresholdEditorModal';

export interface MuscleVolumeHeatmapModalProps {
  visible: boolean;
  onClose: () => void;
  plans?: MuscleThresholdPlanOption[];
  initialMesocycleKey?: string;
}

type PeriodWeeks = 1 | 4;
type MacroFilter = 'ALL' | LegacyMacroCategory;

const SOURCE_LABELS_IT: Record<ThresholdResolutionSource, string> = {
  DEFAULT: 'Default',
  USER: 'Utente',
  MESOCYCLE: 'Mesociclo',
};

function formatSets(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 100) / 100;
  return String(rounded);
}

function loadLocalHeatmapSafe(
  weeks: PeriodWeeks,
  mesocycleKey: string,
): MuscleVolumeHeatmapResult {
  if (!isDatabaseInitialized()) {
    return calculateMuscleVolumeHeatmap({
      sessions: [],
      weeksDivisor: weeks,
    });
  }
  try {
    return getLocalMuscleVolumeHeatmap({
      weeks,
      mesocycleKey,
    });
  } catch {
    return calculateMuscleVolumeHeatmap({
      sessions: [],
      weeksDivisor: weeks,
    });
  }
}

interface StatusVisualConfig {
  badgeText: string;
  tileBg: string;
  tileBorder: string;
  isDashed: boolean;
  badgeBg: string;
  badgeTextColor: string;
  badgeBorder: string;
  barColor: string;
}

function getStatusVisuals(
  entry: MuscleVolumeHeatmapEntry,
  colors: ThemeColors,
): StatusVisualConfig {
  switch (entry.status) {
    case MuscleVolumeStatus.NO_DATA:
      return {
        badgeText: 'Nessun dato',
        tileBg: colors.surface,
        tileBorder: colors.outlineVariant,
        isDashed: true,
        badgeBg: colors.cardContainer,
        badgeTextColor: colors.textMuted,
        badgeBorder: colors.outlineVariant,
        barColor: colors.outlineVariant,
      };
    case MuscleVolumeStatus.BELOW_MEV:
      return {
        badgeText: entry.isZeroVolumeWithSessions
          ? '0 serie · Sotto MEV'
          : 'Sotto MEV',
        tileBg: entry.isZeroVolumeWithSessions
          ? colors.isDark
            ? '#1D2228'
            : '#F3F5F7'
          : colors.isDark
            ? 'rgba(223, 163, 102, 0.12)'
            : '#FDF7EE',
        tileBorder: colors.warning,
        isDashed: false,
        badgeBg: colors.isDark ? 'rgba(223, 163, 102, 0.2)' : '#FBEFD9',
        badgeTextColor: colors.warning,
        badgeBorder: colors.warning,
        barColor: colors.warning,
      };
    case MuscleVolumeStatus.OPTIMAL_MAV:
      return {
        badgeText: entry.inIdealMavRange ? 'Zona Ideale MAV' : 'Ottimale (MAV)',
        tileBg: entry.inIdealMavRange
          ? colors.isDark
            ? 'rgba(115, 168, 142, 0.18)'
            : '#ECF7F1'
          : colors.isDark
            ? 'rgba(115, 168, 142, 0.10)'
            : '#F5FAF7',
        tileBorder: entry.inIdealMavRange
          ? colors.primary
          : colors.cardBorderGlow,
        isDashed: false,
        badgeBg: colors.primarySoft,
        badgeTextColor: colors.primary,
        badgeBorder: entry.inIdealMavRange
          ? colors.primary
          : colors.cardBorderGlow,
        barColor: colors.primary,
      };
    case MuscleVolumeStatus.APPROACHING_MRV:
      return {
        badgeText: 'Vicino a MRV',
        tileBg: colors.secondaryContainer,
        tileBorder: colors.secondary,
        isDashed: false,
        badgeBg: colors.isDark ? 'rgba(217, 159, 123, 0.22)' : '#F9E6D8',
        badgeTextColor: colors.secondary,
        badgeBorder: colors.secondary,
        barColor: colors.secondary,
      };
    case MuscleVolumeStatus.OVER_MRV:
      return {
        badgeText: 'Oltre MRV',
        tileBg: colors.dangerSoft,
        tileBorder: colors.danger,
        isDashed: false,
        badgeBg: colors.isDark ? 'rgba(224, 122, 122, 0.22)' : '#FBE3E3',
        badgeTextColor: colors.danger,
        badgeBorder: colors.danger,
        barColor: colors.danger,
      };
  }
}

export const MuscleVolumeHeatmapModal: React.FC<
  MuscleVolumeHeatmapModalProps
> = ({ visible, onClose, plans = [], initialMesocycleKey = '' }) => {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      {visible ? (
        <MuscleVolumeHeatmapContent
          onClose={onClose}
          plans={plans}
          initialMesocycleKey={initialMesocycleKey}
        />
      ) : null}
    </Modal>
  );
};

const MuscleVolumeHeatmapContent: React.FC<
  Omit<MuscleVolumeHeatmapModalProps, 'visible'>
> = ({ onClose, plans = [], initialMesocycleKey = '' }) => {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const isAdvanced = useExperienceModeStore((state) => state.isAdvanced);
  const styles = useMemo(() => createStyles(colors), [colors]);

  const scrollViewRef = useRef<ScrollViewInstance | null>(null);

  const [weeks, setWeeks] = useState<PeriodWeeks>(1);
  const [macroFilter, setMacroFilter] = useState<MacroFilter>('ALL');
  const [selectedMesocycleKey, setSelectedMesocycleKey] = useState<string>(
    () => initialMesocycleKey.trim(),
  );
  const [selectedMuscle, setSelectedMuscle] =
    useState<AnatomicalMuscleGroup | null>(null);
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editorMuscle, setEditorMuscle] = useState<AnatomicalMuscleGroup>(
    AnatomicalMuscleGroup.CHEST,
  );
  const [refreshNonce, setRefreshNonce] = useState(0);

  const effectiveMesocycleKey = isAdvanced ? selectedMesocycleKey.trim() : '';

  const heatmapResult = useMemo<MuscleVolumeHeatmapResult>(() => {
    void refreshNonce;
    return loadLocalHeatmapSafe(weeks, effectiveMesocycleKey);
  }, [weeks, effectiveMesocycleKey, refreshNonce]);

  const macroEffectiveMap = useMemo(() => {
    const map = new Map<LegacyMacroCategory, number>();
    for (const item of heatmapResult.macroSummary) {
      map.set(item.macroCategory, item.effectiveSets);
    }
    return map;
  }, [heatmapResult.macroSummary]);

  const filteredMuscles = useMemo(() => {
    if (macroFilter === 'ALL') return heatmapResult.muscles;
    return heatmapResult.muscles.filter(
      (entry) => entry.legacyMacroCategory === macroFilter,
    );
  }, [heatmapResult.muscles, macroFilter]);

  const activeEntry = useMemo(() => {
    if (!selectedMuscle) return null;
    return (
      heatmapResult.muscles.find((m) => m.muscleGroup === selectedMuscle) ??
      null
    );
  }, [heatmapResult.muscles, selectedMuscle]);

  const openThresholdEditor = (targetMuscle?: AnatomicalMuscleGroup) => {
    hapticFeedback.light();
    setEditorMuscle(
      targetMuscle ?? selectedMuscle ?? AnatomicalMuscleGroup.CHEST,
    );
    setIsEditorOpen(true);
  };

  const handleTilePress = (muscle: AnatomicalMuscleGroup) => {
    hapticFeedback.light();
    setSelectedMuscle((prev) => {
      const next = prev === muscle ? null : muscle;
      if (next !== null) {
        scrollViewRef.current?.scrollTo({ y: 0, animated: true });
      }
      return next;
    });
  };

  const { periodStats } = heatmapResult;

  return (
    <View style={styles.backdrop}>
      <View
        testID="volume-heatmap-panel"
        style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 20) }]}
      >
        {/* Header */}
        <View style={styles.headerRow}>
          <View style={styles.headerTextWrap}>
            <Text style={styles.title}>Heatmap Volume Muscolare</Text>
            <Text style={styles.subtitle}>
              13 gruppi anatomici · 1.0x primario · 0.5x secondario
            </Text>
          </View>
          <TouchableOpacity
            testID="heatmap-close-btn"
            style={styles.closeBtn}
            onPress={onClose}
            activeOpacity={0.8}
          >
            <Text style={styles.closeBtnText}>Chiudi</Text>
          </TouchableOpacity>
        </View>

        {/* Controls Bar: Period Toggle + Edit Thresholds CTA */}
        <View style={styles.controlsRow}>
          <View style={styles.periodSegment}>
            <TouchableOpacity
              style={[
                styles.periodBtn,
                weeks === 1 && styles.periodBtnActive,
              ]}
              onPress={() => {
                hapticFeedback.light();
                setWeeks(1);
              }}
              activeOpacity={0.8}
            >
              <Text
                style={[
                  styles.periodBtnText,
                  weeks === 1 && styles.periodBtnTextActive,
                ]}
              >
                Settimana (7g)
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.periodBtn,
                weeks === 4 && styles.periodBtnActive,
              ]}
              onPress={() => {
                hapticFeedback.light();
                setWeeks(4);
              }}
              activeOpacity={0.8}
            >
              <Text
                style={[
                  styles.periodBtnText,
                  weeks === 4 && styles.periodBtnTextActive,
                ]}
              >
                Media 4 sett.
              </Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            testID="heatmap-edit-thresholds-btn"
            style={styles.editThresholdsBtn}
            onPress={() => openThresholdEditor()}
            activeOpacity={0.85}
          >
            <Text style={styles.editThresholdsBtnText}>Modifica Soglie</Text>
          </TouchableOpacity>
        </View>

        {/* Advanced Mesocycle Scope Selector */}
        {isAdvanced && plans.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.horizontalStrip}
            contentContainerStyle={styles.chipsRow}
          >
            <TouchableOpacity
              style={[
                styles.chipBtn,
                effectiveMesocycleKey === '' && styles.chipBtnActive,
              ]}
              onPress={() => {
                hapticFeedback.light();
                setSelectedMesocycleKey('');
              }}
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
                  onPress={() => {
                    hapticFeedback.light();
                    setSelectedMesocycleKey(plan.id);
                  }}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[styles.chipText, active && styles.chipTextActive]}
                  >
                    {plan.name}
                    {plan.isActive ? ' (Attiva)' : ''}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}

        {/* Legacy 6-Macro Filter Pills */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.horizontalStrip}
          contentContainerStyle={styles.chipsRow}
        >
          <TouchableOpacity
            style={[
              styles.chipBtn,
              macroFilter === 'ALL' && styles.chipBtnActive,
            ]}
            onPress={() => {
              hapticFeedback.light();
              setMacroFilter('ALL');
            }}
            activeOpacity={0.8}
          >
            <Text
              style={[
                styles.chipText,
                macroFilter === 'ALL' && styles.chipTextActive,
              ]}
            >
              Tutte (13)
            </Text>
          </TouchableOpacity>
          {LEGACY_MACRO_CATEGORIES.map((macro) => {
            const active = macroFilter === macro;
            const macroSets = macroEffectiveMap.get(macro);
            return (
              <TouchableOpacity
                key={macro}
                style={[styles.chipBtn, active && styles.chipBtnActive]}
                onPress={() => {
                  hapticFeedback.light();
                  setMacroFilter(macro);
                }}
                activeOpacity={0.8}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {LEGACY_MACRO_LABELS_IT[macro]}
                  {macroSets !== undefined ? ` (${formatSets(macroSets)})` : ''}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Period Stats Strip */}
        <View style={styles.statsRow}>
          <View style={styles.statPill}>
            <Text style={styles.statPillText}>
              {periodStats.totalSessions}{' '}
              {periodStats.totalSessions === 1 ? 'sessione' : 'sessioni'}
            </Text>
          </View>
          <View style={styles.statPill}>
            <Text style={styles.statPillText}>
              {periodStats.totalValidWorkingSets} serie valide
            </Text>
          </View>
          {periodStats.warmupSetsExcluded > 0 && (
            <View style={styles.statPill}>
              <Text style={styles.statPillText}>
                {periodStats.warmupSetsExcluded} warmup esclusi
              </Text>
            </View>
          )}
        </View>

        <ScrollView
          ref={scrollViewRef}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollBody}
        >
          {/* Breakdown Tooltip / Card (shown on muscle tap) */}
          {activeEntry && (
            <View
              testID="heatmap-breakdown-tooltip"
              style={styles.breakdownCard}
            >
              <View style={styles.breakdownHeader}>
                <View style={styles.breakdownTitleWrap}>
                  <Text style={styles.breakdownTitle}>
                    {activeEntry.labelIt ||
                      ANATOMICAL_MUSCLE_LABELS_IT[activeEntry.muscleGroup]}
                  </Text>
                  <View style={styles.breakdownMetaRow}>
                    <View style={styles.sourceBadge}>
                      <Text style={styles.sourceBadgeText}>
                        Soglie: {SOURCE_LABELS_IT[activeEntry.thresholdSource]}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.statusBadge,
                        {
                          backgroundColor: getStatusVisuals(activeEntry, colors)
                            .badgeBg,
                          borderColor: getStatusVisuals(activeEntry, colors)
                            .badgeBorder,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusBadgeText,
                          {
                            color: getStatusVisuals(activeEntry, colors)
                              .badgeTextColor,
                          },
                        ]}
                      >
                        {getStatusVisuals(activeEntry, colors).badgeText}
                      </Text>
                    </View>
                  </View>
                </View>

                <TouchableOpacity
                  style={styles.breakdownDismissBtn}
                  onPress={() => setSelectedMuscle(null)}
                  activeOpacity={0.8}
                >
                  <Text style={styles.breakdownDismissText}>Chiudi</Text>
                </TouchableOpacity>
              </View>

              {/* Metrics Row */}
              <View style={styles.breakdownMetricsGrid}>
                <View style={styles.metricBox}>
                  <Text style={styles.metricLabel}>
                    Effettive {weeks === 4 ? '(media)' : ''}
                  </Text>
                  <Text style={[styles.metricValue, { color: colors.primary }]}>
                    {formatSets(activeEntry.effectiveSets)}
                  </Text>
                </View>
                <View style={styles.metricBox}>
                  <Text style={styles.metricLabel}>Primario (1.0x)</Text>
                  <Text style={styles.metricValue}>
                    {formatSets(activeEntry.primarySets)}
                  </Text>
                </View>
                <View style={styles.metricBox}>
                  <Text style={styles.metricLabel}>Secondario (0.5x)</Text>
                  <Text style={styles.metricValue}>
                    {formatSets(activeEntry.secondarySets)}
                  </Text>
                </View>
                <View style={styles.metricBox}>
                  <Text style={styles.metricLabel}>MEV / MAV / MRV</Text>
                  <Text style={styles.metricValueSmall}>
                    {activeEntry.thresholds.mev} /{' '}
                    {activeEntry.thresholds.mavMin}–
                    {activeEntry.thresholds.mavMax} /{' '}
                    {activeEntry.thresholds.mrv}
                  </Text>
                </View>
              </View>

              {/* Per-exercise breakdown */}
              <View style={styles.breakdownExercisesWrap}>
                <Text style={styles.breakdownSectionTitle}>
                  Contributo per esercizio
                </Text>
                {activeEntry.breakdown.length === 0 ? (
                  <Text style={styles.breakdownEmptyText}>
                    {activeEntry.status === MuscleVolumeStatus.NO_DATA
                      ? 'Nessun dato registrato nel periodo selezionato.'
                      : 'Nessun esercizio contribuente a questo muscolo nel periodo.'}
                  </Text>
                ) : (
                  activeEntry.breakdown.map((item, idx) => (
                    <View
                      key={`${item.exerciseId ?? item.exerciseName}-${item.role}-${idx}`}
                      style={styles.breakdownRow}
                    >
                      <View style={styles.breakdownRowLeft}>
                        <View
                          style={[
                            styles.rolePill,
                            item.role === 'PRIMARY'
                              ? styles.rolePillPrimary
                              : styles.rolePillSecondary,
                          ]}
                        >
                          <Text
                            style={[
                              styles.rolePillText,
                              item.role === 'PRIMARY'
                                ? styles.rolePillTextPrimary
                                : styles.rolePillTextSecondary,
                            ]}
                          >
                            {item.role === 'PRIMARY'
                              ? 'Primario 1.0x'
                              : 'Secondario 0.5x'}
                          </Text>
                        </View>
                        <Text
                          style={styles.breakdownExerciseName}
                          numberOfLines={1}
                        >
                          {item.exerciseName}
                        </Text>
                      </View>
                      <Text style={styles.breakdownContribution}>
                        {formatSets(item.rawSets)} serie · +
                        {formatSets(item.contribution)}
                      </Text>
                    </View>
                  ))
                )}
              </View>

              <TouchableOpacity
                style={styles.breakdownEditCta}
                onPress={() => openThresholdEditor(activeEntry.muscleGroup)}
                activeOpacity={0.85}
              >
                <Text style={styles.breakdownEditCtaText}>
                  Personalizza soglie per{' '}
                  {activeEntry.labelIt ||
                    ANATOMICAL_MUSCLE_LABELS_IT[activeEntry.muscleGroup]}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* 13-Muscle Grid */}
          <View style={styles.muscleGrid}>
            {filteredMuscles.map((entry) => {
              const visuals = getStatusVisuals(entry, colors);
              const isSelected = selectedMuscle === entry.muscleGroup;
              const maxScale = Math.max(1, entry.thresholds.mrv * 1.15);
              const fillPct = Math.min(
                100,
                Math.max(0, (entry.effectiveSets / maxScale) * 100),
              );
              const mevPct = Math.min(
                100,
                Math.max(0, (entry.thresholds.mev / maxScale) * 100),
              );
              const mrvPct = Math.min(
                100,
                Math.max(0, (entry.thresholds.mrv / maxScale) * 100),
              );

              return (
                <TouchableOpacity
                  key={entry.muscleGroup}
                  testID={`heatmap-muscle-${entry.muscleGroup}`}
                  style={[
                    styles.muscleTile,
                    {
                      backgroundColor: visuals.tileBg,
                      borderColor: isSelected
                        ? colors.primary
                        : visuals.tileBorder,
                      borderStyle: visuals.isDashed ? 'dashed' : 'solid',
                      borderWidth: isSelected ? 2 : 1,
                    },
                  ]}
                  onPress={() => handleTilePress(entry.muscleGroup)}
                  activeOpacity={0.82}
                >
                  <View style={styles.tileTopRow}>
                    <View style={styles.tileNameWrap}>
                      <Text style={styles.tileName} numberOfLines={1}>
                        {entry.labelIt ||
                          ANATOMICAL_MUSCLE_LABELS_IT[entry.muscleGroup]}
                      </Text>
                      <Text style={styles.tileMacro}>
                        {LEGACY_MACRO_LABELS_IT[entry.legacyMacroCategory]}
                      </Text>
                    </View>
                  </View>

                  <View
                    testID={`heatmap-status-${entry.muscleGroup}`}
                    style={[
                      styles.statusBadge,
                      {
                        backgroundColor: visuals.badgeBg,
                        borderColor: visuals.badgeBorder,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusBadgeText,
                        { color: visuals.badgeTextColor },
                      ]}
                      numberOfLines={1}
                    >
                      {entry.status === MuscleVolumeStatus.OPTIMAL_MAV &&
                      entry.inIdealMavRange
                        ? '★ '
                        : ''}
                      {visuals.badgeText}
                    </Text>
                  </View>

                  <View style={styles.tileSetsRow}>
                    <Text style={styles.tileSetsValue}>
                      {entry.status === MuscleVolumeStatus.NO_DATA
                        ? '—'
                        : `${formatSets(entry.effectiveSets)} serie`}
                    </Text>
                    <Text style={styles.tileThresholdText}>
                      {entry.thresholds.mev}–{entry.thresholds.mrv}
                    </Text>
                  </View>

                  {/* Volume Progress Bar with MEV & MRV markers */}
                  <View style={styles.progressTrack}>
                    <View
                      style={[
                        styles.progressFill,
                        {
                          width: `${fillPct}%`,
                          backgroundColor: visuals.barColor,
                        },
                      ]}
                    />
                    <View
                      style={[styles.markerMev, { left: `${mevPct}%` }]}
                    />
                    <View
                      style={[styles.markerMrv, { left: `${mrvPct}%` }]}
                    />
                  </View>

                  <Text style={styles.tileFractionText} numberOfLines={1}>
                    1.0x: {formatSets(entry.primarySets)} · 0.5x:{' '}
                    {formatSets(entry.secondarySets)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Soft & Zen Legend */}
          <View style={styles.legendCard}>
            <Text style={styles.legendHint}>
              Tocca un gruppo muscolare per il dettaglio per esercizio
            </Text>
            <View style={styles.legendRow}>
              <View style={styles.legendItem}>
                <View
                  style={[
                    styles.legendDot,
                    { backgroundColor: colors.outlineVariant },
                  ]}
                />
                <Text style={styles.legendText}>Nessun dato</Text>
              </View>
              <View style={styles.legendItem}>
                <View
                  style={[styles.legendDot, { backgroundColor: colors.warning }]}
                />
                <Text style={styles.legendText}>Sotto MEV</Text>
              </View>
              <View style={styles.legendItem}>
                <View
                  style={[styles.legendDot, { backgroundColor: colors.primary }]}
                />
                <Text style={styles.legendText}>Ottimale / MAV</Text>
              </View>
              <View style={styles.legendItem}>
                <View
                  style={[
                    styles.legendDot,
                    { backgroundColor: colors.secondary },
                  ]}
                />
                <Text style={styles.legendText}>Vicino MRV</Text>
              </View>
              <View style={styles.legendItem}>
                <View
                  style={[styles.legendDot, { backgroundColor: colors.danger }]}
                />
                <Text style={styles.legendText}>Oltre MRV</Text>
              </View>
            </View>
          </View>
        </ScrollView>

        <MuscleThresholdEditorModal
          visible={isEditorOpen}
          muscleGroup={editorMuscle}
          mesocycleKey={effectiveMesocycleKey}
          plans={plans}
          onClose={() => setIsEditorOpen(false)}
          onSaved={() => setRefreshNonce((n) => n + 1)}
        />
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
      paddingHorizontal: 16,
      maxHeight: '94%',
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
      paddingRight: 10,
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
    controlsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 10,
    },
    periodSegment: {
      flex: 1,
      flexDirection: 'row',
      backgroundColor: colors.surface,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 3,
      gap: 4,
    },
    periodBtn: {
      flex: 1,
      borderRadius: 9,
      paddingVertical: 7,
      alignItems: 'center',
    },
    periodBtnActive: {
      backgroundColor: colors.card,
    },
    periodBtnText: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    periodBtnTextActive: {
      color: colors.primary,
      fontWeight: '700',
    },
    editThresholdsBtn: {
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: colors.primary,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 9,
    },
    editThresholdsBtnText: {
      color: colors.primary,
      fontSize: 12,
      fontWeight: '700',
    },
    horizontalStrip: {
      flexGrow: 0,
      marginBottom: 8,
    },
    chipsRow: {
      flexDirection: 'row',
      gap: 6,
      paddingVertical: 2,
    },
    chipBtn: {
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 999,
      paddingHorizontal: 11,
      paddingVertical: 6,
    },
    chipBtnActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    chipText: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    chipTextActive: {
      color: colors.onPrimary,
      fontWeight: '700',
    },
    statsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
      marginBottom: 10,
    },
    statPill: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 4,
    },
    statPillText: {
      color: colors.textMuted,
      fontSize: 11,
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
    },
    scrollBody: {
      gap: 12,
      paddingBottom: 16,
    },
    breakdownCard: {
      backgroundColor: colors.card,
      borderRadius: 18,
      borderWidth: 1.5,
      borderColor: colors.primary,
      padding: 14,
      gap: 10,
    },
    breakdownHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      gap: 8,
    },
    breakdownTitleWrap: {
      flex: 1,
      gap: 6,
    },
    breakdownTitle: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '700',
    },
    breakdownMetaRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
    },
    sourceBadge: {
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: colors.cardBorderGlow,
      borderRadius: 999,
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
    sourceBadgeText: {
      color: colors.primary,
      fontSize: 10,
      fontWeight: '700',
    },
    breakdownDismissBtn: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    breakdownDismissText: {
      color: colors.textMuted,
      fontSize: 11,
      fontWeight: '600',
    },
    breakdownMetricsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    metricBox: {
      width: '48%',
      flexGrow: 1,
      backgroundColor: colors.surface,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 9,
      gap: 2,
    },
    metricLabel: {
      color: colors.textMuted,
      fontSize: 10,
      fontWeight: '600',
    },
    metricValue: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    metricValueSmall: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    breakdownExercisesWrap: {
      gap: 6,
    },
    breakdownSectionTitle: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '700',
    },
    breakdownEmptyText: {
      color: colors.textMuted,
      fontSize: 12,
      fontStyle: 'italic',
    },
    breakdownRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      backgroundColor: colors.surface,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 10,
      paddingVertical: 8,
    },
    breakdownRowLeft: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minWidth: 0,
    },
    rolePill: {
      borderRadius: 999,
      borderWidth: 1,
      paddingHorizontal: 7,
      paddingVertical: 2,
    },
    rolePillPrimary: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.cardBorderGlow,
    },
    rolePillSecondary: {
      backgroundColor: colors.secondaryContainer,
      borderColor: colors.secondary,
    },
    rolePillText: {
      fontSize: 10,
      fontWeight: '700',
    },
    rolePillTextPrimary: {
      color: colors.primary,
    },
    rolePillTextSecondary: {
      color: colors.secondary,
    },
    breakdownExerciseName: {
      flex: 1,
      color: colors.text,
      fontSize: 12,
      fontWeight: '600',
    },
    breakdownContribution: {
      color: colors.textMuted,
      fontSize: 11,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    breakdownEditCta: {
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: colors.cardBorderGlow,
      borderRadius: 12,
      paddingVertical: 9,
      paddingHorizontal: 12,
      alignItems: 'center',
    },
    breakdownEditCtaText: {
      color: colors.primary,
      fontSize: 12,
      fontWeight: '700',
    },
    muscleGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    muscleTile: {
      width: '48%',
      flexGrow: 1,
      borderRadius: 16,
      padding: 11,
      gap: 7,
    },
    tileTopRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
    },
    tileNameWrap: {
      flex: 1,
    },
    tileName: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '700',
    },
    tileMacro: {
      color: colors.textMuted,
      fontSize: 10,
      fontWeight: '600',
      marginTop: 1,
    },
    statusBadge: {
      alignSelf: 'flex-start',
      borderRadius: 999,
      borderWidth: 1,
      paddingHorizontal: 8,
      paddingVertical: 3,
    },
    statusBadgeText: {
      fontSize: 10,
      fontWeight: '700',
    },
    tileSetsRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: 4,
    },
    tileSetsValue: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    tileThresholdText: {
      color: colors.textMuted,
      fontSize: 10,
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
    },
    progressTrack: {
      height: 6,
      borderRadius: 999,
      backgroundColor: colors.cardContainer,
      overflow: 'hidden',
      position: 'relative',
    },
    progressFill: {
      height: '100%',
      borderRadius: 999,
    },
    markerMev: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      width: 2,
      backgroundColor: colors.textMuted,
      opacity: 0.45,
    },
    markerMrv: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      width: 2,
      backgroundColor: colors.danger,
      opacity: 0.65,
    },
    tileFractionText: {
      color: colors.textMuted,
      fontSize: 10,
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
    },
    legendCard: {
      backgroundColor: colors.card,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 11,
      gap: 8,
    },
    legendHint: {
      color: colors.textMuted,
      fontSize: 11,
      fontWeight: '600',
    },
    legendRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
    },
    legendItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    legendDot: {
      width: 8,
      height: 8,
      borderRadius: 999,
    },
    legendText: {
      color: colors.textMuted,
      fontSize: 11,
    },
  });
