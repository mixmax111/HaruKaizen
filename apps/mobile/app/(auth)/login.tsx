import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  API_BASE_URL,
  initApiBaseUrl,
  setDynamicApiBaseUrl,
  resetDynamicApiBaseUrl,
} from '../../src/config';
import { apiClient, setAuthTokens } from '../../src/services/api';
import {
  clearUserOwnedLocalData,
  mergeStandaloneToCloud,
} from '../../src/services/offlineSyncQueue';
import { isDatabaseInitialized } from '../../src/db/client';
import { upsertLocalProfile } from '../../src/db/repositories/profileRepository';
import { getSettings } from '../../src/db/repositories/settingsRepository';
import { useAuthStore } from '../../src/stores/authStore';
import { QrPairingModal } from '../../src/components/pairing/QrPairingModal';
import { hapticFeedback } from '../../src/utils/haptics';
import { AltchaChallenge } from '../../src/components/auth/AltchaChallenge';
import { solveAltcha, AltchaChallenge as IAltchaChallenge } from '../../src/utils/altchaSolver';
import { ThemeColors, useThemeColors, useThemeStore } from '../../src/stores/themeStore';
import {
  MoonIcon,
  SakuraIcon,
  SettingsIcon,
  ShieldCheckIcon,
  SunIcon,
} from '../../src/components/ZenIcons';

export default function MobileLoginScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const toggleTheme = useThemeStore((state) => state.toggleTheme);
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isFocusedEmail, setIsFocusedEmail] = useState(false);
  const [isFocusedPassword, setIsFocusedPassword] = useState(false);
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);

  // Impostazioni server locale
  const [isConfigDrawerOpen, setIsConfigDrawerOpen] = useState(false);
  const [serverUrlInput, setServerUrlInput] = useState(API_BASE_URL);
  const [pingResult, setPingResult] = useState<string | null>(null);
  const [isTestingPing, setIsTestingPing] = useState(false);

  React.useEffect(() => {
    initApiBaseUrl().then((url) => setServerUrlInput(url));
  }, []);

  const handleTestPing = async () => {
    setIsTestingPing(true);
    setPingResult(null);
    try {
      let testEndpoint = serverUrlInput.trim().replace(/\/+$/, '');
      if (!testEndpoint.endsWith('/api/v1') && !testEndpoint.includes('/api/')) {
        testEndpoint = `${testEndpoint}/api/v1/health`;
      } else {
        testEndpoint = `${testEndpoint}/health`;
      }

      const res = await fetch(testEndpoint);
      if (res.ok) {
        const json = await res.json();
        const data = json?.data || json;
        setPingResult(`Raggiungibile: ${data?.dbEngine || 'Server attivo'} (${data?.dbLatencyMs ?? '<1'} ms)`);
        await hapticFeedback.success();
      } else {
        setPingResult(`Errore HTTP ${res.status}`);
        await hapticFeedback.warning();
      }
    } catch (e: any) {
      setPingResult(`Non raggiungibile: ${e.message || 'Verifica indirizzo o rete'}`);
      await hapticFeedback.warning();
    } finally {
      setIsTestingPing(false);
    }
  };

  const handleSaveEndpoint = async () => {
    const saved = await setDynamicApiBaseUrl(serverUrlInput);
    setServerUrlInput(saved);
    await hapticFeedback.success();
    Alert.alert('Indirizzo aggiornato', `L'app ora si connette a: ${saved}`);
    setIsConfigDrawerOpen(false);
  };

  const handleResetEndpoint = async () => {
    const def = await resetDynamicApiBaseUrl();
    setServerUrlInput(def);
    await hapticFeedback.light();
    Alert.alert('Indirizzo ripristinato', `Ripristinato valore predefinito: ${def}`);
  };

  // Payload ALTCHA verificato
  const [altchaPayload, setAltchaPayload] = useState<string>('');
  const [altchaResetKey, setAltchaResetKey] = useState<number>(0);

  const finalizeAuthenticatedLogin = async (
    token: string,
    refreshToken: string | null,
    user: { id?: string | null; email?: string | null; role?: string | null } | null,
    replaceLocalData: boolean,
  ) => {
    if (replaceLocalData) {
      await clearUserOwnedLocalData();
    }
    await setAuthTokens(token, refreshToken || null);
    await useAuthStore.getState().setPairingIdentity(user?.id ?? null, user?.email ?? email.trim());
    if (isDatabaseInitialized() && (user?.id || user?.email)) {
      try {
        upsertLocalProfile({
          serverUserId: user?.id ?? null,
          email: user?.email ?? email.trim(),
          role: user?.role || 'USER',
          syncStatus: 'SYNCED',
        });
      } catch {
        // Defer to sync pull
      }
    }
    await mergeStandaloneToCloud({ forceFullPull: true }).catch(() => undefined);
    await hapticFeedback.success();
    router.replace('/(tabs)');
  };

  const handleLogin = async () => {
    if (!email.trim() || !password.trim()) {
      Alert.alert('Campi mancanti', 'Inserisci sia email che password.');
      return;
    }

    setIsLoading(true);
    await hapticFeedback.medium();

    try {
      let payloadToSubmit = altchaPayload;

      // Se la verifica non è ancora pronta, calcolala al volo in background
      if (!payloadToSubmit) {
        try {
          const challengeRes = await apiClient.get('/auth/altcha-challenge', { timeout: 10000 });
          const challengeData: IAltchaChallenge = challengeRes.data?.data || challengeRes.data;
          if (!challengeData?.challenge) {
            throw new Error('Sfida di sicurezza non ricevuta dal server.');
          }
          const { base64Payload } = await solveAltcha(challengeData);
          payloadToSubmit = base64Payload;
          setAltchaPayload(base64Payload);
        } catch {
          throw new Error('Impossibile completare la verifica anti-bot. Controlla la connessione al server.');
        }
      }

      const response = await apiClient.post('/auth/login', {
        email: email.trim(),
        password,
        altchaPayload: payloadToSubmit,
      });

      const resData = response.data?.data || response.data;
      const token = resData?.accessToken;
      const refreshToken = resData?.refreshToken;
      const user = resData?.user ?? null;
      if (!token) {
        throw new Error('Nessun token di accesso ricevuto dal server.');
      }

      const authState = useAuthStore.getState();
      const existingPairedUserId =
        authState.pairedUserId ??
        (isDatabaseInitialized() ? getSettings().pairedUserId : null);

      if (existingPairedUserId && user?.id && existingPairedUserId !== user.id) {
        Alert.alert(
          'Account diverso rilevato',
          `Questo telefono contiene dati collegati in precedenza a ${authState.pairedEmail || 'un altro account'}. Vuoi sostituire i dati locali con quelli del nuovo account oppure unirli?`,
          [
            { text: 'Annulla', style: 'cancel' },
            {
              text: 'Sostituisci dati',
              style: 'destructive',
              onPress: () => {
                void finalizeAuthenticatedLogin(token, refreshToken || null, user, true);
              },
            },
            {
              text: 'Unisci dati',
              onPress: () => {
                void finalizeAuthenticatedLogin(token, refreshToken || null, user, false);
              },
            },
          ],
        );
        return;
      }

      await finalizeAuthenticatedLogin(token, refreshToken || null, user, false);
    } catch (err: any) {
      const msg =
        err.response?.data?.message ||
        err.response?.data?.error?.message ||
        err.message ||
        'Credenziali non valide o errore di connessione al server.';
      // Il token ALTCHA è monouso: rigenera subito una nuova sfida valida
      setAltchaPayload('');
      setAltchaResetKey((k) => k + 1);
      Alert.alert('Accesso non riuscito', msg);
      await hapticFeedback.warning();
    } finally {
      setIsLoading(false);
    }
  };

  const handleContinueStandalone = async () => {
    await hapticFeedback.light();
    await useAuthStore.getState().enterStandaloneMode();
    router.replace('/(tabs)');
  };

  const handleToggleTheme = async () => {
    await hapticFeedback.light();
    await toggleTheme();
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {/* Top Bar */}
        <View style={styles.topBar}>
          <View style={styles.privacyPill}>
            <ShieldCheckIcon size={14} color={colors.primary} />
            <Text style={styles.privacyPillText}>Spazio privato locale</Text>
          </View>
          <TouchableOpacity
            style={styles.themeToggleBtn}
            onPress={handleToggleTheme}
            activeOpacity={0.8}
          >
            {colors.isDark ? (
              <SunIcon size={16} color={colors.secondary} />
            ) : (
              <MoonIcon size={16} color={colors.primary} />
            )}
            <Text style={styles.themeToggleText}>
              {colors.isDark ? 'Chiaro' : 'Scuro'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Brand & Subtitle */}
        <View style={styles.brandContainer}>
          <View style={styles.brandEmblem}>
            <SakuraIcon size={30} color={colors.tertiary} strokeWidth={1.75} />
          </View>
          <Text style={styles.brandTitle}>HaruKaizen</Text>
          <Text style={styles.brandSubtitle}>
            Allenamento, nutrizione ed equilibrio quotidiano
          </Text>
        </View>

        {/* Main Auth Card */}
        <View style={styles.card}>
          <Text style={styles.cardHeader}>Bentornato</Text>
          <Text style={styles.cardSubheader}>
            Accedi con il tuo account per riprendere il percorso.
          </Text>

          {/* Email Input */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Email</Text>
            <TextInput
              testID="login-email-input"
              style={[
                styles.textInput,
                isFocusedEmail && styles.textInputFocused,
              ]}
              value={email}
              onChangeText={setEmail}
              placeholder="nome@esempio.it"
              placeholderTextColor={colors.textDim}
              autoCapitalize="none"
              keyboardType="email-address"
              onFocus={() => setIsFocusedEmail(true)}
              onBlur={() => setIsFocusedEmail(false)}
            />
          </View>

          {/* Password Input */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Password</Text>
            <TextInput
              testID="login-password-input"
              style={[
                styles.textInput,
                isFocusedPassword && styles.textInputFocused,
              ]}
              value={password}
              onChangeText={setPassword}
              placeholder="Inserisci la tua password"
              placeholderTextColor={colors.textDim}
              secureTextEntry
              onFocus={() => setIsFocusedPassword(true)}
              onBlur={() => setIsFocusedPassword(false)}
            />
          </View>

          {/* Verifica Anti-Bot */}
          <AltchaChallenge
            isVerified={Boolean(altchaPayload)}
            resetKey={altchaResetKey}
            onVerified={(payload) => setAltchaPayload(payload)}
            onReset={() => setAltchaPayload('')}
          />

          {/* Sign In Button */}
          <TouchableOpacity
            testID="login-submit-btn"
            style={[
              styles.btnSignIn,
              isLoading && styles.btnSignInDisabled,
            ]}
            disabled={isLoading}
            onPress={handleLogin}
            activeOpacity={0.85}
          >
            {isLoading ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <Text style={styles.btnSignInText}>Accedi</Text>
            )}
          </TouchableOpacity>

          {/* Switch to Register */}
          <TouchableOpacity
            style={styles.switchAuthBtn}
            onPress={() => router.push('/(auth)/register')}
          >
            <Text style={styles.switchAuthText}>
              Non hai ancora un profilo?{' '}
              <Text style={styles.switchAuthLink}>Crea account</Text>
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.qrShortcutBtn}
            onPress={() => setIsQrModalOpen(true)}
            activeOpacity={0.85}
          >
            <Text style={styles.qrShortcutText}>Collega tramite QR (Da Web App)</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.standaloneShortcutBtn}
            onPress={handleContinueStandalone}
            activeOpacity={0.8}
          >
            <Text style={styles.standaloneShortcutText}>
              Inizia subito sul telefono (Senza server)
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.welcomeBackBtn}
            onPress={() => router.replace('/(auth)/welcome')}
          >
            <Text style={styles.welcomeBackText}>← Torna alla scelta iniziale</Text>
          </TouchableOpacity>
        </View>

        {/* Collapsible Server Config Drawer */}
        <View style={styles.endpointDrawerContainer}>
          <TouchableOpacity
            style={styles.endpointToggleBtn}
            onPress={() => setIsConfigDrawerOpen((prev) => !prev)}
            activeOpacity={0.8}
          >
            <View style={styles.endpointToggleLeft}>
              <SettingsIcon size={15} color={colors.primary} />
              <Text style={styles.endpointToggleText}>Impostazioni server</Text>
            </View>
            <Text style={styles.endpointChevron}>
              {isConfigDrawerOpen ? 'Chiudi' : 'Configura'}
            </Text>
          </TouchableOpacity>

          {isConfigDrawerOpen && (
            <View style={styles.endpointCard}>
              <Text style={styles.endpointDesc}>
                Imposta l&apos;indirizzo IP della tua rete locale o il dominio personale del tuo server.
              </Text>

              <TextInput
                style={styles.endpointInput}
                value={serverUrlInput}
                onChangeText={setServerUrlInput}
                placeholder="http://192.168.1.100:8002/api/v1"
                placeholderTextColor={colors.textDim}
                autoCapitalize="none"
                autoCorrect={false}
              />

              {pingResult && (
                <View
                  style={[
                    styles.pingResultBox,
                    pingResult.startsWith('Raggiungibile')
                      ? styles.pingResultSuccess
                      : styles.pingResultError,
                  ]}
                >
                  <Text
                    style={[
                      styles.pingResultText,
                      pingResult.startsWith('Raggiungibile')
                        ? styles.pingResultTextSuccess
                        : styles.pingResultTextError,
                    ]}
                  >
                    {pingResult}
                  </Text>
                </View>
              )}

              <View style={styles.endpointActionsRow}>
                <TouchableOpacity
                  style={[styles.endpointBtn, styles.endpointBtnPing]}
                  disabled={isTestingPing}
                  onPress={handleTestPing}
                >
                  {isTestingPing ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <Text style={styles.endpointBtnTextPing}>Verifica</Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.endpointBtn, styles.endpointBtnSave]}
                  onPress={handleSaveEndpoint}
                >
                  <Text style={styles.endpointBtnTextSave}>Salva</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.endpointBtn, styles.endpointBtnReset]}
                  onPress={handleResetEndpoint}
                >
                  <Text style={styles.endpointBtnTextReset}>Ripristina</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>

        {/* Footer info */}
        <View style={styles.footer}>
          <Text style={styles.footerText}>
            I tuoi dati restano privati sul tuo server personale
          </Text>
          <Text style={styles.footerSubtext}>
            Server: {API_BASE_URL}
          </Text>
        </View>
      </ScrollView>

      <QrPairingModal
        visible={isQrModalOpen}
        onClose={() => setIsQrModalOpen(false)}
        initialServerUrl={serverUrlInput}
        onPaired={() => {
          router.replace('/(tabs)');
        }}
      />
    </KeyboardAvoidingView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    scrollContent: {
      padding: 20,
      paddingTop: 52,
      paddingBottom: 40,
      flexGrow: 1,
      justifyContent: 'center',
    },
    topBar: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 24,
    },
    privacyPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.primarySoft,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 999,
    },
    privacyPillText: {
      color: colors.primary,
      fontSize: 12,
      fontWeight: '600',
    },
    themeToggleBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 999,
    },
    themeToggleText: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '600',
    },
    brandContainer: {
      alignItems: 'center',
      marginBottom: 26,
    },
    brandEmblem: {
      width: 60,
      height: 60,
      borderRadius: 20,
      backgroundColor: colors.sakuraSoft,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 12,
    },
    brandTitle: {
      color: colors.text,
      fontSize: 28,
      fontWeight: '700',
      letterSpacing: -0.4,
    },
    brandSubtitle: {
      color: colors.textMuted,
      fontSize: 14,
      marginTop: 6,
      textAlign: 'center',
    },
    card: {
      backgroundColor: colors.card,
      borderRadius: 20,
      padding: 22,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: colors.isDark ? 0.3 : 1,
      shadowRadius: 14,
      elevation: 2,
    },
    cardHeader: {
      color: colors.text,
      fontSize: 20,
      fontWeight: '700',
      marginBottom: 4,
    },
    cardSubheader: {
      color: colors.textMuted,
      fontSize: 13,
      marginBottom: 18,
      lineHeight: 19,
    },
    fieldGroup: {
      marginBottom: 16,
    },
    fieldLabel: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '600',
      marginBottom: 7,
    },
    textInput: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 12,
      color: colors.text,
      fontSize: 15,
    },
    textInputFocused: {
      borderColor: colors.primary,
      borderWidth: 1.5,
      backgroundColor: colors.card,
    },
    btnSignIn: {
      backgroundColor: colors.primary,
      borderRadius: 16,
      paddingVertical: 15,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 8,
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: colors.isDark ? 0.25 : 0.2,
      shadowRadius: 8,
      elevation: 2,
    },
    btnSignInDisabled: {
      opacity: 0.6,
    },
    btnSignInText: {
      color: colors.onPrimary,
      fontSize: 15,
      fontWeight: '700',
    },
    switchAuthBtn: {
      marginTop: 18,
      alignItems: 'center',
    },
    switchAuthText: {
      color: colors.textMuted,
      fontSize: 13,
    },
    switchAuthLink: {
      color: colors.primary,
      fontWeight: '700',
    },
    endpointDrawerContainer: {
      marginTop: 18,
      marginBottom: 6,
    },
    endpointToggleBtn: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: 12,
      paddingHorizontal: 16,
      backgroundColor: colors.card,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    endpointToggleLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    endpointToggleText: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '600',
    },
    endpointChevron: {
      color: colors.primary,
      fontSize: 12,
      fontWeight: '600',
    },
    endpointCard: {
      marginTop: 10,
      backgroundColor: colors.card,
      borderRadius: 18,
      padding: 16,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      gap: 12,
    },
    endpointDesc: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 18,
    },
    endpointInput: {
      backgroundColor: colors.surface,
      color: colors.text,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 13,
    },
    pingResultBox: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 12,
      borderWidth: 1,
    },
    pingResultSuccess: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.cardBorderGlow,
    },
    pingResultError: {
      backgroundColor: colors.dangerSoft,
      borderColor: colors.danger,
    },
    pingResultText: {
      fontSize: 12,
      fontWeight: '500',
    },
    pingResultTextSuccess: {
      color: colors.primary,
    },
    pingResultTextError: {
      color: colors.danger,
    },
    endpointActionsRow: {
      flexDirection: 'row',
      gap: 8,
    },
    endpointBtn: {
      flex: 1,
      paddingVertical: 10,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    endpointBtnPing: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    endpointBtnTextPing: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '600',
    },
    endpointBtnSave: {
      backgroundColor: colors.primary,
    },
    endpointBtnTextSave: {
      color: colors.onPrimary,
      fontSize: 12,
      fontWeight: '700',
    },
    endpointBtnReset: {
      backgroundColor: colors.cardContainer,
    },
    endpointBtnTextReset: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    footer: {
      marginTop: 24,
      alignItems: 'center',
      gap: 4,
    },
    footerText: {
      color: colors.textMuted,
      fontSize: 12,
    },
    footerSubtext: {
      color: colors.textDim,
      fontSize: 11,
    },
    qrShortcutBtn: {
      marginTop: 12,
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: colors.primary,
      borderRadius: 14,
      paddingVertical: 12,
      alignItems: 'center',
    },
    qrShortcutText: {
      color: colors.primary,
      fontSize: 13,
      fontWeight: '700',
    },
    standaloneShortcutBtn: {
      marginTop: 8,
      backgroundColor: colors.cardContainer,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 14,
      paddingVertical: 11,
      alignItems: 'center',
    },
    standaloneShortcutText: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '600',
    },
    welcomeBackBtn: {
      marginTop: 10,
      alignItems: 'center',
      paddingVertical: 6,
    },
    welcomeBackText: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
  });
