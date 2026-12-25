import React, { useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import type { RestTimerKind } from '@harukaizen/shared';
import { hapticFeedback } from '../../utils/haptics';
import { ThemeColors, useThemeColors } from '../../stores/themeStore';

interface RestTimerBannerProps {
  isRunning: boolean;
  formattedTime: string;
  progress: number;
  secondsRemaining: number;
  exerciseName?: string;
  restKind?: RestTimerKind;
  contextLabel?: string | null;
  onAddSeconds: (seconds: number) => void;
  onSubtractSeconds: (seconds: number) => void;
  onSkip: () => void;
}

export function RestTimerBanner({
  isRunning,
  formattedTime,
  progress,
  secondsRemaining,
  exerciseName,
  restKind = 'STANDARD',
  contextLabel = null,
  onAddSeconds,
  onSubtractSeconds,
  onSkip,
}: RestTimerBannerProps) {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);

  if (!isRunning && secondsRemaining <= 0) return null;

  const handleAdd = async () => {
    await hapticFeedback.light();
    onAddSeconds(15);
  };

  const handleSub = async () => {
    await hapticFeedback.light();
    onSubtractSeconds(15);
  };

  const handleSkip = async () => {
    await hapticFeedback.medium();
    onSkip();
  };

  const progressPercent = Math.min(100, Math.max(0, Math.round(progress * 100)));
  const phaseLabel =
    restKind === 'INTRA_BLOCK'
      ? 'Micro-pausa blocco'
      : restKind === 'END_OF_ROUND'
        ? 'Recupero fine giro'
        : 'Recupero';
  const subtitle = contextLabel ?? (exerciseName ? `Prossimo: ${exerciseName}` : null);

  return (
    <View testID="rest-timer-banner" style={styles.bannerContainer}>
      {/* Barra di progresso sottile */}
      <View style={styles.progressBarBackground}>
        <View style={[styles.progressBarFill, { width: `${progressPercent}%` }]} />
      </View>

      <View style={styles.hudRow}>
        {/* Info Timer */}
        <View style={styles.timerInfo}>
          <View style={styles.statusIndicator}>
            <View style={styles.pulseDot} />
            <Text testID="rest-timer-phase-label" style={styles.hudLabel}>
              {phaseLabel}
            </Text>
          </View>
          <Text testID="rest-timer-countdown" style={styles.timerText}>
            {formattedTime}
          </Text>
          {subtitle ? (
            <Text style={styles.exerciseText} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>

        {/* Controlli rapidi */}
        <View style={styles.controlsRow}>
          <TouchableOpacity
            testID="rest-timer-minus-15-btn"
            style={styles.btnAdjust}
            onPress={handleSub}
            activeOpacity={0.8}
          >
            <Text style={styles.btnAdjustText}>-15s</Text>
          </TouchableOpacity>

          <TouchableOpacity
            testID="rest-timer-plus-15-btn"
            style={styles.btnAdjust}
            onPress={handleAdd}
            activeOpacity={0.8}
          >
            <Text style={styles.btnAdjustText}>+15s</Text>
          </TouchableOpacity>

          <TouchableOpacity
            testID="rest-timer-skip-btn"
            style={styles.btnSkip}
            onPress={handleSkip}
            activeOpacity={0.8}
          >
            <Text style={styles.btnSkipText}>Salta</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    bannerContainer: {
      position: 'absolute',
      bottom: 14,
      left: 14,
      right: 14,
      backgroundColor: colors.card,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: colors.cardBorderGlow,
      overflow: 'hidden',
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: colors.isDark ? 0.35 : 0.9,
      shadowRadius: 14,
      elevation: 6,
      zIndex: 999,
    },
    progressBarBackground: {
      height: 4,
      backgroundColor: colors.cardContainer,
      width: '100%',
    },
    progressBarFill: {
      height: '100%',
      backgroundColor: colors.primary,
      borderRadius: 999,
    },
    hudRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingVertical: 12,
    },
    timerInfo: {
      flex: 1,
      marginRight: 10,
    },
    statusIndicator: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: 2,
    },
    pulseDot: {
      width: 7,
      height: 7,
      borderRadius: 3.5,
      backgroundColor: colors.primary,
      marginRight: 6,
    },
    hudLabel: {
      color: colors.primary,
      fontSize: 12,
      fontWeight: '600',
    },
    timerText: {
      color: colors.text,
      fontSize: 22,
      fontWeight: '700',
      letterSpacing: -0.3,
      fontVariant: ['tabular-nums'],
    },
    exerciseText: {
      color: colors.textMuted,
      fontSize: 12,
      marginTop: 2,
    },
    controlsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
    },
    btnAdjust: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 11,
      paddingVertical: 8,
      borderRadius: 999,
    },
    btnAdjustText: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
    },
    btnSkip: {
      backgroundColor: colors.dangerSoft,
      borderWidth: 1,
      borderColor: colors.danger,
      paddingHorizontal: 13,
      paddingVertical: 8,
      borderRadius: 999,
    },
    btnSkipText: {
      color: colors.danger,
      fontSize: 12,
      fontWeight: '700',
    },
  });
