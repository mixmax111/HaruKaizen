import React, { useEffect, useState, useRef, useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { hapticFeedback } from '../utils/haptics';
import { ThemeColors, useThemeColors } from '../stores/themeStore';

interface RestTimerProps {
  endTime: number | null; // Timestamp assoluto di fine timer
  durationSeconds: number;
  onFinish?: () => void;
  onCancel?: () => void;
  onAddSeconds?: (seconds: number) => void;
}

export const RestTimer: React.FC<RestTimerProps> = ({
  endTime,
  durationSeconds,
  onFinish,
  onCancel,
  onAddSeconds,
}) => {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [secondsRemaining, setSecondsRemaining] = useState<number>(0);
  const onFinishRef = useRef(onFinish);
  const hasFinishedRef = useRef<boolean>(false);

  useEffect(() => {
    onFinishRef.current = onFinish;
  }, [onFinish]);

  useEffect(() => {
    if (!endTime) {
      setSecondsRemaining(0);
      hasFinishedRef.current = false;
      return;
    }

    hasFinishedRef.current = false;
    let interval: ReturnType<typeof setInterval> | null = null;

    const checkTimer = () => {
      const now = Date.now();
      const diff = Math.max(0, Math.ceil((endTime - now) / 1000));
      setSecondsRemaining(diff);

      if (diff === 0 && !hasFinishedRef.current) {
        hasFinishedRef.current = true;
        if (interval) {
          clearInterval(interval);
          interval = null;
        }
        hapticFeedback.success();
        onFinishRef.current?.();
      }
    };

    // Controllo immediato all'avvio o re-render post-background
    checkTimer();
    if (!hasFinishedRef.current) {
      interval = setInterval(checkTimer, 500);
    }

    return () => {
      if (interval) {
        clearInterval(interval);
      }
    };
  }, [endTime]);

  if (!endTime || secondsRemaining <= 0) {
    return null;
  }

  const minutes = Math.floor(secondsRemaining / 60);
  const seconds = secondsRemaining % 60;
  const formattedTime = `${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;

  const progress = durationSeconds > 0 ? (durationSeconds - secondsRemaining) / durationSeconds : 1;

  return (
    <View style={styles.container}>
      <View style={styles.content}>
        <View style={styles.infoCol}>
          <Text style={styles.label}>Recupero in corso</Text>
          <Text style={styles.timerText}>{formattedTime}</Text>
        </View>

        <View style={styles.actionsCol}>
          <TouchableOpacity
            style={styles.btnSmall}
            onPress={() => {
              hapticFeedback.light();
              onAddSeconds?.(30);
            }}
            activeOpacity={0.8}
          >
            <Text style={styles.btnSmallText}>+30s</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.btnSmall, styles.btnCancel]}
            onPress={() => {
              hapticFeedback.light();
              onCancel?.();
            }}
            activeOpacity={0.8}
          >
            <Text style={styles.btnCancelText}>Salta</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.progressBarBackground}>
        <View
          style={[
            styles.progressBarFill,
            { width: `${Math.min(100, Math.max(0, progress * 100))}%` },
          ]}
        />
      </View>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      backgroundColor: colors.card,
      borderRadius: 20,
      padding: 16,
      marginVertical: 12,
      borderWidth: 1,
      borderColor: colors.cardBorderGlow,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: colors.isDark ? 0.28 : 0.85,
      shadowRadius: 10,
      elevation: 2,
    },
    content: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 12,
    },
    infoCol: {
      flex: 1,
    },
    label: {
      color: colors.primary,
      fontSize: 12,
      fontWeight: '600',
    },
    timerText: {
      color: colors.text,
      fontSize: 30,
      fontWeight: '700',
      marginTop: 2,
      letterSpacing: -0.5,
      fontVariant: ['tabular-nums'],
    },
    actionsCol: {
      flexDirection: 'row',
      gap: 8,
    },
    btnSmall: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 14,
      paddingVertical: 9,
      borderRadius: 999,
    },
    btnSmallText: {
      color: colors.text,
      fontWeight: '600',
      fontSize: 13,
      fontVariant: ['tabular-nums'],
    },
    btnCancel: {
      backgroundColor: colors.dangerSoft,
      borderColor: colors.danger,
    },
    btnCancelText: {
      color: colors.danger,
      fontWeight: '600',
      fontSize: 13,
    },
    progressBarBackground: {
      height: 6,
      backgroundColor: colors.cardContainer,
      borderRadius: 999,
      overflow: 'hidden',
    },
    progressBarFill: {
      height: '100%',
      backgroundColor: colors.primary,
      borderRadius: 999,
    },
  });

