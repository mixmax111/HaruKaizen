import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { setDynamicApiBaseUrl } from '../../config';
import { isDatabaseInitialized } from '../../db/client';
import { upsertLocalProfile } from '../../db/repositories/profileRepository';
import { getSettings } from '../../db/repositories/settingsRepository';
import {
  clearUserOwnedLocalData,
  mergeStandaloneToCloud,
  type MergeStandaloneResult,
} from '../../services/offlineSyncQueue';
import { setAuthTokensInStore, useAuthStore } from '../../stores/authStore';
import { useThemeColors } from '../../stores/themeStore';
import {
  parsePairingUri,
  validateServerUrl,
  type ParsedPairingUri,
} from '../../utils/pairingUri';
import { ShieldCheckIcon, SparklesIcon } from '../ZenIcons';

interface ExchangedSession {
  parsed: ParsedPairingUri;
  accessToken: string;
  refreshToken: string | null;
  user: {
    id?: string | null;
    email?: string | null;
    role?: string | null;
  } | null;
}

export interface QrPairingModalProps {
  visible: boolean;
  onClose: () => void;
  onPaired?: (result: {
    serverUrl: string;
    email: string | null;
    merge: MergeStandaloneResult;
  }) => void;
  initialServerUrl?: string;
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeoutMs = 9000,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export function QrPairingModal({
  visible,
  onClose,
  onPaired,
  initialServerUrl = '',
}: QrPairingModalProps) {
  const colors = useThemeColors();
  const [permission, requestPermission] = useCameraPermissions();

  const [tab, setTab] = useState<'qr' | 'manual'>('qr');
  const [manualUri, setManualUri] = useState('');
  const [manualServer, setManualServer] = useState(initialServerUrl);
  const [manualCode, setManualCode] = useState('');

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [scanLocked, setScanLocked] = useState(false);

  const [mismatchSession, setMismatchSession] = useState<{
    session: ExchangedSession;
    existingEmail: string | null;
  } | null>(null);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (visible) {
      setErrorMessage(null);
      setStatusMessage(null);
      setIsBusy(false);
      setScanLocked(false);
      setMismatchSession(null);
      if (initialServerUrl && !manualServer) {
        setManualServer(initialServerUrl);
      }
    }
  }, [visible, initialServerUrl]);

  const commitPairingSession = async (
    session: ExchangedSession,
    replaceLocalData: boolean,
  ) => {
    setIsBusy(true);
    setErrorMessage(null);

    try {
      if (replaceLocalData) {
        setStatusMessage('Pulizia dei dati locali precedenti in corso...');
        await clearUserOwnedLocalData();
      }

      await setDynamicApiBaseUrl(session.parsed.serverUrl);
      await setAuthTokensInStore(session.accessToken, session.refreshToken);

      const userId = session.user?.id ?? null;
      const userEmail = session.user?.email ?? null;
      await useAuthStore.getState().setPairingIdentity(userId, userEmail);

      if (isDatabaseInitialized() && (userId || userEmail)) {
        try {
          upsertLocalProfile({
            serverUserId: userId,
            email: userEmail,
            role: session.user?.role || 'USER',
            syncStatus: 'SYNCED',
          });
        } catch {
          // Non-fatal if profile upsert is deferred to sync pull
        }
      }

      setStatusMessage('Sincronizzazione e fusione dati locali con il server...');
      const merge = await mergeStandaloneToCloud({ forceFullPull: true });

      if (!mountedRef.current) return;
      setMismatchSession(null);
      setIsBusy(false);
      setStatusMessage(null);
      onPaired?.({
        serverUrl: session.parsed.serverUrl,
        email: userEmail,
        merge,
      });
      onClose();
    } catch (err: any) {
      if (!mountedRef.current) return;
      setIsBusy(false);
      setStatusMessage(null);
      setErrorMessage(
        err?.message || 'Errore durante la finalizzazione del collegamento.',
      );
    }
  };

  const executePairingFlow = async (parsed: ParsedPairingUri) => {
    setIsBusy(true);
    setErrorMessage(null);
    setStatusMessage('Verifica raggiungibilità server (/health)...');

    try {
      // 1. Pre-flight health check BEFORE modifying dynamic API base URL
      let healthRes: Response;
      try {
        healthRes = await fetchWithTimeout(`${parsed.apiBaseUrl}/health`, {
          method: 'GET',
          headers: { Accept: 'application/json' },
        });
      } catch (netErr: any) {
        throw new Error(
          netErr?.name === 'AbortError'
            ? `Timeout nel contattare ${parsed.serverUrl}. Verifica che il server Docker sia avviato e raggiungibile.`
            : `Impossibile raggiungere ${parsed.serverUrl}. Controlla Wi-Fi, VPN o URL del server.`,
        );
      }

      if (!healthRes.ok) {
        throw new Error(
          `Il server ${parsed.serverUrl} ha risposto con stato ${healthRes.status} su /health.`,
        );
      }

      // 2. Exchange short-lived pairing code for JWT access + refresh tokens
      setStatusMessage('Scambio codice di pairing sicuro...');
      const deviceName =
        Platform.OS === 'ios'
          ? 'HaruKaizen iOS'
          : Platform.OS === 'android'
            ? 'HaruKaizen Android'
            : 'HaruKaizen Mobile';

      const exchangeRes = await fetchWithTimeout(
        `${parsed.apiBaseUrl}/auth/pairing/exchange`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            code: parsed.code,
            deviceName,
          }),
        },
      );

      const rawJson = await exchangeRes.json().catch(() => null);
      if (!exchangeRes.ok) {
        const apiMsg =
          rawJson?.error?.message ||
          rawJson?.message ||
          `Codice di pairing rifiutato (HTTP ${exchangeRes.status}).`;
        throw new Error(apiMsg);
      }

      const payload =
        rawJson && typeof rawJson === 'object' && rawJson.data?.accessToken
          ? rawJson.data
          : rawJson;

      const accessToken =
        typeof payload?.accessToken === 'string' ? payload.accessToken.trim() : '';
      const refreshToken =
        typeof payload?.refreshToken === 'string' ? payload.refreshToken.trim() : null;
      const user = payload?.user ?? null;

      if (!accessToken) {
        throw new Error('Risposta pairing non valida: accessToken mancante.');
      }

      const session: ExchangedSession = {
        parsed,
        accessToken,
        refreshToken,
        user,
      };

      // 3. Guard account mismatch before merging existing local SQLite data
      const authState = useAuthStore.getState();
      const existingPairedUserId =
        authState.pairedUserId ??
        (isDatabaseInitialized() ? getSettings().pairedUserId : null);
      const existingPairedEmail =
        authState.pairedEmail ??
        (isDatabaseInitialized() ? getSettings().pairedEmail : null);

      if (
        existingPairedUserId &&
        user?.id &&
        existingPairedUserId !== user.id
      ) {
        if (!mountedRef.current) return;
        setIsBusy(false);
        setStatusMessage(null);
        setMismatchSession({
          session,
          existingEmail: existingPairedEmail,
        });
        return;
      }

      await commitPairingSession(session, false);
    } catch (err: any) {
      if (!mountedRef.current) return;
      setIsBusy(false);
      setStatusMessage(null);
      setErrorMessage(
        err?.message || 'Errore imprevisto durante il pairing con il server.',
      );
    }
  };

  const handleBarcodeScanned = (event: BarcodeScanningResult) => {
    if (scanLocked || isBusy || mismatchSession) return;
    setScanLocked(true);

    const parsed = parsePairingUri(event?.data ?? '');
    if (!parsed.ok) {
      setErrorMessage(parsed.error);
      return;
    }

    void executePairingFlow(parsed.data);
  };

  const handleManualSubmit = () => {
    if (isBusy) return;
    setErrorMessage(null);

    const uriCandidate = manualUri.trim();
    if (uriCandidate) {
      const parsed = parsePairingUri(uriCandidate);
      if (!parsed.ok) {
        setErrorMessage(parsed.error);
        return;
      }
      void executePairingFlow(parsed.data);
      return;
    }

    const serverCheck = validateServerUrl(manualServer);
    if (!serverCheck.ok) {
      setErrorMessage(serverCheck.error);
      return;
    }
    const trimmedCode = manualCode.trim();
    if (!trimmedCode || trimmedCode.length < 4 || /\s/.test(trimmedCode)) {
      setErrorMessage('Inserisci un codice di pairing valido.');
      return;
    }

    void executePairingFlow({
      version: '1',
      serverUrl: serverCheck.serverUrl,
      apiBaseUrl: serverCheck.apiBaseUrl,
      code: trimmedCode,
    });
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={isBusy ? undefined : onClose}
    >
      <KeyboardAvoidingView
        style={[styles.container, { backgroundColor: colors.background }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View
          style={[
            styles.header,
            { backgroundColor: colors.surface, borderBottomColor: colors.cardBorder },
          ]}
        >
          <View style={styles.headerTitleRow}>
            <ShieldCheckIcon size={22} color={colors.primary} />
            <Text style={[styles.headerTitle, { color: colors.text }]}>
              Collega Server Docker
            </Text>
          </View>
          <TouchableOpacity
            onPress={onClose}
            disabled={isBusy}
            style={[
              styles.closeBtn,
              {
                backgroundColor: colors.cardContainer,
                borderColor: colors.cardBorder,
                opacity: isBusy ? 0.5 : 1,
              },
            ]}
          >
            <Text style={[styles.closeBtnText, { color: colors.textMuted }]}>
              Chiudi
            </Text>
          </TouchableOpacity>
        </View>

        <View
          style={[
            styles.tabBar,
            { backgroundColor: colors.cardContainer, borderColor: colors.cardBorder },
          ]}
        >
          <TouchableOpacity
            style={[
              styles.tabButton,
              tab === 'qr' && { backgroundColor: colors.card },
            ]}
            onPress={() => {
              setTab('qr');
              setErrorMessage(null);
            }}
            disabled={isBusy}
          >
            <Text
              style={[
                styles.tabText,
                { color: tab === 'qr' ? colors.primary : colors.textMuted },
              ]}
            >
              Scansiona QR
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.tabButton,
              tab === 'manual' && { backgroundColor: colors.card },
            ]}
            onPress={() => {
              setTab('manual');
              setErrorMessage(null);
            }}
            disabled={isBusy}
          >
            <Text
              style={[
                styles.tabText,
                { color: tab === 'manual' ? colors.primary : colors.textMuted },
              ]}
            >
              Inserimento manuale
            </Text>
          </TouchableOpacity>
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {mismatchSession ? (
            <View
              style={[
                styles.card,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.warning,
                },
              ]}
            >
              <Text style={[styles.cardTitle, { color: colors.text }]}>
                Account diverso rilevato
              </Text>
              <Text style={[styles.cardBody, { color: colors.textMuted }]}>
                Questo telefono contiene dati associati in precedenza a{' '}
                <Text style={{ fontWeight: '700', color: colors.text }}>
                  {mismatchSession.existingEmail || 'un altro account'}
                </Text>
                . Stai collegando{' '}
                <Text style={{ fontWeight: '700', color: colors.text }}>
                  {mismatchSession.session.user?.email || 'un nuovo account'}
                </Text>
                .
              </Text>
              <Text style={[styles.cardHint, { color: colors.textDim }]}>
                Scegli se sostituire i dati locali con quelli del nuovo server o unire i dati salvati sul telefono.
              </Text>

              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
                onPress={() => commitPairingSession(mismatchSession.session, true)}
                disabled={isBusy}
              >
                <Text style={[styles.primaryBtnText, { color: colors.onPrimary }]}>
                  Sostituisci dati locali
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.secondaryBtn,
                  {
                    backgroundColor: colors.primarySoft,
                    borderColor: colors.primary,
                  },
                ]}
                onPress={() => commitPairingSession(mismatchSession.session, false)}
                disabled={isBusy}
              >
                <Text style={[styles.secondaryBtnText, { color: colors.primary }]}>
                  Unisci comunque i dati locali
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.textBtn}
                onPress={() => {
                  setMismatchSession(null);
                  setScanLocked(false);
                }}
                disabled={isBusy}
              >
                <Text style={[styles.textBtnLabel, { color: colors.textMuted }]}>
                  Annulla collegamento
                </Text>
              </TouchableOpacity>
            </View>
          ) : tab === 'qr' ? (
            <View
              style={[
                styles.card,
                { backgroundColor: colors.card, borderColor: colors.cardBorder },
              ]}
            >
              <Text style={[styles.cardTitle, { color: colors.text }]}>
                Inquadra il QR dalla Web App HaruKaizen
              </Text>
              <Text style={[styles.cardBody, { color: colors.textMuted }]}>
                Apri HaruKaizen sul browser del tuo computer o server → Impostazioni → Collega Dispositivo Mobile.
              </Text>

              {!permission ? (
                <View style={styles.permissionBox}>
                  <ActivityIndicator color={colors.primary} />
                </View>
              ) : !permission.granted ? (
                <View
                  style={[
                    styles.permissionBox,
                    {
                      backgroundColor: colors.cardContainer,
                      borderColor: colors.cardBorder,
                    },
                  ]}
                >
                  <Text style={[styles.permissionText, { color: colors.textMuted }]}>
                    Consenti l&apos;uso della fotocamera per inquadrare il codice QR, oppure usa l&apos;inserimento manuale qui sopra.
                  </Text>
                  <TouchableOpacity
                    style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
                    onPress={() => requestPermission()}
                  >
                    <Text style={[styles.primaryBtnText, { color: colors.onPrimary }]}>
                      Abilita Fotocamera
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={styles.cameraWrapper}>
                  <CameraView
                    style={styles.camera}
                    facing="back"
                    barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                    onBarcodeScanned={scanLocked ? undefined : handleBarcodeScanned}
                  />
                  <View style={styles.reticleOverlay} pointerEvents="none">
                    <View
                      style={[
                        styles.reticleBox,
                        { borderColor: colors.primary },
                      ]}
                    />
                  </View>
                </View>
              )}

              {scanLocked && !isBusy && (
                <TouchableOpacity
                  style={[
                    styles.secondaryBtn,
                    {
                      backgroundColor: colors.primarySoft,
                      borderColor: colors.primary,
                      marginTop: 12,
                    },
                  ]}
                  onPress={() => {
                    setScanLocked(false);
                    setErrorMessage(null);
                  }}
                >
                  <Text style={[styles.secondaryBtnText, { color: colors.primary }]}>
                    Riprova scansione QR
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          ) : (
            <View
              style={[
                styles.card,
                { backgroundColor: colors.card, borderColor: colors.cardBorder },
              ]}
            >
              <Text style={[styles.cardTitle, { color: colors.text }]}>
                Collegamento manuale
              </Text>
              <Text style={[styles.cardBody, { color: colors.textMuted }]}>
                Incolla l&apos;URI completo harukaizen://pair?... oppure inserisci indirizzo del server e codice di pairing.
              </Text>

              <Text style={[styles.label, { color: colors.textMuted }]}>
                URI di pairing completo (opzionale)
              </Text>
              <TextInput
                value={manualUri}
                onChangeText={setManualUri}
                placeholder="harukaizen://pair?v=1&server=https://...&code=..."
                placeholderTextColor={colors.textDim}
                autoCapitalize="none"
                autoCorrect={false}
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.cardBorder,
                    color: colors.text,
                  },
                ]}
              />

              <View style={styles.dividerRow}>
                <View style={[styles.dividerLine, { backgroundColor: colors.cardBorder }]} />
                <Text style={[styles.dividerLabel, { color: colors.textDim }]}>oppure</Text>
                <View style={[styles.dividerLine, { backgroundColor: colors.cardBorder }]} />
              </View>

              <Text style={[styles.label, { color: colors.textMuted }]}>
                URL del server Docker
              </Text>
              <TextInput
                value={manualServer}
                onChangeText={setManualServer}
                placeholder="https://kaizen.miodominio.it oppure http://192.168.1.50:3000"
                placeholderTextColor={colors.textDim}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.cardBorder,
                    color: colors.text,
                  },
                ]}
              />

              <Text style={[styles.label, { color: colors.textMuted }]}>
                Codice di pairing
              </Text>
              <TextInput
                value={manualCode}
                onChangeText={setManualCode}
                placeholder="Es. HK-8492-XZ"
                placeholderTextColor={colors.textDim}
                autoCapitalize="none"
                autoCorrect={false}
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.cardBorder,
                    color: colors.text,
                  },
                ]}
              />

              <TouchableOpacity
                style={[
                  styles.primaryBtn,
                  { backgroundColor: colors.primary, opacity: isBusy ? 0.7 : 1 },
                ]}
                onPress={handleManualSubmit}
                disabled={isBusy}
              >
                <Text style={[styles.primaryBtnText, { color: colors.onPrimary }]}>
                  Verifica e Collega Server
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {statusMessage && (
            <View
              style={[
                styles.feedbackCard,
                {
                  backgroundColor: colors.primarySoft,
                  borderColor: colors.primary,
                },
              ]}
            >
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={[styles.feedbackText, { color: colors.text }]}>
                {statusMessage}
              </Text>
            </View>
          )}

          {errorMessage && (
            <View
              style={[
                styles.feedbackCard,
                {
                  backgroundColor: colors.dangerSoft,
                  borderColor: colors.danger,
                },
              ]}
            >
              <Text style={[styles.feedbackText, { color: colors.danger }]}>
                {errorMessage}
              </Text>
            </View>
          )}

          <View
            style={[
              styles.infoNote,
              { backgroundColor: colors.cardContainer, borderColor: colors.cardBorder },
            ]}
          >
            <SparklesIcon size={16} color={colors.primary} />
            <Text style={[styles.infoNoteText, { color: colors.textMuted }]}>
              Tutti i pasti, le pesate, gli allenamenti e le foto già salvati sul telefono verranno uniti automaticamente al tuo server.
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: Platform.OS === 'ios' ? 54 : 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  closeBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  closeBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  tabBar: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginTop: 14,
    padding: 4,
    borderRadius: 14,
    borderWidth: 1,
    gap: 6,
  },
  tabButton: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    alignItems: 'center',
  },
  tabText: {
    fontSize: 13,
    fontWeight: '600',
  },
  scrollContent: {
    padding: 16,
    gap: 14,
    paddingBottom: 36,
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  cardBody: {
    fontSize: 13,
    lineHeight: 19,
  },
  cardHint: {
    fontSize: 12,
    lineHeight: 17,
  },
  permissionBox: {
    padding: 20,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    gap: 12,
    marginTop: 6,
  },
  permissionText: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  cameraWrapper: {
    height: 290,
    borderRadius: 16,
    overflow: 'hidden',
    position: 'relative',
    marginTop: 6,
    backgroundColor: '#0E1210',
  },
  camera: {
    flex: 1,
  },
  reticleOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reticleBox: {
    width: 190,
    height: 190,
    borderRadius: 20,
    borderWidth: 2.5,
    backgroundColor: 'transparent',
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 4,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginVertical: 4,
  },
  dividerLine: {
    flex: 1,
    height: 1,
  },
  dividerLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  primaryBtn: {
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 16,
    alignItems: 'center',
    marginTop: 6,
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
  secondaryBtn: {
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  secondaryBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
  textBtn: {
    paddingVertical: 10,
    alignItems: 'center',
  },
  textBtnLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  feedbackCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  feedbackText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
  },
  infoNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  infoNoteText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
  },
});
