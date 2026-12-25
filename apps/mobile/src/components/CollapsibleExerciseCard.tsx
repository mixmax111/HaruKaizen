import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import {
  calculateEstimated1RM,
  type GhostAndOverloadResult,
} from '@harukaizen/shared';
import { hapticFeedback } from '../utils/haptics';
import { LocalWorkoutExercise } from '../types/sync';
import { ThemeColors, useThemeColors } from '../stores/themeStore';

interface ExerciseCardProps {
  exercise: LocalWorkoutExercise;
  exerciseIndex: number;
  isAdvanced?: boolean;
  blockLabel?: string | null;
  blockSlotLabel?: string | null;
  focusedSetId?: string | null;
  canMergeWithNext?: boolean;
  canMoveDown?: boolean;
  ghostInfo?: GhostAndOverloadResult | null;
  onMergeWithNext?: (exerciseIndex: number) => void;
  onRemoveFromBlock?: (exerciseIndex: number) => void;
  onToggleSkip?: (exerciseIndex: number) => void;
  onMoveUp?: (exerciseIndex: number) => void;
  onMoveDown?: (exerciseIndex: number) => void;
  onToggleAutoAdvance?: (blockId: string) => void;
  onAdjustRoundRest?: (blockId: string, delta: number) => void;
  onAdjustIntraRest?: (blockId: string, delta: number) => void;
  onOpenPlateCalculator?: (exerciseIndex: number, suggestedWeightKg?: number) => void;
  onOpenProgression?: (exerciseIndex: number) => void;
  onApplyOverload?: (exerciseIndex: number, weightKg: number, reps: number) => void;
  onPrefillGhost?: (exerciseIndex: number) => void;
  onToggleSet: (exerciseIndex: number, setIndex: number) => void;
  onUpdateWeight: (exerciseIndex: number, setIndex: number, delta: number) => void;
  onUpdateReps: (exerciseIndex: number, setIndex: number, delta: number) => void;
  onUpdateSetType?: (exerciseIndex: number, setIndex: number) => void;
  onUpdateRpe?: (exerciseIndex: number, setIndex: number, delta: number) => void;
  onAddSet: (exerciseIndex: number) => void;
}

const SET_TYPE_LABELS: Record<string, string> = {
  WORKING: 'W',
  WARMUP: 'WU',
  DROPSET: 'D',
  FAILURE: 'F',
};

function CheckMarkIcon({ color, size = 14 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M5.5 12.5L10 17L18.5 7.5"
        stroke={color}
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function ChevronDownIcon({ color, size = 16 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M6.5 9.5L12 15L17.5 9.5"
        stroke={color}
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export const CollapsibleExerciseCard: React.FC<ExerciseCardProps> = ({
  exercise,
  exerciseIndex,
  isAdvanced = false,
  blockLabel = null,
  blockSlotLabel = null,
  focusedSetId = null,
  canMergeWithNext = false,
  canMoveDown = false,
  ghostInfo = null,
  onMergeWithNext,
  onRemoveFromBlock,
  onToggleSkip,
  onMoveUp,
  onMoveDown,
  onToggleAutoAdvance,
  onAdjustRoundRest,
  onAdjustIntraRest,
  onOpenPlateCalculator,
  onOpenProgression,
  onApplyOverload,
  onPrefillGhost,
  onToggleSet,
  onUpdateWeight,
  onUpdateReps,
  onUpdateSetType,
  onUpdateRpe,
  onAddSet,
}) => {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const allCompleted = exercise.sets.length > 0 && exercise.sets.every((s) => s.completed);
  const [isManuallyExpanded, setIsManuallyExpanded] = useState<boolean>(false);
  const isCollapsed = allCompleted && !isManuallyExpanded;

  const workingSetsForPlateHint = exercise.sets.find(
    (s) => (s.setType || 'WORKING') !== 'WARMUP' && s.weightKg > 0,
  );
  const defaultPlateWeight = workingSetsForPlateHint?.weightKg ?? exercise.sets[0]?.weightKg ?? 60;

  const isBlockMember = Boolean(blockSlotLabel && exercise.blockId);

  if (isCollapsed) {
    return (
      <TouchableOpacity
        testID={`exercise-card-${exerciseIndex}`}
        style={[
          styles.cardCollapsed,
          isBlockMember && styles.cardInBlock,
          exercise.isSkipped && styles.cardSkipped,
        ]}
        activeOpacity={0.75}
        onPress={() => {
          hapticFeedback.light();
          setIsManuallyExpanded(true);
        }}
      >
        <View style={styles.collapsedHeader}>
          <View style={styles.checkBadge}>
            <CheckMarkIcon color={colors.primary} size={14} />
          </View>
          <View style={{ flex: 1, marginLeft: 12 }}>
            <View style={styles.headerTitleRow}>
              {isBlockMember && blockSlotLabel ? (
                <View testID={`superset-badge-${blockSlotLabel}`} style={styles.slotBadge}>
                  <Text style={styles.slotBadgeText}>{blockSlotLabel}</Text>
                </View>
              ) : null}
              <Text style={styles.exerciseNameCollapsed}>{exercise.exerciseName}</Text>
            </View>
            <Text style={styles.exerciseSummaryText}>
              {exercise.sets.length} serie completate · Tocca per espandere
            </Text>
          </View>
          <ChevronDownIcon color={colors.textDim} size={18} />
        </View>
      </TouchableOpacity>
    );
  }

  return (
    <View
      testID={`exercise-card-${exerciseIndex}`}
      style={[
        styles.card,
        allCompleted && styles.cardAllDone,
        isBlockMember && styles.cardInBlock,
        exercise.isSkipped && styles.cardSkipped,
      ]}
    >
      <TouchableOpacity
        style={styles.cardHeaderTouch}
        activeOpacity={0.8}
        onPress={() => {
          if (allCompleted) {
            hapticFeedback.light();
            setIsManuallyExpanded(false);
          }
        }}
      >
        <View style={{ flex: 1, paddingRight: 8 }}>
          <View style={styles.headerTitleRow}>
            {isBlockMember && blockSlotLabel ? (
              <View testID={`superset-badge-${blockSlotLabel}`} style={styles.slotBadge}>
                <Text style={styles.slotBadgeText}>{blockSlotLabel}</Text>
              </View>
            ) : null}
            <Text style={styles.exerciseName}>{exercise.exerciseName}</Text>
            {exercise.isSkipped ? (
              <View style={styles.skippedTag}>
                <Text style={styles.skippedTagText}>Saltato</Text>
              </View>
            ) : null}
          </View>
          {exercise.notes ? <Text style={styles.exerciseNotes}>{exercise.notes}</Text> : null}
        </View>
        {allCompleted && (
          <View style={styles.allDoneTag}>
            <Text style={styles.allDoneTagText}>Completato</Text>
          </View>
        )}
      </TouchableOpacity>

      {(onOpenPlateCalculator ||
        onOpenProgression ||
        onMergeWithNext ||
        onRemoveFromBlock ||
        onToggleSkip) && (
        <View style={styles.toolsRow}>
          {isBlockMember && onRemoveFromBlock ? (
            <TouchableOpacity
              style={styles.toolPill}
              onPress={() => {
                hapticFeedback.light();
                onRemoveFromBlock(exerciseIndex);
              }}
              activeOpacity={0.8}
            >
              <Text style={styles.toolPillText}>Separa</Text>
            </TouchableOpacity>
          ) : canMergeWithNext && onMergeWithNext ? (
            <TouchableOpacity
              testID={
                exerciseIndex === 0
                  ? 'workout-merge-superset-btn'
                  : `workout-merge-superset-btn-${exerciseIndex}`
              }
              style={styles.toolPill}
              onPress={() => {
                hapticFeedback.light();
                onMergeWithNext(exerciseIndex);
              }}
              activeOpacity={0.8}
            >
              <Text style={styles.toolPillText}>+ Superset</Text>
            </TouchableOpacity>
          ) : null}
          {onToggleSkip && (
            <TouchableOpacity
              style={styles.toolPill}
              onPress={() => {
                hapticFeedback.light();
                onToggleSkip(exerciseIndex);
              }}
              activeOpacity={0.8}
            >
              <Text style={styles.toolPillText}>{exercise.isSkipped ? 'Riprendi' : 'Salta'}</Text>
            </TouchableOpacity>
          )}
          {isAdvanced && onMoveUp && exerciseIndex > 0 && (
            <TouchableOpacity
              style={styles.toolPill}
              onPress={() => onMoveUp(exerciseIndex)}
              activeOpacity={0.8}
            >
              <Text style={styles.toolPillText}>↑</Text>
            </TouchableOpacity>
          )}
          {isAdvanced && onMoveDown && canMoveDown && (
            <TouchableOpacity
              style={styles.toolPill}
              onPress={() => onMoveDown(exerciseIndex)}
              activeOpacity={0.8}
            >
              <Text style={styles.toolPillText}>↓</Text>
            </TouchableOpacity>
          )}
          {onOpenPlateCalculator && (
            <TouchableOpacity
              style={styles.toolPill}
              onPress={() => {
                hapticFeedback.light();
                onOpenPlateCalculator(exerciseIndex, defaultPlateWeight);
              }}
              activeOpacity={0.8}
            >
              <Text style={styles.toolPillText}>Dischi & Warm-up</Text>
            </TouchableOpacity>
          )}
          {onOpenProgression && (
            <TouchableOpacity
              style={styles.toolPill}
              onPress={() => {
                hapticFeedback.light();
                onOpenProgression(exerciseIndex);
              }}
              activeOpacity={0.8}
            >
              <Text style={styles.toolPillText}>
                1RM / PR
                {ghostInfo && ghostInfo.personalRecords.best1RmKg > 0
                  ? ` (${ghostInfo.personalRecords.best1RmKg} kg)`
                  : ''}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {isBlockMember && exercise.blockId && (
        <View style={styles.blockControlsBar}>
          <Text style={styles.blockControlChipText}>
            {exercise.blockType === 'CIRCUIT' ? 'Circuito' : 'Superset'} {blockLabel ?? ''} · Giro{' '}
            {exercise.roundRestSeconds ?? 90}s
          </Text>
          {onAdjustRoundRest && (
            <>
              <TouchableOpacity
                style={styles.blockControlChip}
                onPress={() => onAdjustRoundRest(exercise.blockId!, -15)}
              >
                <Text style={styles.blockControlChipText}>-15s</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.blockControlChip}
                onPress={() => onAdjustRoundRest(exercise.blockId!, 15)}
              >
                <Text style={styles.blockControlChipText}>+15s</Text>
              </TouchableOpacity>
            </>
          )}
          {isAdvanced && onAdjustIntraRest && (
            <TouchableOpacity
              style={styles.blockControlChip}
              onPress={() => onAdjustIntraRest(exercise.blockId!, 5)}
            >
              <Text style={styles.blockControlChipText}>
                Intra {exercise.intraBlockRestSeconds ?? 0}s +5s
              </Text>
            </TouchableOpacity>
          )}
          {isAdvanced && onToggleAutoAdvance && (
            <TouchableOpacity
              testID={
                blockSlotLabel && blockSlotLabel.endsWith('1')
                  ? 'superset-auto-advance-toggle'
                  : undefined
              }
              style={[
                styles.blockControlChip,
                (exercise.autoAdvanceEnabled ?? true) && styles.blockControlChipActive,
              ]}
              onPress={() => onToggleAutoAdvance(exercise.blockId!)}
            >
              <Text
                style={[
                  styles.blockControlChipText,
                  (exercise.autoAdvanceEnabled ?? true) && styles.blockControlChipTextActive,
                ]}
              >
                Auto-avanza: {(exercise.autoAdvanceEnabled ?? true) ? 'ON' : 'OFF'}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {ghostInfo && ghostInfo.hasHistory && ghostInfo.ghostSets.length > 0 && (
        <View style={styles.ghostBanner}>
          <View style={{ flex: 1, paddingRight: 8 }}>
            <Text style={styles.ghostTitle}>
              Ghost ({ghostInfo.lastSessionDate ? new Date(ghostInfo.lastSessionDate).toLocaleDateString('it-IT') : 'ultima seduta'})
            </Text>
            <Text style={styles.ghostText} numberOfLines={1}>
              {ghostInfo.ghostSets
                .slice(0, 4)
                .map((g) => `${g.weightKg}×${g.repsCompleted}`)
                .join(' · ')}
            </Text>
          </View>
          {onPrefillGhost && (
            <TouchableOpacity
              style={styles.ghostActionBtn}
              onPress={() => {
                hapticFeedback.light();
                onPrefillGhost(exerciseIndex);
              }}
              activeOpacity={0.8}
            >
              <Text style={styles.ghostActionText}>Copia Ghost</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {ghostInfo && ghostInfo.overload && ghostInfo.overload.action !== 'ESTABLISH_BASELINE' && (
        <View style={styles.overloadBanner}>
          <View style={{ flex: 1, paddingRight: 8 }}>
            <Text style={styles.overloadTitle}>
              {ghostInfo.overload.action === 'INCREASE_WEIGHT'
                ? 'Progressive Overload: +Carico'
                : ghostInfo.overload.action === 'ADD_REP'
                  ? 'Progressive Overload: +Rip.'
                  : 'Consolida carico'}
            </Text>
            <Text style={styles.overloadText}>{ghostInfo.overload.rationale}</Text>
          </View>
          {onApplyOverload &&
            ghostInfo.overload.recommendedWeightKg !== null &&
            ghostInfo.overload.recommendedReps !== null && (
              <TouchableOpacity
                style={styles.overloadApplyBtn}
                onPress={() => {
                  hapticFeedback.light();
                  onApplyOverload(
                    exerciseIndex,
                    ghostInfo.overload.recommendedWeightKg!,
                    ghostInfo.overload.recommendedReps!,
                  );
                }}
                activeOpacity={0.8}
              >
                <Text style={styles.overloadApplyText}>Applica</Text>
              </TouchableOpacity>
            )}
        </View>
      )}

      {/* Intestazione Serie */}
      <View style={styles.setsHeaderRow}>
        <Text style={[styles.setColHeader, { flex: 0.55 }]}>Serie</Text>
        {isAdvanced && (
          <Text style={[styles.setColHeader, { flex: 0.8, textAlign: 'center' }]}>Tipo</Text>
        )}
        <Text style={[styles.setColHeader, { flex: 1.65, textAlign: 'center' }]}>Kg</Text>
        <Text style={[styles.setColHeader, { flex: 1.45, textAlign: 'center' }]}>Rip.</Text>
        {isAdvanced && (
          <Text style={[styles.setColHeader, { flex: 1.05, textAlign: 'center' }]}>RPE</Text>
        )}
        <Text style={[styles.setColHeader, { flex: 0.85, textAlign: 'center' }]}>Esito</Text>
      </View>

      {exercise.sets.map((set, sIdx) => {
        const typeKey = set.setType || 'WORKING';
        const typeLabel = SET_TYPE_LABELS[typeKey] || 'W';
        const rpeVal = set.rpe || 8;
        const matchingGhost = ghostInfo?.ghostSets[sIdx];
        const isWorkingSet = typeKey !== 'WARMUP';
        const bestWeight = ghostInfo?.personalRecords?.bestWeightKg ?? 0;
        const best1Rm = ghostInfo?.personalRecords?.best1RmKg ?? 0;
        const setE1rm =
          isWorkingSet && set.weightKg > 0 && set.repsCompleted > 0
            ? calculateEstimated1RM(set.weightKg, set.repsCompleted, 'EPLEY').estimated1RmKg
            : 0;
        const isLivePr =
          isWorkingSet &&
          set.weightKg > 0 &&
          set.repsCompleted > 0 &&
          ((bestWeight > 0 && set.weightKg > bestWeight) ||
            (best1Rm > 0 && setE1rm > best1Rm));

        const isFocusedSet = !set.completed && focusedSetId === set.id;

        return (
          <View
            key={set.id}
            style={[
              styles.setRowWrapper,
              set.completed && styles.setRowCompleted,
              isFocusedSet && styles.setRowFocused,
            ]}
          >
            <View style={styles.setRow}>
              {/* Col 1: Set Number + PR / Focus badge */}
              <View style={{ flex: 0.55, alignItems: 'flex-start' }}>
                <Text style={styles.setNumber}>{set.setNumber}</Text>
                {isFocusedSet && (
                  <View testID="set-row-active-indicator" style={styles.focusPill}>
                    <Text style={styles.focusPillText}>NEXT</Text>
                  </View>
                )}
                {isLivePr && (
                  <View style={styles.prPill}>
                    <Text style={styles.prPillText}>PR!</Text>
                  </View>
                )}
              </View>

              {/* Col 2: Set Type Button (W / WU / D / F) */}
              {isAdvanced && (
                <View style={{ flex: 0.8, alignItems: 'center' }}>
                  <TouchableOpacity
                    style={[
                      styles.typeBtn,
                      typeLabel === 'WU' && styles.typeBtnWarmup,
                      typeLabel === 'F' && styles.typeBtnFailure,
                      typeLabel === 'D' && styles.typeBtnDropset,
                    ]}
                    onPress={() => onUpdateSetType && onUpdateSetType(exerciseIndex, sIdx)}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={[
                        styles.typeBtnText,
                        typeLabel === 'WU' && styles.typeBtnTextWarmup,
                        typeLabel === 'F' && styles.typeBtnTextFailure,
                        typeLabel === 'D' && styles.typeBtnTextDropset,
                      ]}
                    >
                      {typeLabel}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}

              {/* Col 3: Stepper Peso (KG) */}
              <View style={[styles.stepperContainer, { flex: 1.65 }]}>
                <TouchableOpacity
                  style={styles.stepBtn}
                  onPress={() => onUpdateWeight(exerciseIndex, sIdx, -2.5)}
                >
                  <Text style={styles.stepBtnText}>−</Text>
                </TouchableOpacity>
                <Text style={styles.stepperValue}>{set.weightKg}</Text>
                <TouchableOpacity
                  style={styles.stepBtn}
                  onPress={() => onUpdateWeight(exerciseIndex, sIdx, +2.5)}
                >
                  <Text style={styles.stepBtnText}>+</Text>
                </TouchableOpacity>
              </View>

              {/* Col 4: Stepper Ripetizioni */}
              <View style={[styles.stepperContainer, { flex: 1.45 }]}>
                <TouchableOpacity
                  style={styles.stepBtn}
                  onPress={() => onUpdateReps(exerciseIndex, sIdx, -1)}
                >
                  <Text style={styles.stepBtnText}>−</Text>
                </TouchableOpacity>
                <Text style={styles.stepperValue}>{set.repsCompleted}</Text>
                <TouchableOpacity
                  style={styles.stepBtn}
                  onPress={() => onUpdateReps(exerciseIndex, sIdx, +1)}
                >
                  <Text style={styles.stepBtnText}>+</Text>
                </TouchableOpacity>
              </View>

              {/* Col 5: Stepper RPE [5-10] */}
              {isAdvanced && (
                <View style={{ flex: 1.05, alignItems: 'center' }}>
                  <TouchableOpacity
                    style={styles.rpeBtn}
                    onPress={() => onUpdateRpe && onUpdateRpe(exerciseIndex, sIdx, 0.5)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.rpeBtnText}>{rpeVal}</Text>
                  </TouchableOpacity>
                </View>
              )}

              {/* Col 6: Checkbox Serie Completata */}
              <View style={{ flex: 0.85, alignItems: 'center' }}>
                <TouchableOpacity
                  testID={`set-toggle-${exerciseIndex}-${sIdx}`}
                  style={[styles.checkBtn, set.completed && styles.checkBtnActive]}
                  onPress={() => onToggleSet(exerciseIndex, sIdx)}
                  activeOpacity={0.8}
                >
                  {set.completed ? (
                    <CheckMarkIcon color={colors.onPrimary} size={15} />
                  ) : (
                    <View style={styles.checkEmptyDot} />
                  )}
                </TouchableOpacity>
              </View>
            </View>

            {matchingGhost && (
              <Text style={styles.ghostInlineHint}>
                Precedente: {matchingGhost.weightKg} kg × {matchingGhost.repsCompleted} rip.
                {matchingGhost.rpe ? ` · RPE ${matchingGhost.rpe}` : ''}
              </Text>
            )}
          </View>
        );
      })}

      <TouchableOpacity
        style={styles.btnAddSet}
        onPress={() => {
          hapticFeedback.light();
          onAddSet(exerciseIndex);
        }}
        activeOpacity={0.8}
      >
        <Text style={styles.btnAddSetText}>+ Aggiungi serie</Text>
      </TouchableOpacity>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.card,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 16,
      marginBottom: 14,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: colors.isDark ? 0.25 : 0.8,
      shadowRadius: 8,
      elevation: 1,
    },
    cardAllDone: {
      borderColor: colors.cardBorderGlow,
      backgroundColor: colors.card,
    },
    cardCollapsed: {
      backgroundColor: colors.card,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.cardBorderGlow,
      padding: 14,
      marginBottom: 12,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: colors.isDark ? 0.2 : 0.7,
      shadowRadius: 6,
      elevation: 1,
    },
    collapsedHeader: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    checkBadge: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: colors.cardBorderGlow,
      justifyContent: 'center',
      alignItems: 'center',
    },
    exerciseNameCollapsed: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '700',
    },
    exerciseSummaryText: {
      color: colors.textMuted,
      fontSize: 12,
      marginTop: 2,
    },
    cardHeaderTouch: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      marginBottom: 12,
    },
    exerciseName: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '700',
    },
    exerciseNotes: {
      color: colors.textMuted,
      fontSize: 12,
      marginTop: 3,
      lineHeight: 17,
    },
    allDoneTag: {
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: colors.cardBorderGlow,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
    },
    allDoneTagText: {
      color: colors.primary,
      fontSize: 11,
      fontWeight: '600',
    },
    setsHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 7,
      borderBottomWidth: 1,
      borderBottomColor: colors.cardBorder,
      marginBottom: 4,
    },
    setColHeader: {
      fontSize: 11,
      color: colors.textDim,
      fontWeight: '600',
    },
    setRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 8,
      borderBottomWidth: 1,
      borderBottomColor: colors.surface,
    },
    setRowCompleted: {
      opacity: 0.72,
    },
    setNumber: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    typeBtn: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 10,
      paddingHorizontal: 7,
      paddingVertical: 5,
      minWidth: 30,
      alignItems: 'center',
    },
    typeBtnWarmup: {
      backgroundColor: colors.secondaryContainer,
      borderColor: colors.warning,
    },
    typeBtnFailure: {
      backgroundColor: colors.dangerSoft,
      borderColor: colors.danger,
    },
    typeBtnDropset: {
      backgroundColor: colors.sakuraSoft,
      borderColor: colors.tertiary,
    },
    typeBtnText: {
      color: colors.text,
      fontSize: 11,
      fontWeight: '700',
    },
    typeBtnTextWarmup: {
      color: colors.warning,
    },
    typeBtnTextFailure: {
      color: colors.danger,
    },
    typeBtnTextDropset: {
      color: colors.tertiary,
    },
    stepperContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 3,
      paddingVertical: 3,
      marginHorizontal: 3,
    },
    stepBtn: {
      paddingHorizontal: 6,
      paddingVertical: 3,
    },
    stepBtnText: {
      color: colors.primary,
      fontSize: 15,
      fontWeight: '700',
    },
    stepperValue: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '700',
      minWidth: 26,
      textAlign: 'center',
      fontVariant: ['tabular-nums'],
    },
    rpeBtn: {
      backgroundColor: colors.secondaryContainer,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 10,
      paddingHorizontal: 8,
      paddingVertical: 5,
      minWidth: 34,
      alignItems: 'center',
    },
    rpeBtnText: {
      color: colors.secondary,
      fontSize: 12,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    checkBtn: {
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: colors.surface,
      borderWidth: 1.5,
      borderColor: colors.outlineVariant,
      justifyContent: 'center',
      alignItems: 'center',
    },
    checkBtnActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    checkEmptyDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
      backgroundColor: colors.outlineVariant,
    },
    btnAddSet: {
      marginTop: 10,
      paddingVertical: 10,
      borderRadius: 14,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: colors.outlineVariant,
      backgroundColor: colors.surface,
      alignItems: 'center',
    },
    btnAddSetText: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    toolsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginBottom: 10,
    },
    toolPill: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 999,
      paddingHorizontal: 11,
      paddingVertical: 6,
    },
    toolPillText: {
      color: colors.primary,
      fontSize: 11,
      fontWeight: '700',
    },
    ghostBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 12,
      paddingHorizontal: 10,
      paddingVertical: 8,
      marginBottom: 8,
    },
    ghostTitle: {
      color: colors.textMuted,
      fontSize: 11,
      fontWeight: '700',
    },
    ghostText: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
      marginTop: 2,
    },
    ghostActionBtn: {
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: colors.cardBorderGlow,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    ghostActionText: {
      color: colors.primary,
      fontSize: 11,
      fontWeight: '700',
    },
    overloadBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.secondaryContainer,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 12,
      paddingHorizontal: 10,
      paddingVertical: 8,
      marginBottom: 10,
    },
    overloadTitle: {
      color: colors.secondary,
      fontSize: 11,
      fontWeight: '700',
    },
    overloadText: {
      color: colors.text,
      fontSize: 11,
      marginTop: 2,
      lineHeight: 16,
    },
    overloadApplyBtn: {
      backgroundColor: colors.secondary,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    overloadApplyText: {
      color: colors.onPrimary,
      fontSize: 11,
      fontWeight: '700',
    },
    setRowWrapper: {
      borderBottomWidth: 1,
      borderBottomColor: colors.surface,
      paddingBottom: 4,
    },
    prPill: {
      marginTop: 2,
      backgroundColor: colors.secondaryContainer,
      borderRadius: 6,
      paddingHorizontal: 5,
      paddingVertical: 1,
    },
    prPillText: {
      color: colors.secondary,
      fontSize: 9,
      fontWeight: '800',
    },
    ghostInlineHint: {
      color: colors.textDim,
      fontSize: 10,
      marginTop: -2,
      marginBottom: 4,
      paddingLeft: 2,
      fontVariant: ['tabular-nums'],
    },
    cardInBlock: {
      borderLeftWidth: 4,
      borderLeftColor: colors.primary,
    },
    cardSkipped: {
      opacity: 0.65,
    },
    headerTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      flexWrap: 'wrap',
    },
    slotBadge: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
      borderWidth: 1,
      borderRadius: 8,
      paddingHorizontal: 7,
      paddingVertical: 2,
    },
    slotBadgeText: {
      color: colors.primary,
      fontSize: 11,
      fontWeight: '800',
      fontVariant: ['tabular-nums'],
    },
    skippedTag: {
      backgroundColor: colors.secondaryContainer,
      borderRadius: 8,
      paddingHorizontal: 6,
      paddingVertical: 2,
    },
    skippedTagText: {
      color: colors.secondary,
      fontSize: 10,
      fontWeight: '700',
    },
    blockControlsBar: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.primarySoft,
      borderRadius: 10,
      paddingHorizontal: 8,
      paddingVertical: 6,
      marginBottom: 10,
    },
    blockControlChip: {
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 8,
      paddingHorizontal: 8,
      paddingVertical: 4,
    },
    blockControlChipActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    blockControlChipText: {
      color: colors.text,
      fontSize: 10,
      fontWeight: '700',
    },
    blockControlChipTextActive: {
      color: colors.onPrimary,
    },
    setRowFocused: {
      borderColor: colors.primary,
      borderWidth: 1.5,
      borderRadius: 10,
      backgroundColor: colors.primarySoft,
      paddingHorizontal: 4,
      marginHorizontal: -4,
    },
    focusPill: {
      marginTop: 2,
      backgroundColor: colors.primary,
      borderRadius: 6,
      paddingHorizontal: 5,
      paddingVertical: 1,
    },
    focusPillText: {
      color: colors.onPrimary,
      fontSize: 8,
      fontWeight: '800',
      letterSpacing: 0.4,
    },
  });

