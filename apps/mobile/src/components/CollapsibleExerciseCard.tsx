import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { hapticFeedback } from '../utils/haptics';
import { LocalWorkoutExercise } from '../types/sync';
import { ThemeColors, useThemeColors } from '../stores/themeStore';

interface ExerciseCardProps {
  exercise: LocalWorkoutExercise;
  exerciseIndex: number;
  isAdvanced?: boolean;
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

  if (isCollapsed) {
    return (
      <TouchableOpacity
        style={styles.cardCollapsed}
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
            <Text style={styles.exerciseNameCollapsed}>{exercise.exerciseName}</Text>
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
    <View style={[styles.card, allCompleted && styles.cardAllDone]}>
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
          <Text style={styles.exerciseName}>{exercise.exerciseName}</Text>
          {exercise.notes ? <Text style={styles.exerciseNotes}>{exercise.notes}</Text> : null}
        </View>
        {allCompleted && (
          <View style={styles.allDoneTag}>
            <Text style={styles.allDoneTagText}>Completato</Text>
          </View>
        )}
      </TouchableOpacity>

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

        return (
          <View
            key={set.id}
            style={[styles.setRow, set.completed && styles.setRowCompleted]}
          >
            {/* Col 1: Set Number */}
            <Text style={[styles.setNumber, { flex: 0.55 }]}>{set.setNumber}</Text>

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
  });

