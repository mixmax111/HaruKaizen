import React, { useEffect, useMemo, useState } from 'react';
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
import { useRouter } from 'expo-router';
import NetInfo from '@react-native-community/netinfo';
import { API_BASE_URL } from '../../src/config';
import { apiClient, clearAuthTokens } from '../../src/services/api';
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
  SparklesIcon,
  SunIcon,
} from '../../src/components/ZenIcons';

export default function MobileHomeOverviewScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const toggleTheme = useThemeStore((state) => state.toggleTheme);
  const isAdvanced = useExperienceModeStore((state) => state.isAdvanced);
  const styles = useMemo(() => createStyles(colors), [colors]);

  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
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
    pullSyncChanges,
    syncAll,
  } = useOfflineSyncStore();

  const [isConnected, setIsConnected] = useState<boolean | null>(true);
  const [isLogsModalOpen, setIsLogsModalOpen] = useState(false);
  const [apiData, setApiData] = useState<{
    calories: number;
    caloriesTarget: number;
    weight: number;
    workoutsCount: number;
  }>({
    calories: 2450,
    caloriesTarget: 2800,
    weight: 76.4,
    workoutsCount: 5,
  });

  useEffect(() => {
    let active = true;
    (async () => {
      await Promise.all([initializeStore(), initializeQueue()]);
      if (!active) return;
      const net = await NetInfo.fetch();
      const online = Boolean(net.isConnected && net.isInternetReachable !== false);
      setIsConnected(online);
      if (online) {
        await syncAll().catch(() => null);
      }
    })();

    // Listener connettività di rete
    const unsubscribe = NetInfo.addEventListener((state) => {
      const online = Boolean(state.isConnected && state.isInternetReachable !== false);
      setIsConnected(online);
      if (online) {
        processSyncQueue();
        syncAll();
      }
    });

    // Recupero riepilogo giornaliero dal backend
    async function fetchLiveSummary() {
      try {
        const today = new Date().toISOString().split('T')[0];
        const res = await apiClient.get(`/nutrition/summary?date=${today}`);
        const summary = res.data?.data || res.data;
        if (summary) {
          setApiData((prev) => ({
            ...prev,
            calories: summary.totalCalories || prev.calories,
            caloriesTarget: summary.calorieTarget || prev.caloriesTarget,
          }));
        }
      } catch {
        // Fallback silenzioso sui valori locali
      }
    }

    fetchLiveSummary();
    return () => {
      active = false;
      unsubscribe();
    };
  }, [initializeStore, initializeQueue, processSyncQueue, pullSyncChanges, syncAll]);

  const totalPending =
    workoutQueue.length + photoQueue.length + nutritionQueue.length + offlineQueue.length;

  const isAnySyncing = isSyncing || isOfflineSyncing || isPulling;

  const handleManualSync = async () => {
    await hapticFeedback.medium();
    const [resLegacy, resSyncAll] = await Promise.all([
      processSyncQueue(),
      syncAll(),
    ]);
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
    if (isAuthenticated) {
      Alert.alert('Sessione attiva', 'Vuoi disconnettere il tuo account da questo dispositivo?', [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Disconnetti',
          style: 'destructive',
          onPress: async () => {
            try {
              await apiClient.post('/auth/logout');
            } catch {
              // Ignora errori di rete in disconnessione
            } finally {
              await clearAuthTokens();
              router.replace('/(auth)/login' as any);
            }
          },
        },
      ]);
    } else {
      router.replace('/(auth)/login' as any);
    }
  };

  const caloriePct = Math.min(100, Math.round((apiData.calories / apiData.caloriesTarget) * 100));
  const cleanHost = API_BASE_URL.replace(/^https?:\/\//, '').replace(/\/api\/v1$/, '');

  return (
    <View style={styles.container}>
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

        {/* 2. Stato Connessione e Sessione */}
        <View style={styles.statusCard}>
          <View style={styles.statusTopRow}>
            <View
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

            <TouchableOpacity
              onPress={handleSessionPress}
              style={styles.authBadgeBtn}
              activeOpacity={0.8}
            >
              <Text style={[styles.authBadgeText, isAuthenticated && styles.authBadgeTextActive]}>
                {isAuthenticated ? 'Sessione attiva' : 'Accedi'}
              </Text>
            </TouchableOpacity>
          </View>

          {isAdvanced && (
            <Text style={styles.serverAddressText} numberOfLines={1}>
              Server personale · {cleanHost}
            </Text>
          )}
        </View>

        {/* 3. Griglia 2x2 Metriche Principali */}
        <View style={styles.kpiGrid}>
          {/* Calorie */}
          <View style={styles.kpiTile}>
            <View style={styles.kpiHeader}>
              <Text style={styles.kpiLabel}>Calorie oggi</Text>
              <View style={[styles.kpiIconBadge, { backgroundColor: colors.secondaryContainer }]}>
                <FlameIcon size={15} color={colors.secondary} />
              </View>
            </View>
            <Text style={styles.kpiValue}>
              {apiData.calories}{' '}
              <Text style={styles.kpiUnit}>/ {apiData.caloriesTarget} kcal</Text>
            </Text>
            <View style={styles.progressBar}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${caloriePct}%`, backgroundColor: colors.primary },
                ]}
              />
            </View>
            <Text style={styles.kpiFooterText}>{caloriePct}% dell&apos;obiettivo</Text>
          </View>

          {/* Allenamenti */}
          <View style={styles.kpiTile}>
            <View style={styles.kpiHeader}>
              <Text style={styles.kpiLabel}>Allenamenti</Text>
              <View style={[styles.kpiIconBadge, { backgroundColor: colors.primarySoft }]}>
                <DumbbellIcon size={15} color={colors.primary} />
              </View>
            </View>
            <Text style={styles.kpiValue}>
              {apiData.workoutsCount} <Text style={styles.kpiUnit}>/ 6 sessioni</Text>
            </Text>
            <View style={styles.progressBar}>
              <View
                style={[
                  styles.progressFill,
                  { width: '83%', backgroundColor: colors.secondary },
                ]}
              />
            </View>
            <Text style={styles.kpiFooterText}>Costanza: 18 giorni</Text>
          </View>

          {/* Peso corporeo */}
          <View style={styles.kpiTile}>
            <View style={styles.kpiHeader}>
              <Text style={styles.kpiLabel}>Peso corporeo</Text>
              <View style={[styles.kpiIconBadge, { backgroundColor: colors.primarySoft }]}>
                <ScaleIcon size={15} color={colors.primary} />
              </View>
            </View>
            <Text style={styles.kpiValue}>
              {apiData.weight} <Text style={styles.kpiUnit}>kg</Text>
            </Text>
            <View style={styles.progressBar}>
              <View
                style={[
                  styles.progressFill,
                  { width: '72%', backgroundColor: colors.primary },
                ]}
              />
            </View>
            <Text style={styles.kpiFooterText}>Media 30 giorni · 76.6 kg</Text>
          </View>

          {/* Recupero */}
          <View style={styles.kpiTile}>
            <View style={styles.kpiHeader}>
              <Text style={styles.kpiLabel}>Recupero</Text>
              <View style={[styles.kpiIconBadge, { backgroundColor: colors.sakuraSoft }]}>
                <SparklesIcon size={15} color={colors.tertiary} />
              </View>
            </View>
            <Text style={styles.kpiValue}>
              92% <Text style={styles.kpiUnit}>HRV 68</Text>
            </Text>
            <View style={styles.progressBar}>
              <View
                style={[
                  styles.progressFill,
                  { width: '92%', backgroundColor: colors.tertiary },
                ]}
              />
            </View>
            <Text style={styles.kpiFooterText}>Energia ottimale</Text>
          </View>
        </View>

        {/* 4. Scheda Sincronizzazione Offline */}
        {(isAdvanced || totalPending > 0) && (
          <View style={styles.syncCard}>
            <View style={styles.syncHeaderRow}>
              <View style={styles.syncTitleGroup}>
                <Text style={styles.syncTitle}>Sincronizzazione dati</Text>
                <Text style={styles.syncSubtitle}>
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
            hapticFeedback.light();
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
              Report personalizzati, analisi settimanali e bozze piani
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
