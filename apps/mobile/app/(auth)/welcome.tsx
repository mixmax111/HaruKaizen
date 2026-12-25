import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { ExperienceMode } from '@harukaizen/shared';
import { QrPairingModal } from '../../src/components/pairing/QrPairingModal';
import {
  LeafIcon,
  MoonIcon,
  SakuraIcon,
  ShieldCheckIcon,
  SparklesIcon,
  SunIcon,
} from '../../src/components/ZenIcons';
import { initializeDatabase } from '../../src/db';
import { isDatabaseInitialized } from '../../src/db/client';
import { addMeasurement } from '../../src/db/repositories/measurementRepository';
import { upsertLocalProfile } from '../../src/db/repositories/profileRepository';
import { useAuthStore } from '../../src/stores/authStore';
import { useExperienceModeStore } from '../../src/stores/experienceModeStore';
import { ThemeColors, useThemeColors, useThemeStore } from '../../src/stores/themeStore';
import { hapticFeedback } from '../../src/utils/haptics';

const ACTIVITY_OPTIONS = [
  { label: 'Sedentario (1.2)', value: '1.2' },
  { label: 'Leggero · 1–3/sett (1.375)', value: '1.375' },
  { label: 'Moderato · 3–5/sett (1.55)', value: '1.55' },
  { label: 'Intenso · 6–7/sett (1.725)', value: '1.725' },
] as const;

export default function WelcomeOnboardingScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const toggleTheme = useThemeStore((s) => s.toggleTheme);
  const enterStandaloneMode = useAuthStore((s) => s.enterStandaloneMode);
  const setExperienceMode = useExperienceModeStore((s) => s.setExperienceMode);
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [showQuickSetup, setShowQuickSetup] = useState(false);
  const [heightCm, setHeightCm] = useState('');
  const [weightKg, setWeightKg] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [sex, setSex] = useState<'M' | 'F' | null>(null);
  const [lifestyleMultiplier, setLifestyleMultiplier] = useState('1.375');
  const [selectedExpMode, setSelectedExpMode] = useState<ExperienceMode>(ExperienceMode.SIMPLE);
  const [isStartingStandalone, setIsStartingStandalone] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);

  const handleStartStandalone = async () => {
    setFormError(null);

    const trimmedHeight = heightCm.trim().replace(',', '.');
    const parsedHeight = trimmedHeight ? Number(trimmedHeight) : null;
    if (
      trimmedHeight &&
      (parsedHeight === null || !Number.isFinite(parsedHeight) || parsedHeight < 80 || parsedHeight > 250)
    ) {
      setFormError('Inserisci un’altezza valida in cm (es. 175).');
      return;
    }

    const trimmedWeight = weightKg.trim().replace(',', '.');
    const parsedWeight = trimmedWeight ? Number(trimmedWeight) : null;
    if (
      trimmedWeight &&
      (parsedWeight === null || !Number.isFinite(parsedWeight) || parsedWeight < 25 || parsedWeight > 350)
    ) {
      setFormError('Inserisci un peso valido in kg (es. 72.5).');
      return;
    }

    const trimmedBirth = birthDate.trim();
    if (trimmedBirth) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedBirth)) {
        setFormError('Usa il formato AAAA-MM-GG per la data di nascita (es. 1994-06-15).');
        return;
      }
      const d = new Date(trimmedBirth);
      if (isNaN(d.getTime()) || d.getTime() > Date.now()) {
        setFormError('Data di nascita non valida.');
        return;
      }
    }

    setIsStartingStandalone(true);
    try {
      await hapticFeedback.medium();

      if (!isDatabaseInitialized()) {
        await initializeDatabase();
      }

      upsertLocalProfile({
        heightCm: parsedHeight,
        birthDate: trimmedBirth || null,
        sex,
        lifestyleMultiplier: Number(lifestyleMultiplier) || 1.375,
        syncStatus: 'LOCAL_ONLY',
      });

      if (parsedWeight !== null && parsedWeight > 0) {
        addMeasurement({
          weightKg: parsedWeight,
          recordedAt: new Date().toISOString(),
          syncStatus: 'LOCAL_ONLY',
        });
      }

      await setExperienceMode(selectedExpMode);
      await enterStandaloneMode();
      await hapticFeedback.success();

      router.replace('/(tabs)');
    } catch (err: any) {
      setFormError(err?.message || 'Impossibile inizializzare il profilo locale.');
      await hapticFeedback.warning();
    } finally {
      setIsStartingStandalone(false);
    }
  };

  return (
    <KeyboardAvoidingView
      testID="welcome-screen"
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.topBar}>
          <View style={styles.privacyPill}>
            <ShieldCheckIcon size={14} color={colors.primary} />
            <Text style={styles.privacyPillText}>Zero cloud obbligatorio</Text>
          </View>
          <TouchableOpacity
            style={styles.themeBtn}
            onPress={() => {
              void hapticFeedback.light();
              void toggleTheme();
            }}
          >
            {colors.isDark ? (
              <SunIcon size={16} color={colors.secondary} />
            ) : (
              <MoonIcon size={16} color={colors.primary} />
            )}
            <Text style={styles.themeBtnText}>
              {colors.isDark ? 'Chiaro' : 'Scuro'}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.hero}>
          <View style={styles.emblem}>
            <SakuraIcon size={34} color={colors.tertiary} />
          </View>
          <Text style={styles.brandTitle}>HaruKaizen</Text>
          <Text style={styles.brandSubtitle}>
            Nutrizione, allenamento e progressi con passo sereno. I tuoi dati restano tuoi.
          </Text>
        </View>

        {/* Primary Card: Standalone on Phone */}
        <View style={[styles.card, styles.primaryCard]}>
          <View style={styles.cardHeaderRow}>
            <View style={[styles.badge, { backgroundColor: colors.primarySoft }]}>
              <LeafIcon size={13} color={colors.primary} />
              <Text style={[styles.badgeText, { color: colors.primary }]}>
                Senza server · Subito pronto
              </Text>
            </View>
          </View>

          <Text style={styles.cardTitle}>Inizia subito sul telefono (Senza server)</Text>
          <Text style={styles.cardBody}>
            Tutto viene salvato localmente in SQLite sul dispositivo. Potrai comunque collegare un server Docker in qualsiasi momento senza perdere nulla.
          </Text>

          <TouchableOpacity
            testID="welcome-quick-setup-toggle"
            style={styles.quickToggleBtn}
            onPress={() => setShowQuickSetup((prev) => !prev)}
            activeOpacity={0.8}
          >
            <Text style={styles.quickToggleText}>
              {showQuickSetup
                ? '− Nascondi profilo rapido (opzionale)'
                : '+ Imposta profilo rapido per calorie TDEE (opzionale)'}
            </Text>
          </TouchableOpacity>

          {showQuickSetup && (
            <View style={styles.quickSetupBox}>
              <View style={styles.row2}>
                <View style={styles.col}>
                  <Text style={styles.label}>Altezza (cm)</Text>
                  <TextInput
                    testID="welcome-height-input"
                    value={heightCm}
                    onChangeText={setHeightCm}
                    placeholder="175"
                    placeholderTextColor={colors.textDim}
                    keyboardType="decimal-pad"
                    style={styles.input}
                  />
                </View>
                <View style={styles.col}>
                  <Text style={styles.label}>Peso attuale (kg)</Text>
                  <TextInput
                    testID="welcome-weight-input"
                    value={weightKg}
                    onChangeText={setWeightKg}
                    placeholder="72.4"
                    placeholderTextColor={colors.textDim}
                    keyboardType="decimal-pad"
                    style={styles.input}
                  />
                </View>
              </View>

              <View>
                <Text style={styles.label}>Data di nascita (AAAA-MM-GG)</Text>
                <TextInput
                  testID="welcome-birthdate-input"
                  value={birthDate}
                  onChangeText={setBirthDate}
                  placeholder="1994-06-15"
                  placeholderTextColor={colors.textDim}
                  autoCapitalize="none"
                  style={styles.input}
                />
              </View>

              <View>
                <Text style={styles.label}>Sesso biologico</Text>
                <View style={styles.chipRow}>
                  {[
                    { key: 'M' as const, label: 'Maschio' },
                    { key: 'F' as const, label: 'Femmina' },
                  ].map((opt) => (
                    <TouchableOpacity
                      key={opt.key}
                      testID={`welcome-sex-${opt.key}`}
                      style={[styles.chip, sex === opt.key && styles.chipActive]}
                      onPress={() => setSex((prev) => (prev === opt.key ? null : opt.key))}
                    >
                      <Text style={[styles.chipText, sex === opt.key && styles.chipTextActive]}>
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <View>
                <Text style={styles.label}>Attività quotidiana</Text>
                <View style={styles.activityList}>
                  {ACTIVITY_OPTIONS.map((opt) => (
                    <TouchableOpacity
                      key={opt.value}
                      style={[
                        styles.activityItem,
                        lifestyleMultiplier === opt.value && styles.chipActive,
                      ]}
                      onPress={() => setLifestyleMultiplier(opt.value)}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          lifestyleMultiplier === opt.value && styles.chipTextActive,
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <View>
                <Text style={styles.label}>Esperienza app</Text>
                <View style={styles.chipRow}>
                  {[
                    { key: ExperienceMode.SIMPLE, label: 'Semplice (Essenziale)' },
                    { key: ExperienceMode.ADVANCED, label: 'Avanzata (Dettagliata)' },
                  ].map((opt) => (
                    <TouchableOpacity
                      key={opt.key}
                      testID={`welcome-exp-${opt.key}`}
                      style={[
                        styles.chip,
                        selectedExpMode === opt.key && styles.chipActive,
                      ]}
                      onPress={() => setSelectedExpMode(opt.key)}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          selectedExpMode === opt.key && styles.chipTextActive,
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            </View>
          )}

          {formError && (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{formError}</Text>
            </View>
          )}

          <TouchableOpacity
            testID="welcome-start-standalone-btn"
            style={[styles.primaryBtn, isStartingStandalone && { opacity: 0.7 }]}
            onPress={handleStartStandalone}
            disabled={isStartingStandalone}
            activeOpacity={0.85}
          >
            {isStartingStandalone ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <Text style={styles.primaryBtnText}>
                Inizia subito sul telefono
              </Text>
            )}
          </TouchableOpacity>
        </View>

        {/* Secondary Card: Self-Hosted Docker Server */}
        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <View style={[styles.badge, { backgroundColor: colors.secondaryContainer }]}>
              <SparklesIcon size={13} color={colors.secondary} />
              <Text style={[styles.badgeText, { color: colors.secondary }]}>
                Self-hosted · Sync & RAG
              </Text>
            </View>
          </View>

          <Text style={styles.cardTitle}>Collega al tuo server Docker</Text>
          <Text style={styles.cardBody}>
            Scansiona il codice QR dalla tua Web App HaruKaizen oppure accedi con le tue credenziali per sincronizzare tra dispositivi.
          </Text>

          <TouchableOpacity
            testID="welcome-open-qr-btn"
            style={styles.qrBtn}
            onPress={() => setIsQrModalOpen(true)}
            activeOpacity={0.85}
          >
            <Text style={styles.qrBtnText}>Collega tramite QR</Text>
          </TouchableOpacity>

          <View style={styles.authLinksRow}>
            <TouchableOpacity
              testID="welcome-go-login-btn"
              style={styles.linkBtn}
              onPress={() => router.push('/(auth)/login')}
            >
              <Text style={styles.linkBtnText}>Accedi con Email</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="welcome-go-register-btn"
              style={styles.linkBtn}
              onPress={() => router.push('/(auth)/register')}
            >
              <Text style={styles.linkBtnText}>Crea Account Server</Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>

      <QrPairingModal
        visible={isQrModalOpen}
        onClose={() => setIsQrModalOpen(false)}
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
      paddingTop: Platform.OS === 'ios' ? 56 : 40,
      paddingBottom: 42,
      gap: 16,
    },
    topBar: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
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
    themeBtn: {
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
    themeBtnText: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    hero: {
      alignItems: 'center',
      paddingVertical: 8,
      gap: 8,
    },
    emblem: {
      width: 64,
      height: 64,
      borderRadius: 20,
      backgroundColor: colors.sakuraSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    brandTitle: {
      fontSize: 28,
      fontWeight: '800',
      color: colors.text,
      letterSpacing: -0.5,
    },
    brandSubtitle: {
      fontSize: 14,
      lineHeight: 20,
      color: colors.textMuted,
      textAlign: 'center',
      paddingHorizontal: 10,
    },
    card: {
      backgroundColor: colors.card,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 18,
      gap: 10,
    },
    primaryCard: {
      borderColor: colors.cardBorderGlow,
    },
    cardHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    badge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
    },
    badgeText: {
      fontSize: 11,
      fontWeight: '700',
    },
    cardTitle: {
      fontSize: 17,
      fontWeight: '700',
      color: colors.text,
    },
    cardBody: {
      fontSize: 13,
      lineHeight: 19,
      color: colors.textMuted,
    },
    quickToggleBtn: {
      paddingVertical: 6,
    },
    quickToggleText: {
      color: colors.primary,
      fontSize: 13,
      fontWeight: '600',
    },
    quickSetupBox: {
      backgroundColor: colors.cardContainer,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 12,
      gap: 10,
    },
    row2: {
      flexDirection: 'row',
      gap: 10,
    },
    col: {
      flex: 1,
    },
    label: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.textMuted,
      marginBottom: 4,
    },
    input: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 10,
      paddingHorizontal: 11,
      paddingVertical: 9,
      color: colors.text,
      fontSize: 14,
    },
    chipRow: {
      flexDirection: 'row',
      gap: 8,
    },
    chip: {
      flex: 1,
      paddingVertical: 9,
      paddingHorizontal: 10,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      backgroundColor: colors.surface,
      alignItems: 'center',
    },
    chipActive: {
      borderColor: colors.primary,
      backgroundColor: colors.primarySoft,
    },
    chipText: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.textMuted,
    },
    chipTextActive: {
      color: colors.primary,
      fontWeight: '700',
    },
    activityList: {
      gap: 6,
    },
    activityItem: {
      paddingVertical: 8,
      paddingHorizontal: 10,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      backgroundColor: colors.surface,
    },
    errorBox: {
      backgroundColor: colors.dangerSoft,
      borderColor: colors.danger,
      borderWidth: 1,
      borderRadius: 10,
      padding: 10,
    },
    errorText: {
      color: colors.danger,
      fontSize: 12,
      fontWeight: '600',
    },
    primaryBtn: {
      backgroundColor: colors.primary,
      borderRadius: 14,
      paddingVertical: 14,
      alignItems: 'center',
      marginTop: 4,
    },
    primaryBtnText: {
      color: colors.onPrimary,
      fontSize: 15,
      fontWeight: '700',
    },
    qrBtn: {
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: colors.primary,
      borderRadius: 14,
      paddingVertical: 13,
      alignItems: 'center',
    },
    qrBtnText: {
      color: colors.primary,
      fontSize: 14,
      fontWeight: '700',
    },
    authLinksRow: {
      flexDirection: 'row',
      gap: 10,
      marginTop: 2,
    },
    linkBtn: {
      flex: 1,
      paddingVertical: 10,
      borderRadius: 12,
      backgroundColor: colors.cardContainer,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
    },
    linkBtnText: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
  });
