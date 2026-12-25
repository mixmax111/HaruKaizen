import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Modal,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import NetInfo from '@react-native-community/netinfo';
import { API_BASE_URL } from '../../src/config';
import { apiClient, logoutSession } from '../../src/services/api';
import { isDatabaseInitialized } from '../../src/db/client';
import {
  getAverageWeightLastDays,
  getLatestMeasurement,
} from '../../src/db/repositories/measurementRepository';
import { getDailyNutritionSummary } from '../../src/db/repositories/nutritionLogRepository';
import { getSettings } from '../../src/db/repositories/settingsRepository';
import { countWorkoutsInLastDays } from '../../src/db/repositories/workoutRepository';
import { getLatestAvailableBiometricsCard } from '../../src/db/repositories/biometricsRepository';
import { DailyBiometricsCard } from '../../src/components/biometrics/DailyBiometricsCard';
import { pullServerWearables } from '../../src/services/wearables/wearablesPullService';
import type { DailyBiometricCardSnapshot } from '@harukaizen/shared';
import { QrPairingModal } from '../../src/components/pairing/QrPairingModal';
import { useAuthStore } from '../../src/stores/authStore';
import { useSyncStore } from '../../src/stores/syncStore';
import { useOfflineSyncStore } from '../../src/services/offlineSyncQueue';
import { hapticFeedback } from '../../src/utils/haptics';
import { ThemeColors, useThemeColors, useThemeStore } from '../../src/stores/themeStore';
import { useExperienceModeStore } from '../../src/stores/experienceModeStore';
import {
  CameraIcon,
  DumbbellIcon,
  FlameIcon,
  MoonIcon,
  RefreshIcon,
  ScaleIcon,
  ShieldCheckIcon,
  SparklesIcon,
  SunIcon,
} from '../../src/components/ZenIcons';

interface DashboardMetrics {
  calories: number;
  caloriesTarget: number;
  protein: number;
  proteinTarget: number;
  fiberDisplay: string;
  weightKg: number | null;
  avgWeight30d: number | null;
  targetWeightKg: number | null;
  workouts7d: number;
  profileIncomplete: boolean;
}

const INITIAL_DASHBOARD: DashboardMetrics = {
  calories: 0,
  caloriesTarget: 2000,
  protein: 0,
  proteinTarget: 140,
  fiberDisplay: '0g',
  weightKg: null,
  avgWeight30d: null,
  targetWeightKg: null,
  workouts7d: 0,
  profileIncomplete: true,
};

export default function MobileHomeOverviewScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const toggleTheme = useThemeStore((state) => state.toggleTheme);
  const isAdvanced = useExperienceModeStore((state) => state.isAdvanced);
  const styles = useMemo(() => createStyles(colors), [colors]);

  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const appMode = useAuthStore((state) => state.appMode);
  const isStandalone = appMode === 'STANDALONE' || !isAuthenticated;

  const {
    workoutQueue,
    photoQueue,
    nutritionQueue,
    isSyncing,
    lastSyncAt,
    syncLogs,
    initializeStore,
    processSyncQueue,
    refreshLogs,
  } = useSyncStore();

  const {
    queue: offlineQueue,
    isSyncing: isOfflineSyncing,
    isPulling,
    lastPulledAt,
    initializeQueue,
    syncAll,
  } = useOfflineSyncStore();

  const [isConnected, setIsConnected] = useState<boolean | null>(true);
  const [isLogsModalOpen, setIsLogsModalOpen] = useState(false);
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  const [dashboard, setDashboard] = useState<DashboardMetrics>(INITIAL_DASHBOARD);
  const [biometricsCard, setBiometricsCard] = useState<DailyBiometricCardSnapshot | null>(null);

  const loadLocalDashboard = useCallback(() => {
    if (!isDatabaseInitialized()) return;
    try {
      const today = new Date().toISOString().slice(0, 10);
      const summary = getDailyNutritionSummary(today);
      const latestMeas = getLatestMeasurement();
      const avg30 = getAverageWeightLastDays(30);
      const settings = getSettings();
      const workouts7d = countWorkoutsInLastDays(7);

      setDashboard({
        calories: summary.consumed.calories,
        caloriesTarget: summary.targets.calories,
        protein: summary.consumed.protein,
        proteinTarget: summary.targets.proteinG,
        fiberDisplay: summary.consumed.fiberDisplay,
        weightKg: latestMeas?.weightKg ?? null,
        avgWeight30d: avg30.averageKg,
        targetWeightKg: settings.targetWeightKg,
        workouts7d,
        profileIncomplete: summary.targets.profileIncomplete,
      });
      setBiometricsCard(getLatestAvailableBiometricsCard());
    } catch (err) {
      console.warn('[Home] Errore lettura dashboard SQLite:', err);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadLocalDashboard();
    }, [loadLocalDashboard]),
  );

  useEffect(() => {
    let active = true;
    (async () => {
      await Promise.all([initializeStore(), initializeQueue()]);
      if (!active) return;
      loadLocalDashboard();

      if (isStandalone) {
        return;
      }

      const net = await NetInfo.fetch();
      const online = Boolean(net.isConnected && net.isInternetReachable !== false);
      setIsConnected(online);
      if (online) {
        await Promise.all([
          syncAll().catch(() => null),
          pullServerWearables().catch(() => null),
        ]);
        if (active) loadLocalDashboard();
      }
    })();

    const unsubscribe = NetInfo.addEventListener((state) => {
      const online = Boolean(state.isConnected && state.isInternetReachable !== false);
      setIsConnected(online);
      if (online && !isStandalone) {
        void processSyncQueue();
        void syncAll().then(() => {
          if (active) loadLocalDashboard();
        });
      }
    });

    async function fetchLiveSummary() {
      if (isStandalone) return;
      try {
        const today = new Date().toISOString().split('T')[0];
        const res = await apiClient.get(`/nutrition/summary?date=${today}`);
        const summary = res.data?.data || res.data;
        if (summary && active) {
          setDashboard((prev) => ({
            ...prev,
            calories:
              summary.consumed?.calories ?? summary.totalCalories ?? prev.calories,
            caloriesTarget:
              summary.targets?.calories ?? summary.calorieTarget ?? prev.caloriesTarget,
            protein: summary.consumed?.protein ?? prev.protein,
            proteinTarget: summary.targets?.proteinG ?? prev.proteinTarget,
            fiberDisplay: summary.consumed?.fiberDisplay ?? prev.fiberDisplay,
          }));
        }
      } catch {
        // Fallback silenzioso sui valori SQLite locali
      }
    }

    void fetchLiveSummary();
    return () => {
      active = false;
      unsubscribe();
    };
  }, [initializeStore, initializeQueue, processSyncQueue, syncAll, isStandalone, loadLocalDashboard]);

  const totalPending =
    workoutQueue.length + photoQueue.length + nutritionQueue.length + offlineQueue.length;

  const isAnySyncing = isSyncing || isOfflineSyncing || isPulling;

  const handleManualSync = async () => {
    if (isStandalone) {
      setIsQrModalOpen(true);
      return;
    }
    await hapticFeedback.medium();
    const [resLegacy, resSyncAll] = await Promise.all([
      processSyncQueue(),
      syncAll(),
    ]);
    loadLocalDashboard();
    await hapticFeedback.success();
    Alert.alert(
      'Sincronizzazione completata',
      `Registro locale: ${resLegacy.success} inviati, ${resLegacy.failed} in attesa.\nCoda offline: ${resSyncAll.push.synced} inviati, ${resSyncAll.push.failed} in attesa.\nAggiornamenti ricevuti: ${resSyncAll.pull.updated} aggiornati, ${resSyncAll.pull.deleted} rimossi.`
    );
  };

  const handleOpenLogs = async () => {
    await refreshLogs();
    setIsLogsModalOpen(true);
  };

  const handleToggleTheme = async () => {
    await hapticFeedback.light();
    await toggleTheme();
  };

  const handleSessionPress = () => {
    if (!isStandalone && isAuthenticated) {
      Alert.alert('Sessione attiva', 'Vuoi disconnettere il tuo account da questo dispositivo?', [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Disconnetti',
          style: 'destructive',
          onPress: async () => {
            await logoutSession();
            router.replace('/(auth)/welcome' as any);
          },
        },
      ]);
    } else {
      setIsQrModalOpen(true);
    }
  };

  const caloriePct =
    dashboard.caloriesTarget > 0
      ? Math.min(100, Math.round((dashboard.calories / dashboard.caloriesTarget) * 100))
      : 0;
  const proteinPct =
    dashboard.proteinTarget > 0
      ? Math.min(100, Math.round((dashboard.protein / dashboard.proteinTarget) * 100))
      : 0;
  const workoutPct = Math.min(100, Math.round((dashboard.workouts7d / 4) * 100));
  const cleanHost = API_BASE_URL.replace(/^https?:\/\//, '').replace(/\/api\/v1$/, '');

  return (
    <View testID="home-overview-screen" style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* 1. Header con titolo sereno e toggle Tema Chiaro / Scuro */}
        <View style={styles.headerRow}>
          <View style={styles.headerTextGroup}>
            <Text style={styles.subTitleText}>Equilibrio quotidiano</Text>
            <Text style={styles.titleText}>Panoramica</Text>
          </View>

          <TouchableOpacity
            style={styles.themeToggleBtn}
            onPress={handleToggleTheme}
            activeOpacity={0.8}
            accessibilityLabel="Cambia tema chiaro o scuro"
          >
            {colors.isDark ? (
              <SunIcon size={16} color={colors.secondary} />
            ) : (
              <MoonIcon size={16} color={colors.primary} />
            )}
            <Text style={styles.themeToggleText}>
              {colors.isDark ? 'Tema Chiaro' : 'Tema Scuro'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* 2. Stato Modalità & Server */}
        <View style={styles.statusCard}>
          <View style={styles.statusTopRow}>
            {isStandalone ? (
              <View testID="home-connection-pill" style={styles.connectionPill}>
                <ShieldCheckIcon size={13} color={colors.primary} />
                <Text style={styles.connectionText}>Solo telefono · Locale</Text>
              </View>
            ) : (
              <View
                testID="home-connection-pill"
                style={[
                  styles.connectionPill,
                  !isConnected && styles.connectionPillOffline,
                ]}
              >
                <View
                  style={[
                    styles.statusDot,
                    { backgroundColor: isConnected ? colors.primary : colors.secondary },
                  ]}
                />
                <Text
                  style={[
                    styles.connectionText,
                    !isConnected && styles.connectionTextOffline,
                  ]}
                >
                  {isConnected ? 'Connesso' : 'Modalità offline'}
                </Text>
              </View>
            )}

            <TouchableOpacity
              onPress={handleSessionPress}
              style={styles.authBadgeBtn}
              activeOpacity={0.8}
            >
              <Text style={[styles.authBadgeText, !isStandalone && styles.authBadgeTextActive]}>
                {isStandalone ? 'Collega Server QR' : 'Sessione attiva'}
              </Text>
            </TouchableOpacity>
          </View>

          {!isStandalone && isAdvanced && (
            <Text style={styles.serverAddressText} numberOfLines={1}>
              Server personale · {cleanHost}
            </Text>
          )}
        </View>

        {/* 3. Griglia 2x2 Metriche Principali (100% SQLite / Live) */}
        <View style={styles.kpiGrid}>
          {/* Calorie */}
          <TouchableOpacity
            style={styles.kpiTile}
            activeOpacity={0.85}
            onPress={() => router.push('/(tabs)/nutrition')}
          >
            <View style={styles.kpiHeader}>
              <Text style={styles.kpiLabel}>Calorie oggi</Text>
              <View style={[styles.kpiIconBadge, { backgroundColor: colors.secondaryContainer }]}>
                <FlameIcon size={15} color={colors.secondary} />
              </View>
            </View>
            <Text style={styles.kpiValue}>
              {dashboard.calories}{' '}
              <Text style={styles.kpiUnit}>/ {dashboard.caloriesTarget} kcal</Text>
            </Text>
            <View style={styles.progressBar}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${caloriePct}%`, backgroundColor: colors.primary },
                ]}
              />
            </View>
            <Text style={styles.kpiFooterText}>
              {dashboard.profileIncomplete
                ? `${caloriePct}% · Completa profilo`
                : `${caloriePct}% dell'obiettivo`}
            </Text>
          </TouchableOpacity>

          {/* Allenamenti */}
          <TouchableOpacity
            style={styles.kpiTile}
            activeOpacity={0.85}
            onPress={() => router.push('/(tabs)/workout')}
          >
            <View style={styles.kpiHeader}>
              <Text style={styles.kpiLabel}>Allenamenti</Text>
              <View style={[styles.kpiIconBadge, { backgroundColor: colors.primarySoft }]}>
                <DumbbellIcon size={15} color={colors.primary} />
              </View>
            </View>
            <Text style={styles.kpiValue}>
              {dashboard.workouts7d}{' '}
              <Text style={styles.kpiUnit}>
                {dashboard.workouts7d === 1 ? 'sessione' : 'sessioni'}
              </Text>
            </Text>
            <View style={styles.progressBar}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${workoutPct}%`, backgroundColor: colors.secondary },
                ]}
              />
            </View>
            <Text style={styles.kpiFooterText}>Ultimi 7 giorni</Text>
          </TouchableOpacity>

          {/* Peso corporeo */}
          <TouchableOpacity
            style={styles.kpiTile}
            activeOpacity={0.85}
            onPress={() => router.push('/(tabs)/progress')}
          >
            <View style={styles.kpiHeader}>
              <Text style={styles.kpiLabel}>Peso corporeo</Text>
              <View style={[styles.kpiIconBadge, { backgroundColor: colors.primarySoft }]}>
                <ScaleIcon size={15} color={colors.primary} />
              </View>
            </View>
            <Text style={styles.kpiValue}>
              {dashboard.weightKg !== null ? dashboard.weightKg : '—'}{' '}
              <Text style={styles.kpiUnit}>{dashboard.weightKg !== null ? 'kg' : ''}</Text>
            </Text>
            <View style={styles.progressBar}>
              <View
                style={[
                  styles.progressFill,
                  {
                    width: dashboard.weightKg !== null ? '100%' : '0%',
                    backgroundColor: colors.primary,
                  },
                ]}
              />
            </View>
            <Text style={styles.kpiFooterText}>
              {dashboard.avgWeight30d !== null
                ? `Media 30 giorni · ${dashboard.avgWeight30d} kg`
                : 'Tocca per registrare'}
            </Text>
          </TouchableOpacity>

          {/* Proteine e Fibre */}
          <TouchableOpacity
            style={styles.kpiTile}
            activeOpacity={0.85}
            onPress={() => router.push('/(tabs)/nutrition')}
          >
            <View style={styles.kpiHeader}>
              <Text style={styles.kpiLabel}>Proteine oggi</Text>
              <View style={[styles.kpiIconBadge, { backgroundColor: colors.sakuraSoft }]}>
                <SparklesIcon size={15} color={colors.tertiary} />
              </View>
            </View>
            <Text style={styles.kpiValue}>
              {dashboard.protein}g{' '}
              <Text style={styles.kpiUnit}>/ {dashboard.proteinTarget}g</Text>
            </Text>
            <View style={styles.progressBar}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${proteinPct}%`, backgroundColor: colors.tertiary },
                ]}
              />
            </View>
            <Text style={styles.kpiFooterText}>Fibre · {dashboard.fiberDisplay}</Text>
          </TouchableOpacity>
        </View>

        {/* 3b. Biometria giornaliera (Wearables Bridge) */}
        <DailyBiometricsCard snapshot={biometricsCard} />

        {/* 4. Scheda Sincronizzazione Offline (solo Cloud Paired) */}
        {!isStandalone && (isAdvanced || totalPending > 0) && (
          <View testID="home-sync-card" style={styles.syncCard}>
            <View style={styles.syncHeaderRow}>
              <View style={styles.syncTitleGroup}>
                <Text style={styles.syncTitle}>Sincronizzazione dati</Text>
                <Text testID="home-sync-pending-count" style={styles.syncSubtitle}>
                  {totalPending === 0
                    ? 'Tutti gli eventi locali sono aggiornati'
                    : `${totalPending} elementi in attesa di invio`}
                </Text>
                {isAdvanced && (lastSyncAt || lastPulledAt) ? (
                  <Text style={styles.lastSyncText}>
                    Ultimo aggiornamento:{' '}
                    {new Date(lastPulledAt || lastSyncAt!).toLocaleTimeString()}
                  </Text>
                ) : null}
              </View>
              {isAnySyncing && <ActivityIndicator color={colors.primary} />}
            </View>

            {isAdvanced && (
              <View style={styles.queueStatsRow}>
                <View style={styles.queueCol}>
                  <Text style={styles.queueVal}>{workoutQueue.length}</Text>
                  <Text style={styles.queueLabel}>Allenamenti</Text>
                </View>
                <View style={styles.queueCol}>
                  <Text style={styles.queueVal}>{nutritionQueue.length}</Text>
                  <Text style={styles.queueLabel}>Pasti</Text>
                </View>
                <View style={styles.queueCol}>
                  <Text style={styles.queueVal}>{photoQueue.length}</Text>
                  <Text style={styles.queueLabel}>Foto</Text>
                </View>
                <View style={styles.queueCol}>
                  <Text
                    style={[
                      styles.queueVal,
                      offlineQueue.length > 0 && { color: colors.secondary },
                    ]}
                  >
                    {offlineQueue.length}
                  </Text>
                  <Text style={styles.queueLabel}>In coda</Text>
                </View>
              </View>
            )}

            <View style={styles.actionRow}>
              <TouchableOpacity
                testID="home-sync-now-btn"
                style={[styles.btnSync, isAnySyncing && styles.btnSyncDisabled]}
                disabled={isAnySyncing}
                onPress={handleManualSync}
                activeOpacity={0.85}
              >
                <RefreshIcon size={15} color={colors.onPrimary} />
                <Text style={styles.btnSyncText}>
                  {isAnySyncing ? 'Sincronizzazione…' : 'Sincronizza ora'}
                </Text>
              </TouchableOpacity>

              {isAdvanced && (
                <TouchableOpacity
                  testID="home-sync-logs-btn"
                  style={styles.btnLogs}
                  onPress={handleOpenLogs}
                  activeOpacity={0.8}
                >
                  <Text style={styles.btnLogsText}>Attività ({syncLogs.length})</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}

        {/* 5. Coach AI & Insights */}
        <TouchableOpacity
          style={styles.coachCard}
          onPress={() => {
            void hapticFeedback.light();
            router.push('/insights' as any);
          }}
          activeOpacity={0.85}
        >
          <View style={styles.coachIconWrap}>
            <SparklesIcon size={22} color={colors.primary} />
          </View>
          <View style={styles.coachTextWrap}>
            <Text style={styles.coachTitle}>Coach AI</Text>
            <Text style={styles.coachDesc}>
              {isStandalone
                ? 'Analisi locale sul telefono o con tua chiave BYOK'
                : 'Report personalizzati, analisi settimanali e bozze piani'}
            </Text>
          </View>
          <View style={styles.coachPill}>
            <Text style={styles.coachPillText}>Apri</Text>
          </View>
        </TouchableOpacity>

        {/* 6. Azioni rapide */}
        <Text style={styles.sectionHeader}>Azioni rapide</Text>
        <View style={styles.actionGrid}>
          <TouchableOpacity
            style={styles.actionCard}
            onPress={() => router.push('/(tabs)/workout')}
            activeOpacity={0.82}
          >
            <View style={[styles.actionIconWrap, { backgroundColor: colors.primarySoft }]}>
              <DumbbellIcon size={22} color={colors.primary} />
            </View>
            <Text style={styles.actionTitle}>Allenamento</Text>
            <Text style={styles.actionDesc}>Timer di recupero e serie dal vivo</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.actionCard}
            onPress={() => router.push('/(tabs)/progress')}
            activeOpacity={0.82}
          >
            <View style={[styles.actionIconWrap, { backgroundColor: colors.sakuraSoft }]}>
              <CameraIcon size={22} color={colors.tertiary} />
            </View>
            <Text style={styles.actionTitle}>Progressi visivi</Text>
            <Text style={styles.actionDesc}>Guida postura e confronto foto</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      <QrPairingModal
        visible={isQrModalOpen}
        onClose={() => setIsQrModalOpen(false)}
        onPaired={() => {
          loadLocalDashboard();
        }}
      />

      {/* Modale Cronologia Sincronizzazione */}
      <Modal visible={isLogsModalOpen} animationType="fade" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalBox}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Cronologia sincronizzazione</Text>
              <TouchableOpacity
                style={styles.closeBtnPill}
                onPress={() => setIsLogsModalOpen(false)}
              >
                <Text style={styles.closeBtn}>Chiudi</Text>
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.logsScrollView}>
              {syncLogs.length === 0 ? (
                <Text style={styles.noLogsText}>
                  Nessun evento recente registrato.
                </Text>
              ) : (
                syncLogs.map((log) => (
                  <View
                    key={log.id}
                    style={[
                      styles.logItem,
                      log.status === 'SUCCESS' ? styles.logSuccess : styles.logFailed,
                    ]}
                  >
                    <View style={styles.logHeaderRow}>
                      <Text style={styles.logBadge}>{log.type}</Text>
                      <Text
                        style={[
                          styles.logStatus,
                          {
                            color:
                              log.status === 'SUCCESS' ? colors.primary : colors.danger,
                          },
                        ]}
                      >
                        {log.status === 'SUCCESS' ? 'Completato' : 'Errore'}{' '}
                        {log.httpStatus ? `(${log.httpStatus})` : ''}
                      </Text>
                    </View>
                    <Text style={styles.logTime}>
                      {new Date(log.timestamp).toLocaleTimeString()} ·{' '}
                      {log.durationMs || 0} ms
                    </Text>
                  </View>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    scrollContent: {
      padding: 18,
      paddingTop: 18,
      paddingBottom: 36,
    },
    headerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 16,
      gap: 12,
    },
    headerTextGroup: {
      flex: 1,
    },
    subTitleText: {
      color: colors.primary,
      fontSize: 13,
      fontWeight: '600',
      marginBottom: 2,
    },
    titleText: {
      color: colors.text,
      fontSize: 26,
      fontWeight: '700',
      letterSpacing: -0.5,
    },
    themeToggleBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 999,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: colors.isDark ? 0.2 : 0.7,
      shadowRadius: 6,
      elevation: 1,
    },
    themeToggleText: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '600',
    },
    statusCard: {
      backgroundColor: colors.card,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 14,
      marginBottom: 18,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: colors.isDark ? 0.25 : 0.8,
      shadowRadius: 8,
      elevation: 1,
    },
    statusTopRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 8,
    },
    connectionPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.primarySoft,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
    },
    connectionPillOffline: {
      backgroundColor: colors.secondaryContainer,
    },
    statusDot: {
      width: 7,
      height: 7,
      borderRadius: 3.5,
    },
    connectionText: {
      color: colors.primary,
      fontSize: 12,
      fontWeight: '600',
    },
    connectionTextOffline: {
      color: colors.secondary,
    },
    authBadgeBtn: {
      backgroundColor: colors.surface,
      paddingHorizontal: 11,
      paddingVertical: 5,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    authBadgeText: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    authBadgeTextActive: {
      color: colors.primary,
    },
    serverAddressText: {
      color: colors.textMuted,
      fontSize: 12,
    },
    kpiGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      rowGap: 12,
      marginBottom: 18,
    },
    kpiTile: {
      width: '48.3%',
      backgroundColor: colors.card,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 15,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: colors.isDark ? 0.25 : 0.8,
      shadowRadius: 8,
      elevation: 1,
    },
    kpiHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 10,
    },
    kpiLabel: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
      flexShrink: 1,
    },
    kpiIconBadge: {
      width: 28,
      height: 28,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
    },
    kpiValue: {
      color: colors.text,
      fontSize: 19,
      fontWeight: '700',
      letterSpacing: -0.3,
    },
    kpiUnit: {
      color: colors.textDim,
      fontSize: 12,
      fontWeight: '500',
    },
    progressBar: {
      height: 6,
      backgroundColor: colors.cardContainer,
      borderRadius: 999,
      overflow: 'hidden',
      marginVertical: 10,
    },
    progressFill: {
      height: '100%',
      borderRadius: 999,
    },
    kpiFooterText: {
      color: colors.textDim,
      fontSize: 11,
    },
    syncCard: {
      backgroundColor: colors.card,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 18,
      marginBottom: 20,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: colors.isDark ? 0.25 : 0.8,
      shadowRadius: 10,
      elevation: 2,
    },
    syncHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      marginBottom: 14,
    },
    syncTitleGroup: {
      flex: 1,
      paddingRight: 8,
    },
    syncTitle: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '700',
    },
    syncSubtitle: {
      color: colors.textMuted,
      fontSize: 13,
      marginTop: 2,
    },
    lastSyncText: {
      color: colors.textDim,
      fontSize: 11,
      marginTop: 3,
    },
    queueStatsRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingVertical: 12,
      borderTopWidth: 1,
      borderBottomWidth: 1,
      borderColor: colors.cardBorder,
      marginBottom: 14,
    },
    queueCol: {
      alignItems: 'center',
      flex: 1,
    },
    queueVal: {
      color: colors.primary,
      fontSize: 19,
      fontWeight: '700',
    },
    queueLabel: {
      color: colors.textDim,
      fontSize: 11,
      fontWeight: '600',
      marginTop: 2,
    },
    actionRow: {
      flexDirection: 'row',
      gap: 10,
    },
    btnSync: {
      flex: 1.3,
      flexDirection: 'row',
      gap: 7,
      backgroundColor: colors.primary,
      borderRadius: 14,
      paddingVertical: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    btnSyncDisabled: {
      opacity: 0.6,
    },
    btnSyncText: {
      color: colors.onPrimary,
      fontWeight: '700',
      fontSize: 13,
    },
    btnLogs: {
      flex: 0.8,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 14,
      paddingVertical: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    btnLogsText: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '600',
    },
    coachCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: colors.card,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: colors.cardBorderGlow,
      padding: 16,
      marginBottom: 20,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: colors.isDark ? 0.25 : 0.8,
      shadowRadius: 8,
      elevation: 1,
    },
    coachIconWrap: {
      width: 44,
      height: 44,
      borderRadius: 14,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    coachTextWrap: {
      flex: 1,
    },
    coachTitle: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '700',
    },
    coachDesc: {
      color: colors.textMuted,
      fontSize: 12,
      marginTop: 2,
      lineHeight: 17,
    },
    coachPill: {
      backgroundColor: colors.primarySoft,
      paddingHorizontal: 13,
      paddingVertical: 7,
      borderRadius: 999,
    },
    coachPillText: {
      color: colors.primary,
      fontSize: 12,
      fontWeight: '700',
    },
    sectionHeader: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '700',
      marginBottom: 12,
    },
    actionGrid: {
      flexDirection: 'row',
      gap: 12,
    },
    actionCard: {
      flex: 1,
      backgroundColor: colors.card,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 16,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: colors.isDark ? 0.25 : 0.8,
      shadowRadius: 8,
      elevation: 1,
    },
    actionIconWrap: {
      width: 42,
      height: 42,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 12,
    },
    actionTitle: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '700',
    },
    actionDesc: {
      color: colors.textMuted,
      fontSize: 12,
      marginTop: 4,
      lineHeight: 17,
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(15, 20, 18, 0.55)',
      justifyContent: 'center',
      padding: 20,
    },
    modalBox: {
      backgroundColor: colors.card,
      borderRadius: 20,
      padding: 20,
      maxHeight: '80%',
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    modalHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 14,
    },
    modalTitle: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '700',
    },
    closeBtnPill: {
      backgroundColor: colors.surface,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    closeBtn: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    logsScrollView: {
      maxHeight: 360,
    },
    noLogsText: {
      color: colors.textDim,
      fontSize: 13,
      textAlign: 'center',
      marginVertical: 24,
    },
    logItem: {
      backgroundColor: colors.surface,
      borderRadius: 12,
      padding: 12,
      marginBottom: 8,
      borderLeftWidth: 3,
    },
    logSuccess: {
      borderLeftColor: colors.primary,
    },
    logFailed: {
      borderLeftColor: colors.danger,
    },
    logHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    logBadge: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '600',
    },
    logStatus: {
      fontSize: 12,
      fontWeight: '600',
    },
    logTime: {
      color: colors.textDim,
      fontSize: 11,
      marginTop: 4,
    },
  });
