import React, { useMemo, useRef, useState } from 'react';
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
  IdentityVerificationError,
  classifyTwoFactorError,
  extractApiErrorDetails,
  parseLoginResponse,
  resolveAuthenticatedLoginUser,
  revokeUnpersistedRefreshToken,
  validateTwoFactorCode,
  type AuthenticatedLoginUser,
  type TwoFactorInputMode,
} from '../../src/services/mobileLoginFlow';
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

  // Stato verifica in 2 passaggi (TOTP / Recovery Code)
  const [twoFactorToken, setTwoFactorToken] = useState<string | null>(null);
  const [twoFactorMode, setTwoFactorMode] = useState<TwoFactorInputMode>('totp');
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [twoFactorError, setTwoFactorError] = useState<string | null>(null);
  const [step1Banner, setStep1Banner] = useState<string | null>(null);
  const [isFocusedTwoFactor, setIsFocusedTwoFactor] = useState(false);

  // Lock sincrono anti doppio-submit per non bruciare token monouso (ALTCHA / jti 2FA)
  const isSubmittingRef = useRef(false);
  const twoFactorInputRef = useRef<React.ComponentRef<typeof TextInput> | null>(null);

  const resetAltchaChallenge = () => {
    setAltchaPayload('');
    setAltchaResetKey((k) => k + 1);
  };

  const resetTwoFactorToStep1 = (options?: {
    clearPassword?: boolean;
    bannerMessage?: string | null;
  }) => {
    setTwoFactorToken(null);
    setTwoFactorMode('totp');
    setTwoFactorCode('');
    setTwoFactorError(null);
    if (options?.clearPassword) {
      setPassword('');
    }
    setStep1Banner(options?.bannerMessage ?? null);
    resetAltchaChallenge();
  };

  const finalizeAuthenticatedLogin = async (
    token: string,
    refreshToken: string | null,
    user: AuthenticatedLoginUser | null,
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

  const handleAuthenticatedSession = async (
    accessToken: string,
    refreshToken: string | null,
    responseUser: AuthenticatedLoginUser | null,
    source: 'step1' | 'step2',
  ) => {
    const authState = useAuthStore.getState();
    const dbSettings = isDatabaseInitialized() ? getSettings() : null;
    const existingPairedUserId =
      authState.pairedUserId ?? dbSettings?.pairedUserId ?? null;
    const existingPairedEmail =
      authState.pairedEmail ?? dbSettings?.pairedEmail ?? null;

    const resolved = await resolveAuthenticatedLoginUser({
      apiBaseUrl: API_BASE_URL,
      accessToken,
      refreshToken,
      responseUser,
      existingPairedUserId,
    });

    if (resolved.requiresAccountSwitchPrompt) {
      let decisionHandled = false;
      const runFinalize = (replaceLocalData: boolean) => {
        if (decisionHandled) return;
        decisionHandled = true;
        void finalizeAuthenticatedLogin(
          accessToken,
          refreshToken,
          resolved.user,
          replaceLocalData,
        ).catch((finalizeErr: unknown) => {
          const msg =
            extractApiErrorDetails(finalizeErr).message ||
            "Impossibile completare l'accesso. Riprova.";
          if (source === 'step2') {
            resetTwoFactorToStep1({ clearPassword: false, bannerMessage: msg });
          } else {
            resetAltchaChallenge();
          }
          Alert.alert('Accesso non riuscito', msg);
        });
      };

      Alert.alert(
        'Account diverso rilevato',
        `Questo telefono contiene dati collegati in precedenza a ${existingPairedEmail || 'un altro account'}. Vuoi sostituire i dati locali con quelli del nuovo account oppure unirli?`,
        [
          {
            text: 'Annulla',
            style: 'cancel',
            onPress: () => {
              if (decisionHandled) return;
              decisionHandled = true;
              void revokeUnpersistedRefreshToken({
                apiBaseUrl: API_BASE_URL,
                refreshToken,
              });
              if (source === 'step2') {
                resetTwoFactorToStep1({
                  clearPassword: false,
                  bannerMessage: null,
                });
              } else {
                resetAltchaChallenge();
              }
            },
          },
          {
            text: 'Sostituisci dati',
            style: 'destructive',
            onPress: () => runFinalize(true),
          },
          {
            text: 'Unisci dati',
            onPress: () => runFinalize(false),
          },
        ],
        { cancelable: false },
      );
      return;
    }

    await finalizeAuthenticatedLogin(
      accessToken,
      refreshToken,
      resolved.user,
      false,
    );
  };

  const handleLogin = async () => {
    if (isSubmittingRef.current) return;

    if (!email.trim() || !password.trim()) {
      Alert.alert('Campi mancanti', 'Inserisci sia email che password.');
      return;
    }

    isSubmittingRef.current = true;
    setStep1Banner(null);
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

      const parsed = parseLoginResponse(response.data);
      if (parsed.kind === 'two_factor_required') {
        setTwoFactorToken(parsed.twoFactorToken);
        setTwoFactorMode('totp');
        setTwoFactorCode('');
        setTwoFactorError(null);
        setStep1Banner(null);
        setTimeout(() => {
          twoFactorInputRef.current?.focus();
        }, 50);
        return;
      }

      await handleAuthenticatedSession(
        parsed.accessToken,
        parsed.refreshToken,
        parsed.user,
        'step1',
      );
    } catch (err: unknown) {
      const msg =
        extractApiErrorDetails(err).message ||
        'Credenziali non valide o errore di connessione al server.';
      // Il token ALTCHA è monouso: rigenera subito una nuova sfida valida
      resetAltchaChallenge();
      Alert.alert('Accesso non riuscito', msg);
      await hapticFeedback.warning();
    } finally {
      isSubmittingRef.current = false;
      setIsLoading(false);
    }
  };

  const handleTwoFactorSubmit = async () => {
    if (isSubmittingRef.current || !twoFactorToken) return;

    const validation = validateTwoFactorCode(twoFactorCode, twoFactorMode);
    if (!validation.valid) {
      setTwoFactorError(validation.message);
      twoFactorInputRef.current?.focus();
      return;
    }

    isSubmittingRef.current = true;
    setIsLoading(true);
    setTwoFactorError(null);
    let shouldRefocusTwoFactor = false;
    await hapticFeedback.medium();

    try {
      const response = await apiClient.post('/auth/login/2fa', {
        twoFactorToken,
        code: validation.normalizedCode,
      });

      const parsed = parseLoginResponse(response.data);
      if (parsed.kind !== 'authenticated') {
        throw new Error('Risposta 2FA inattesa dal server.');
      }

      await handleAuthenticatedSession(
        parsed.accessToken,
        parsed.refreshToken,
        parsed.user,
        'step2',
      );
    } catch (err: unknown) {
      if (err instanceof IdentityVerificationError) {
        // Il jti monouso è già stato consumato e la nuova sessione è stata revocata: torna allo step 1.
        resetTwoFactorToStep1({
          clearPassword: true,
          bannerMessage: err.message,
        });
        await hapticFeedback.warning();
        return;
      }

      const classified = classifyTwoFactorError(err);
      if (classified.action === 'reset_to_step1') {
        resetTwoFactorToStep1({
          clearPassword: true,
          bannerMessage: classified.message,
        });
      } else {
        setTwoFactorError(classified.message);
        if (classified.clearCode) {
          setTwoFactorCode('');
        }
        shouldRefocusTwoFactor = true;
      }
      await hapticFeedback.warning();
    } finally {
      isSubmittingRef.current = false;
      setIsLoading(false);
      if (shouldRefocusTwoFactor) {
        setTimeout(() => {
          twoFactorInputRef.current?.focus();
        }, 50);
      }
    }
  };

  const handleToggleTwoFactorMode = () => {
    if (isLoading || isSubmittingRef.current) return;
    setTwoFactorMode((prev) => (prev === 'totp' ? 'recovery' : 'totp'));
    setTwoFactorCode('');
    setTwoFactorError(null);
    setTimeout(() => {
      twoFactorInputRef.current?.focus();
    }, 50);
  };

  const handleTwoFactorBack = () => {
    if (isLoading || isSubmittingRef.current) return;
    resetTwoFactorToStep1({ clearPassword: false, bannerMessage: null });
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
          {twoFactorToken !== null ? (
            <View testID="login-2fa-step">
              <Text style={styles.cardHeader}>Verifica in 2 passaggi</Text>
              <Text style={styles.cardSubheader}>
                {twoFactorMode === 'totp'
                  ? 'Inserisci il codice a 6 cifre generato dalla tua app authenticator.'
                  : 'Inserisci uno dei tuoi codici di recupero monouso (es. XXXX-XXXX).'}
              </Text>

              {twoFactorError ? (
                <View
                  testID="login-2fa-error"
                  style={[
                    styles.pingResultBox,
                    styles.pingResultError,
                    styles.twoFactorErrorBox,
                  ]}
                >
                  <Text style={[styles.pingResultText, styles.pingResultTextError]}>
                    {twoFactorError}
                  </Text>
                </View>
              ) : null}

              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>
                  {twoFactorMode === 'totp'
                    ? 'Codice authenticator (6 cifre)'
                    : 'Codice di recupero'}
                </Text>
                <TextInput
                  key={twoFactorMode}
                  ref={twoFactorInputRef}
                  testID="login-2fa-code-input"
                  style={[
                    styles.textInput,
                    styles.twoFactorInput,
                    isFocusedTwoFactor && styles.textInputFocused,
                  ]}
                  value={twoFactorCode}
                  onChangeText={(text) => {
                    setTwoFactorCode(
                      twoFactorMode === 'totp'
                        ? text.replace(/\D/g, '')
                        : text.toUpperCase(),
                    );
                    if (twoFactorError) {
                      setTwoFactorError(null);
                    }
                  }}
                  placeholder={twoFactorMode === 'totp' ? '123456' : 'XXXX-XXXX'}
                  placeholderTextColor={colors.textDim}
                  keyboardType={twoFactorMode === 'totp' ? 'number-pad' : 'default'}
                  autoCapitalize={twoFactorMode === 'totp' ? 'none' : 'characters'}
                  autoCorrect={false}
                  maxLength={twoFactorMode === 'totp' ? 6 : 16}
                  textContentType="oneTimeCode"
                  autoComplete="one-time-code"
                  editable={!isLoading}
                  returnKeyType="done"
                  onSubmitEditing={() => {
                    void handleTwoFactorSubmit();
                  }}
                  onFocus={() => setIsFocusedTwoFactor(true)}
                  onBlur={() => setIsFocusedTwoFactor(false)}
                />
              </View>

              <TouchableOpacity
                testID="login-2fa-mode-toggle"
                style={styles.twoFactorModeToggleBtn}
                disabled={isLoading}
                onPress={handleToggleTwoFactorMode}
                activeOpacity={0.8}
              >
                <Text style={styles.twoFactorModeToggleText}>
                  {twoFactorMode === 'totp'
                    ? 'Usa codice di recupero'
                    : 'Usa codice app authenticator (6 cifre)'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                testID="login-2fa-submit-btn"
                style={[
                  styles.btnSignIn,
                  isLoading && styles.btnSignInDisabled,
                ]}
                disabled={isLoading}
                onPress={() => {
                  void handleTwoFactorSubmit();
                }}
                activeOpacity={0.85}
              >
                {isLoading ? (
                  <ActivityIndicator color={colors.onPrimary} />
                ) : (
                  <Text style={styles.btnSignInText}>Conferma accesso</Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                testID="login-2fa-back-btn"
                style={styles.welcomeBackBtn}
                disabled={isLoading}
                onPress={handleTwoFactorBack}
                activeOpacity={0.8}
              >
                <Text style={styles.welcomeBackText}>
                  ← Torna a email e password
                </Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              <Text style={styles.cardHeader}>Bentornato</Text>
              <Text style={styles.cardSubheader}>
                Accedi con il tuo account per riprendere il percorso.
              </Text>

              {step1Banner ? (
                <View style={styles.warningBannerBox}>
                  <Text style={styles.warningBannerText}>{step1Banner}</Text>
                </View>
              ) : null}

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
            </>
          )}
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
    twoFactorErrorBox: {
      marginBottom: 14,
    },
    twoFactorInput: {
      letterSpacing: 3,
      fontWeight: '700',
      textAlign: 'center',
      fontSize: 18,
    },
    twoFactorModeToggleBtn: {
      alignItems: 'center',
      paddingVertical: 6,
      marginBottom: 8,
    },
    twoFactorModeToggleText: {
      color: colors.primary,
      fontSize: 13,
      fontWeight: '600',
    },
    warningBannerBox: {
      backgroundColor: colors.secondaryContainer,
      borderWidth: 1,
      borderColor: colors.warning,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
      marginBottom: 16,
    },
    warningBannerText: {
      color: colors.warning,
      fontSize: 12,
      fontWeight: '600',
      lineHeight: 17,
    },
  });
