import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT,
  type DailyBiometricCardSnapshot,
} from '@harukaizen/shared';
import { ThemeColors, useThemeColors } from '../../stores/themeStore';

interface DailyBiometricsCardProps {
  snapshot: DailyBiometricCardSnapshot | null;
  disclaimer?: string;
}

function formatSleep(minutes: number | null): string {
  if (minutes === null || minutes <= 0) return '—';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export function DailyBiometricsCard({
  snapshot,
  disclaimer = WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT,
}: DailyBiometricsCardProps) {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const hasAnyMetric = Boolean(
    snapshot &&
      (snapshot.steps !== null ||
        snapshot.sleepMinutes !== null ||
        snapshot.restingHeartRateBpm !== null ||
        snapshot.hrv.ms !== null ||
        snapshot.weightKg !== null ||
        snapshot.activeCalories.kcal !== null),
  );

  return (
    <View testID="biometrics-daily-card" style={styles.card}>
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.title}>Biometria giornaliera</Text>
          <Text style={styles.subtitle}>
            {hasAnyMetric && snapshot?.dateKey
              ? `Dati wearable · ${snapshot.dateKey}`
              : 'Collega Health Connect, Apple Salute o Garmin'}
          </Text>
        </View>
        {snapshot?.sources && snapshot.sources.length > 0 ? (
          <View style={styles.sourcePill}>
            <Text style={styles.sourcePillText}>{snapshot.sources.length} fonti</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.grid}>
        <View style={styles.metricTile}>
          <Text style={styles.metricLabel}>Passi</Text>
          <Text style={styles.metricValue}>
            {snapshot?.steps !== null && snapshot?.steps !== undefined
              ? snapshot.steps.toLocaleString('it-IT')
              : '—'}
          </Text>
        </View>

        <View style={styles.metricTile}>
          <Text style={styles.metricLabel}>Sonno</Text>
          <Text style={styles.metricValue}>{formatSleep(snapshot?.sleepMinutes ?? null)}</Text>
        </View>

        <View style={styles.metricTile}>
          <Text style={styles.metricLabel}>FC Riposo</Text>
          <Text style={styles.metricValue}>
            {snapshot?.restingHeartRateBpm !== null && snapshot?.restingHeartRateBpm !== undefined
              ? `${snapshot.restingHeartRateBpm} bpm`
              : '—'}
          </Text>
        </View>

        <View style={styles.metricTile}>
          <View style={styles.hrvHeader}>
            <Text style={styles.metricLabel}>HRV</Text>
            {snapshot?.hrv.type ? (
              <View style={styles.hrvBadge}>
                <Text style={styles.hrvBadgeText}>{snapshot.hrv.type}</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.metricValue}>
            {snapshot?.hrv.ms !== null && snapshot?.hrv.ms !== undefined
              ? `${snapshot.hrv.ms} ms`
              : '—'}
          </Text>
        </View>

        <View style={styles.metricTile}>
          <Text style={styles.metricLabel}>Peso</Text>
          <Text style={styles.metricValue}>
            {snapshot?.weightKg !== null && snapshot?.weightKg !== undefined
              ? `${snapshot.weightKg.toFixed(1)} kg`
              : '—'}
          </Text>
        </View>

        <View style={styles.metricTile}>
          <Text style={styles.metricLabel}>Calorie attive</Text>
          <Text style={styles.metricValue}>
            {snapshot?.activeCalories.kcal !== null &&
            snapshot?.activeCalories.kcal !== undefined
              ? `${Math.round(snapshot.activeCalories.kcal)} kcal`
              : '—'}
          </Text>
        </View>
      </View>

      <Text testID="biometrics-active-calories-disclaimer" style={styles.disclaimer}>
        {snapshot?.activeCalories.disclaimer ?? disclaimer}
      </Text>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 16,
      marginBottom: 16,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 12,
      gap: 8,
    },
    title: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.text,
    },
    subtitle: {
      fontSize: 12,
      color: colors.textMuted,
      marginTop: 2,
    },
    sourcePill: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 999,
      backgroundColor: colors.primarySoft,
    },
    sourcePillText: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.primary,
    },
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    metricTile: {
      width: '31%',
      flexGrow: 1,
      minWidth: 96,
      backgroundColor: colors.background,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingVertical: 10,
      paddingHorizontal: 10,
    },
    hrvHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 4,
    },
    hrvBadge: {
      paddingHorizontal: 5,
      paddingVertical: 1,
      borderRadius: 6,
      backgroundColor: colors.secondaryContainer,
    },
    hrvBadgeText: {
      fontSize: 9,
      fontWeight: '700',
      color: colors.secondary,
    },
    metricLabel: {
      fontSize: 11,
      color: colors.textMuted,
      marginBottom: 4,
    },
    metricValue: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.text,
    },
    disclaimer: {
      marginTop: 10,
      fontSize: 11,
      fontStyle: 'italic',
      color: colors.textDim,
    },
  });
