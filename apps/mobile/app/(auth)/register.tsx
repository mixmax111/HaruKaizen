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
import { apiClient, setAuthTokens } from '../../src/services/api';
import { mergeStandaloneToCloud } from '../../src/services/offlineSyncQueue';
import { isDatabaseInitialized } from '../../src/db/client';
import { upsertLocalProfile } from '../../src/db/repositories/profileRepository';
import { useAuthStore } from '../../src/stores/authStore';
import { hapticFeedback } from '../../src/utils/haptics';
import { AltchaChallenge } from '../../src/components/auth/AltchaChallenge';
import { solveAltcha, AltchaChallenge as IAltchaChallenge } from '../../src/utils/altchaSolver';
import { ThemeColors, useThemeColors, useThemeStore } from '../../src/stores/themeStore';
import { MoonIcon, SakuraIcon, SunIcon } from '../../src/components/ZenIcons';

export default function MobileRegisterScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const toggleTheme = useThemeStore((state) => state.toggleTheme);
  const styles = useMemo(() => createStyles(colors), [colors]);

  // Credenziali
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Biometria opzionale
  const [heightCm, setHeightCm] = useState('');
  const [weightKg, setWeightKg] = useState('');
  const [sex, setSex] = useState<'M' | 'F'>('M');
  const [lifestyleMultiplier, setLifestyleMultiplier] = useState('1.55');

  // Stati UI
  const [isLoading, setIsLoading] = useState(false);
  const [isFocusedEmail, setIsFocusedEmail] = useState(false);
  const [isFocusedPassword, setIsFocusedPassword] = useState(false);
  const [isFocusedConfirm, setIsFocusedConfirm] = useState(false);
  const [isFocusedHeight, setIsFocusedHeight] = useState(false);
  const [isFocusedWeight, setIsFocusedWeight] = useState(false);

  // Altcha PoW Verified Payload
  const [altchaPayload, setAltchaPayload] = useState<string>('');
  const [altchaResetKey, setAltchaResetKey] = useState<number>(0);

  const handleRegister = async () => {
    if (!email.trim() || !password.trim()) {
      Alert.alert('Campi mancanti', 'Inserisci email e password.');
      return;
    }

    if (password !== confirmPassword) {
      Alert.alert('Controllo password', 'Le password inserite non coincidono.');
      return;
    }

    if (password.length < 8) {
      Alert.alert('Password troppo breve', 'La password deve contenere almeno 8 caratteri.');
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

      // 1. Registrazione account base via central apiClient
      const response = await apiClient.post('/auth/register', {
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

      // 2. Salvataggio biometria se inserita (Altezza, Sesso, Indice di attività)
      // Eseguito prima di setAuthTokens per evitare che RootLayout smonti il flusso prima della fine del provisioning
      const patchData: Record<string, any> = {};
      const parsedHeight = Number(heightCm.trim().replace(',', '.'));
      if (heightCm.trim() && !isNaN(parsedHeight) && parsedHeight > 0) {
        patchData.heightCm = parsedHeight;
      }
      if (sex) patchData.sex = sex;
      if (lifestyleMultiplier) patchData.lifestyleMultiplier = Number(lifestyleMultiplier);

      if (Object.keys(patchData).length > 0) {
        try {
          await apiClient.patch('/users/me', patchData, {
            headers: { Authorization: `Bearer ${token}` },
          });
        } catch (e) {
          console.warn('Errore salvataggio biometria secondaria:', e);
        }
      }

      // 3. Salvataggio peso iniziale se inserito
      const parsedWeight = Number(weightKg.trim().replace(',', '.'));
      if (weightKg.trim() && !isNaN(parsedWeight) && parsedWeight > 0) {
        try {
          await apiClient.post(
            '/measurements',
            {
              weightKg: parsedWeight,
              recordedAt: new Date().toISOString(),
            },
            {
              headers: { Authorization: `Bearer ${token}` },
            },
          );
        } catch (e) {
          console.warn('Errore salvataggio peso iniziale:', e);
        }
      }

      // 4. Salva token in locale solo al termine del provisioning e fondi eventuali dati standalone
      await setAuthTokens(token, refreshToken || null);
      await useAuthStore
        .getState()
        .setPairingIdentity(user?.id ?? null, user?.email ?? email.trim());
      if (isDatabaseInitialized() && (user?.id || user?.email)) {
        try {
          upsertLocalProfile({
            serverUserId: user?.id ?? null,
            email: user?.email ?? email.trim(),
            role: user?.role || 'USER',
            syncStatus: 'SYNCED',
          });
        } catch {
          // Non-fatal
        }
      }
      await mergeStandaloneToCloud({ forceFullPull: true }).catch(() => undefined);

      await hapticFeedback.success();
      Alert.alert(
        'Profilo creato',
        'Il tuo profilo personale su HaruKaizen è pronto.',
        [{ text: 'Vai alla Panoramica', onPress: () => router.replace('/(tabs)') }]
      );
    } catch (err: any) {
      const msg =
        err.response?.data?.message ||
        err.response?.data?.error?.message ||
        err.message ||
        'Errore di connessione al server o registrazione non riuscita.';
      // Il token ALTCHA è monouso: rigenera subito una nuova sfida valida
      setAltchaPayload('');
      setAltchaResetKey((k) => k + 1);
      Alert.alert('Registrazione non riuscita', msg);
      await hapticFeedback.warning();
    } finally {
      setIsLoading(false);
    }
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
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() =>
              router.canGoBack() ? router.back() : router.replace('/(auth)/welcome')
            }
          >
            <Text style={styles.backBtnText}>← Indietro</Text>
          </TouchableOpacity>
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
            <SakuraIcon size={28} color={colors.tertiary} strokeWidth={1.75} />
          </View>
          <Text style={styles.brandTitle}>HaruKaizen</Text>
          <Text style={styles.brandSubtitle}>
            Crea il tuo spazio personale di benessere
          </Text>
        </View>

        {/* Main Card */}
        <View style={styles.card}>
          <Text style={styles.cardHeader}>Nuovo profilo</Text>
          <Text style={styles.cardSubheader}>
            Inserisci le tue credenziali e, se desideri, i tuoi dati iniziali.
          </Text>

          {/* Email Input */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Email *</Text>
            <TextInput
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
            <Text style={styles.fieldLabel}>Password *</Text>
            <TextInput
              style={[
                styles.textInput,
                isFocusedPassword && styles.textInputFocused,
              ]}
              value={password}
              onChangeText={setPassword}
              placeholder="Almeno 8 caratteri"
              placeholderTextColor={colors.textDim}
              secureTextEntry
              onFocus={() => setIsFocusedPassword(true)}
              onBlur={() => setIsFocusedPassword(false)}
            />
          </View>

          {/* Confirm Password */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Conferma password *</Text>
            <TextInput
              style={[
                styles.textInput,
                isFocusedConfirm && styles.textInputFocused,
              ]}
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              placeholder="Ripeti la password"
              placeholderTextColor={colors.textDim}
              secureTextEntry
              onFocus={() => setIsFocusedConfirm(true)}
              onBlur={() => setIsFocusedConfirm(false)}
            />
          </View>

          {/* Sezione Biometria */}
          <View style={styles.dividerRow}>
            <View style={styles.dividerLine} />
            <Text style={styles.sectionDivider}>Dati fisici opzionali</Text>
            <View style={styles.dividerLine} />
          </View>

          <View style={styles.rowFields}>
            {/* Altezza */}
            <View style={[styles.fieldGroup, { flex: 1 }]}>
              <Text style={styles.fieldLabel}>Altezza (cm)</Text>
              <TextInput
                style={[
                  styles.textInput,
                  isFocusedHeight && styles.textInputFocused,
                ]}
                value={heightCm}
                onChangeText={setHeightCm}
                placeholder="175"
                placeholderTextColor={colors.textDim}
                keyboardType="decimal-pad"
                onFocus={() => setIsFocusedHeight(true)}
                onBlur={() => setIsFocusedHeight(false)}
              />
            </View>

            {/* Peso */}
            <View style={[styles.fieldGroup, { flex: 1 }]}>
              <Text style={styles.fieldLabel}>Peso (kg)</Text>
              <TextInput
                style={[
                  styles.textInput,
                  isFocusedWeight && styles.textInputFocused,
                ]}
                value={weightKg}
                onChangeText={setWeightKg}
                placeholder="72.5"
                placeholderTextColor={colors.textDim}
                keyboardType="decimal-pad"
                onFocus={() => setIsFocusedWeight(true)}
                onBlur={() => setIsFocusedWeight(false)}
              />
            </View>
          </View>

          {/* Sesso biologico */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Sesso biologico</Text>
            <View style={styles.sexButtonsRow}>
              <TouchableOpacity
                style={[
                  styles.sexBtn,
                  sex === 'M' && styles.sexBtnActive,
                ]}
                onPress={() => setSex('M')}
              >
                <Text style={[styles.sexBtnText, sex === 'M' && styles.sexBtnTextActive]}>
                  Maschio
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.sexBtn,
                  sex === 'F' && styles.sexBtnActive,
                ]}
                onPress={() => setSex('F')}
              >
                <Text style={[styles.sexBtnText, sex === 'F' && styles.sexBtnTextActive]}>
                  Femmina
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Livello di attività */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Livello di attività settimanale</Text>
            <View style={styles.activityGrid}>
              {[
                { label: 'Sedentario (1.2)', val: '1.2' },
                { label: 'Leggero · 1–3 volte/sett. (1.375)', val: '1.375' },
                { label: 'Moderato · 3–5 volte/sett. (1.55)', val: '1.55' },
                { label: 'Intenso · 6–7 volte/sett. (1.725)', val: '1.725' },
              ].map((opt) => (
                <TouchableOpacity
                  key={opt.val}
                  style={[
                    styles.activityChip,
                    lifestyleMultiplier === opt.val && styles.activityChipActive,
                  ]}
                  onPress={() => setLifestyleMultiplier(opt.val)}
                >
                  <Text
                    style={[
                      styles.activityChipText,
                      lifestyleMultiplier === opt.val && styles.activityChipTextActive,
                    ]}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Verifica Anti-Bot */}
          <AltchaChallenge
            isVerified={Boolean(altchaPayload)}
            resetKey={altchaResetKey}
            onVerified={(payload) => setAltchaPayload(payload)}
            onReset={() => setAltchaPayload('')}
          />

          {/* Sign Up Button */}
          <TouchableOpacity
            style={[
              styles.btnRegister,
              isLoading && styles.btnRegisterDisabled,
            ]}
            disabled={isLoading}
            onPress={handleRegister}
            activeOpacity={0.85}
          >
            {isLoading ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <Text style={styles.btnRegisterText}>Crea profilo</Text>
            )}
          </TouchableOpacity>

          {/* Switch to Login */}
          <TouchableOpacity
            style={styles.switchAuthBtn}
            onPress={() => router.replace('/(auth)/login')}
          >
            <Text style={styles.switchAuthText}>
              Hai già un profilo attivo?{' '}
              <Text style={styles.switchAuthLink}>Accedi</Text>
            </Text>
          </TouchableOpacity>
        </View>

        {/* Footer info */}
        <View style={styles.footer}>
          <Text style={styles.footerText}>
            I tuoi dati restano custoditi sul tuo server personale
          </Text>
        </View>
      </ScrollView>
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
      paddingTop: 48,
      paddingBottom: 40,
    },
    topBar: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 20,
    },
    backBtn: {
      paddingVertical: 6,
      paddingHorizontal: 12,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 999,
    },
    backBtnText: {
      color: colors.text,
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
      marginBottom: 22,
    },
    brandEmblem: {
      width: 56,
      height: 56,
      borderRadius: 18,
      backgroundColor: colors.sakuraSoft,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 10,
    },
    brandTitle: {
      color: colors.text,
      fontSize: 26,
      fontWeight: '700',
      letterSpacing: -0.4,
    },
    brandSubtitle: {
      color: colors.textMuted,
      fontSize: 14,
      marginTop: 4,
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
    dividerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginVertical: 14,
    },
    dividerLine: {
      flex: 1,
      height: 1,
      backgroundColor: colors.cardBorder,
    },
    sectionDivider: {
      color: colors.textDim,
      fontSize: 12,
      fontWeight: '600',
    },
    fieldGroup: {
      marginBottom: 14,
    },
    rowFields: {
      flexDirection: 'row',
      gap: 12,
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
      paddingVertical: 11,
      color: colors.text,
      fontSize: 15,
    },
    textInputFocused: {
      borderColor: colors.primary,
      borderWidth: 1.5,
      backgroundColor: colors.card,
    },
    sexButtonsRow: {
      flexDirection: 'row',
      gap: 10,
    },
    sexBtn: {
      flex: 1,
      paddingVertical: 11,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      backgroundColor: colors.surface,
      alignItems: 'center',
    },
    sexBtnActive: {
      borderColor: colors.primary,
      backgroundColor: colors.primarySoft,
    },
    sexBtnText: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '600',
    },
    sexBtnTextActive: {
      color: colors.primary,
      fontWeight: '700',
    },
    activityGrid: {
      gap: 8,
    },
    activityChip: {
      paddingVertical: 10,
      paddingHorizontal: 14,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      backgroundColor: colors.surface,
    },
    activityChipActive: {
      borderColor: colors.primary,
      backgroundColor: colors.primarySoft,
    },
    activityChipText: {
      color: colors.textMuted,
      fontSize: 13,
    },
    activityChipTextActive: {
      color: colors.primary,
      fontWeight: '600',
    },
    btnRegister: {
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
    btnRegisterDisabled: {
      opacity: 0.6,
    },
    btnRegisterText: {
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
    footer: {
      marginTop: 22,
      alignItems: 'center',
    },
    footerText: {
      color: colors.textDim,
      fontSize: 12,
      textAlign: 'center',
    },
  });
