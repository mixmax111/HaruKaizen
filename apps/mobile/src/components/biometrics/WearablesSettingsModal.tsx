import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { BiometricSource, WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT } from '@harukaizen/shared';
import { getHealthSyncState } from '../../db/repositories/biometricsRepository';
import {
  getDefaultPlatformHealthAdapter,
  loadHealthSyncPreferences,
  saveHealthSyncPreferences,
  syncOnDeviceHealthData,
} from '../../services/wearables/healthSyncService';
import { pullServerWearables } from '../../services/wearables/wearablesPullService';
import {
  type HealthAvailabilityStatus,
  type WearableReadPermissions,
  type WearableWritePermissions,
} from '../../services/wearables/types';
import { useAuthStore } from '../../stores/authStore';
import { ThemeColors, useThemeColors } from '../../stores/themeStore';

interface WearablesSettingsModalProps {
  visible: boolean;
  onClose: () => void;
  onSynced?: () => void;
}

const READ_ITEMS: { key: keyof WearableReadPermissions; label: string; hint: string }[] = [
  { key: 'steps', label: 'Passi', hint: 'Aggregazione giornaliera nativa' },
  { key: 'sleep', label: 'Sonno', hint: 'Attribuito al giorno di risveglio' },
  { key: 'restingHeartRate', label: 'FC a riposo', hint: 'Battiti medi a riposo (bpm)' },
  {
    key: 'hrv',
    label: 'HRV',
    hint: Platform.OS === 'ios' ? 'Etichettata come SDNN' : 'Etichettata come RMSSD',
  },
  { key: 'weight', label: 'Peso corporeo', hint: 'Priorità al peso manuale (±15 min / <0.1 kg)' },
  {
    key: 'activeCalories',
    label: 'Calorie attive',
    hint: 'Solo informativo — non sommato al bilancio',
  },
];

const STATUS_LABEL: Record<string, string> = {
  AVAILABLE: 'Disponibile',
  UNAVAILABLE: 'In arrivo in v1.1 (modulo nativo)',
  PERMISSION_DENIED: 'Permessi revocati o negati',
  ERROR: 'Errore di connessione',
};

function WearablesSettingsModalBody({ onClose, onSynced }: Omit<WearablesSettingsModalProps, 'visible'>) {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const appMode = useAuthStore((s) => s.appMode);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const provider =
    Platform.OS === 'ios' ? BiometricSource.APPLE_HEALTHKIT : BiometricSource.HEALTH_CONNECT;

  const initialPrefs = useMemo(() => loadHealthSyncPreferences(provider), [provider]);
  const initialState = useMemo(() => getHealthSyncState(provider), [provider]);

  const [readPerms, setReadPerms] = useState<WearableReadPermissions>(initialPrefs.read);
  const [writePerms, setWritePerms] = useState<WearableWritePermissions>(initialPrefs.write);
  const [status, setStatus] = useState<HealthAvailabilityStatus | null>(
    (initialState?.lastStatus as HealthAvailabilityStatus | null) ?? null,
  );
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(initialState?.lastSyncAt ?? null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  const toggleRead = (key: keyof WearableReadPermissions) => {
    setReadPerms((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      saveHealthSyncPreferences(provider, { read: next });
      return next;
    });
  };

  const toggleWrite = (key: keyof WearableWritePermissions) => {
    setWritePerms((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      saveHealthSyncPreferences(provider, { write: next });
      return next;
    });
  };

  const handleSyncNow = async () => {
    setIsSyncing(true);
    setFeedback(null);
    try {
      saveHealthSyncPreferences(provider, { read: readPerms, write: writePerms });
      const adapter = getDefaultPlatformHealthAdapter();
      const perm = await adapter.requestPermissions(readPerms, writePerms);
      setStatus(perm.status);

      const deviceRes = await syncOnDeviceHealthData({ adapter });
      setStatus(deviceRes.status);
      if (deviceRes.status === 'AVAILABLE') {
        setLastSyncAt(new Date().toISOString());
      }

      let serverMsg = '';
      if (appMode === 'CLOUD_PAIRED' && isAuthenticated) {
        try {
          const pull = await pullServerWearables();
          serverMsg = ` · Cloud: ${pull.pulled} nuovi, ${pull.deleted} rimossi`;
        } catch {
          serverMsg = ' · Cloud non raggiungibile';
        }
      }

      setFeedback(
        deviceRes.status === 'AVAILABLE'
          ? `Importati ${deviceRes.imported} campioni (echo saltati: ${deviceRes.skippedEcho}, duplicati peso: ${deviceRes.skippedDuplicateWeights})${serverMsg}`
          : deviceRes.status === 'UNAVAILABLE'
            ? `Integrazione nativa ${Platform.OS === 'ios' ? 'Apple Salute' : 'Health Connect'} in arrivo in v1.1 — usa il sync Garmin/Open Wearables da Web o inserimento manuale.${serverMsg}`
            : `${STATUS_LABEL[deviceRes.status] ?? deviceRes.status}${serverMsg}`,
      );
      onSynced?.();
    } catch {
      setStatus('ERROR');
      setFeedback('Sincronizzazione interrotta in modo sicuro.');
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <View style={styles.sheet}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>
            {Platform.OS === 'ios' ? 'Apple Salute' : 'Google Health Connect'}
          </Text>
          <Text style={styles.subtitle}>
            Stato: {status ? (STATUS_LABEL[status] ?? status) : 'Pronto alla configurazione'}
          </Text>
        </View>
        <TouchableOpacity testID="wearables-close-btn" onPress={onClose} style={styles.closeBtn}>
          <Text style={styles.closeBtnText}>Chiudi</Text>
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollBody}>
        <View style={[styles.feedbackBox, { marginTop: 0, marginBottom: 14 }]}>
          <Text style={styles.feedbackText}>
            Integrazione nativa {Platform.OS === 'ios' ? 'Apple Salute' : 'Health Connect'} in arrivo in v1.1 — per ora puoi usare il sync Garmin/Open Wearables da Web o l’inserimento manuale.
          </Text>
        </View>
        <Text style={styles.sectionTitle}>Metriche in lettura</Text>
        {READ_ITEMS.map((item) => (
          <View key={item.key} style={styles.row}>
            <View style={styles.rowText}>
              <Text style={styles.rowLabel}>{item.label}</Text>
              <Text style={styles.rowHint}>{item.hint}</Text>
            </View>
            <Switch
              testID={`wearables-read-${item.key}`}
              value={readPerms[item.key]}
              onValueChange={() => toggleRead(item.key)}
              trackColor={{ false: colors.cardBorder, true: colors.primary }}
            />
          </View>
        ))}

        <Text style={[styles.sectionTitle, { marginTop: 18 }]}>Scrittura opt-in (disattivata di default)</Text>
        <View style={styles.row}>
          <View style={styles.rowText}>
            <Text style={styles.rowLabel}>Esporta allenamenti</Text>
            <Text style={styles.rowHint}>Invia le sessioni completate con tag Anti-Echo</Text>
          </View>
          <Switch
            testID="wearables-write-workouts"
            value={writePerms.syncWriteWorkouts}
            onValueChange={() => toggleWrite('syncWriteWorkouts')}
            trackColor={{ false: colors.cardBorder, true: colors.secondary }}
          />
        </View>
        <View style={styles.row}>
          <View style={styles.rowText}>
            <Text style={styles.rowLabel}>Esporta peso</Text>
            <Text style={styles.rowHint}>Invia solo misurazioni manuali verificate</Text>
          </View>
          <Switch
            testID="wearables-write-weight"
            value={writePerms.syncWriteWeight}
            onValueChange={() => toggleWrite('syncWriteWeight')}
            trackColor={{ false: colors.cardBorder, true: colors.secondary }}
          />
        </View>

        <Text style={styles.disclaimer}>{WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT}</Text>
        {lastSyncAt ? (
          <Text style={styles.lastSync}>
            Ultimo sync: {new Date(lastSyncAt).toLocaleString('it-IT')}
          </Text>
        ) : null}
        {feedback ? (
          <View style={styles.feedbackBox}>
            <Text style={styles.feedbackText}>{feedback}</Text>
          </View>
        ) : null}

        <TouchableOpacity
          testID="wearables-sync-now-btn"
          style={[styles.syncBtn, isSyncing && styles.syncBtnDisabled]}
          onPress={handleSyncNow}
          disabled={isSyncing}
          activeOpacity={0.85}
        >
          {isSyncing ? (
            <ActivityIndicator color={colors.onPrimary} />
          ) : (
            <Text style={styles.syncBtnText}>Sincronizza ora</Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

export function WearablesSettingsModal({
  visible,
  onClose,
  onSynced,
}: WearablesSettingsModalProps) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={backdropStyle}>
        {visible ? <WearablesSettingsModalBody onClose={onClose} onSynced={onSynced} /> : null}
      </View>
    </Modal>
  );
}

const backdropStyle = {
  flex: 1,
  backgroundColor: 'rgba(0,0,0,0.45)',
  justifyContent: 'flex-end' as const,
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    sheet: {
      backgroundColor: colors.surface,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      maxHeight: '86%',
      paddingHorizontal: 18,
      paddingTop: 18,
      paddingBottom: 24,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 14,
      gap: 10,
    },
    title: {
      fontSize: 18,
      fontWeight: '700',
      color: colors.text,
    },
    subtitle: {
      fontSize: 12,
      color: colors.textMuted,
      marginTop: 2,
    },
    closeBtn: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 10,
      backgroundColor: colors.background,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    closeBtnText: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.text,
    },
    scrollBody: {
      paddingBottom: 12,
    },
    sectionTitle: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.textMuted,
      marginBottom: 8,
      textTransform: 'uppercase',
      letterSpacing: 0.4,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: colors.cardBorder,
      gap: 12,
    },
    rowText: {
      flex: 1,
    },
    rowLabel: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.text,
    },
    rowHint: {
      fontSize: 12,
      color: colors.textMuted,
      marginTop: 2,
    },
    disclaimer: {
      marginTop: 14,
      fontSize: 11,
      fontStyle: 'italic',
      color: colors.textDim,
    },
    lastSync: {
      marginTop: 6,
      fontSize: 11,
      color: colors.textMuted,
    },
    feedbackBox: {
      marginTop: 10,
      padding: 10,
      borderRadius: 12,
      backgroundColor: colors.primarySoft,
    },
    feedbackText: {
      fontSize: 12,
      color: colors.primary,
      fontWeight: '600',
    },
    syncBtn: {
      marginTop: 16,
      backgroundColor: colors.primary,
      borderRadius: 14,
      paddingVertical: 13,
      alignItems: 'center',
    },
    syncBtnDisabled: {
      opacity: 0.6,
    },
    syncBtnText: {
      fontSize: 14,
      fontWeight: '700',
      color: colors.onPrimary,
    },
  });
