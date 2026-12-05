import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  API_BASE_URL,
  initApiBaseUrl,
  setDynamicApiBaseUrl,
  resetDynamicApiBaseUrl,
} from '../../src/config';
import { apiClient, clearAuthTokens, getAccessToken } from '../../src/services/api';
import { offlineSyncService } from '../../src/services/offlineSyncQueue';
import { hapticFeedback } from '../../src/utils/haptics';
import {
  EXPERIENCE_MODE_METADATA,
  ExperienceMode,
} from '@harukaizen/shared';
import { ThemeColors, useThemeColors, useThemeStore } from '../../src/stores/themeStore';
import { useExperienceModeStore } from '../../src/stores/experienceModeStore';
import {
  LeafIcon,
  MoonIcon,
  SettingsIcon,
  SparklesIcon,
  SunIcon,
  UserIcon,
} from '../../src/components/ZenIcons';

const LLM_MODEL_PRESETS: Record<
  string,
  Record<'fast' | 'reasoning' | 'vision', string>
> = {
  gemini: { fast: 'gemini-2.5-flash', reasoning: 'gemini-2.5-pro', vision: 'gemini-2.5-flash' },
  openai: { fast: 'gpt-4o-mini', reasoning: 'o3-mini', vision: 'gpt-4o' },
  anthropic: {
    fast: 'claude-3-5-haiku-20241022',
    reasoning: 'claude-3-7-sonnet-20250219',
    vision: 'claude-3-5-sonnet-20241022',
  },
  openrouter: {
    fast: 'google/gemini-2.5-flash',
    reasoning: 'deepseek/deepseek-r1',
    vision: 'anthropic/claude-3.5-sonnet',
  },
  local_custom: { fast: 'llama3.2:3b', reasoning: 'qwen2.5-coder:32b', vision: 'llava:13b' },
};

export default function MobileProfileScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const themeMode = useThemeStore((state) => state.mode);
  const setTheme = useThemeStore((state) => state.setTheme);
  const experienceMode = useExperienceModeStore((state) => state.experienceMode);
  const isAdvanced = useExperienceModeStore((state) => state.isAdvanced);
  const isUpdatingMode = useExperienceModeStore((state) => state.isUpdating);
  const setExperienceMode = useExperienceModeStore((state) => state.setExperienceMode);
  const syncFromServerSettings = useExperienceModeStore((state) => state.syncFromServerSettings);
  const styles = useMemo(() => createStyles(colors), [colors]);

  // User state
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('USER');
  const [heightCm, setHeightCm] = useState('');
  const [weightKg, setWeightKg] = useState('');
  const [targetWeightKg, setTargetWeightKg] = useState('');
  const [sex, setSex] = useState<'M' | 'F'>('M');
  const [birthDate, setBirthDate] = useState('');
  const [lifestyleMultiplier, setLifestyleMultiplier] = useState('1.55');

  // AI & BYOK State
  const [preferredProvider, setPreferredProvider] = useState('gemini');
  const [modelPreset, setModelPreset] = useState<'fast' | 'reasoning' | 'vision' | 'custom'>('fast');
  const [customModel, setCustomModel] = useState('');
  const [llmApiKey, setLlmApiKey] = useState('');
  const [customBaseUrl, setCustomBaseUrl] = useState('');
  const [hasExistingKey, setHasExistingKey] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);

  // UI state
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  // Configurazione server locale
  const [serverUrlInput, setServerUrlInput] = useState(API_BASE_URL);
  const [pingResult, setPingResult] = useState<string | null>(null);
  const [isTestingPing, setIsTestingPing] = useState(false);

  const loadProfileData = useCallback(async () => {
    setIsLoading(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        router.replace('/(auth)/login');
        return;
      }

      // 1. Fetch Dati Utente tramite apiClient centralizzato (con refresh token automatico su 401)
      const userRes = await apiClient.get('/users/me');
      const user = userRes.data?.data || userRes.data;
      if (user) {
        setEmail(user.email || '');
        setRole(user.role || 'USER');
        if (user.heightCm) setHeightCm(String(user.heightCm));
        if (user.sex) setSex(user.sex);
        if (user.birthDate) {
          const d = new Date(user.birthDate);
          if (!isNaN(d.getTime())) {
            setBirthDate(d.toISOString().split('T')[0]);
          }
        }
        if (user.lifestyleMultiplier) setLifestyleMultiplier(String(user.lifestyleMultiplier));
        if (user.userSettings?.targetWeightKg) setTargetWeightKg(String(user.userSettings.targetWeightKg));
      }

      // 2. Fetch Impostazioni AI & BYOK
      try {
        const settingsRes = await apiClient.get('/settings');
        const settings = settingsRes.data?.data || settingsRes.data;
        if (settings) {
          const prov = settings.preferredLlmProvider || 'gemini';
          setPreferredProvider(prov);
          setCustomBaseUrl(settings.customLlmBaseUrl || '');
          setHasExistingKey(Boolean(settings.hasApiKey));
          const model = settings.preferredLlmModel || '';
          const pMap = LLM_MODEL_PRESETS[prov] || LLM_MODEL_PRESETS.gemini;
          if (model === pMap.fast) {
            setModelPreset('fast');
          } else if (model === pMap.reasoning) {
            setModelPreset('reasoning');
          } else if (model === pMap.vision) {
            setModelPreset('vision');
          } else if (model) {
            setCustomModel(model);
            setModelPreset('custom');
          } else {
            setModelPreset('fast');
          }
          await syncFromServerSettings(settings);
        }
      } catch (settingsErr: any) {
        if (settingsErr?.response?.status === 401) throw settingsErr;
      }

      // 3. Fetch Ultima Misurazione Peso
      try {
        const measRes = await apiClient.get('/measurements');
        const list = measRes.data?.data || measRes.data;
        if (Array.isArray(list) && list.length > 0) {
          const latest = list[0];
          if (latest.weightKg) {
            setWeightKg(String(latest.weightKg));
          }
        }
      } catch (measErr: any) {
        if (measErr?.response?.status === 401) throw measErr;
      }
    } catch (err: any) {
      if (err?.response?.status === 401) {
        await clearAuthTokens();
        router.replace('/(auth)/login');
        return;
      }
      console.warn('Errore caricamento profilo:', err);
    } finally {
      setIsLoading(false);
    }
  }, [router, syncFromServerSettings]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const url = await initApiBaseUrl();
      if (!mounted) return;
      setServerUrlInput(url);
      await loadProfileData();
    })();
    return () => {
      mounted = false;
    };
  }, [loadProfileData]);

  const handleSelectTheme = async (nextMode: 'light' | 'dark') => {
    await hapticFeedback.light();
    await setTheme(nextMode);
  };

  const handleSelectExperienceMode = async (nextMode: ExperienceMode) => {
    await hapticFeedback.light();
    await setExperienceMode(nextMode);
  };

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
    Alert.alert('Indirizzo aggiornato', `L'app ora punta a: ${saved}`);
  };

  const handleResetEndpoint = async () => {
    const def = await resetDynamicApiBaseUrl();
    setServerUrlInput(def);
    await hapticFeedback.light();
    Alert.alert('Indirizzo ripristinato', `Ripristinato valore predefinito: ${def}`);
  };

  const handleSaveProfile = async () => {
    setIsSaving(true);
    setStatusMessage('');
    await hapticFeedback.medium();

    try {
      const token = await getAccessToken();
      if (!token) {
        router.replace('/(auth)/login');
        return;
      }

      // 1. Salva dati biometrici di base su /users/me
      const patchUser: Record<string, any> = {};
      if (heightCm.trim()) {
        const parsedHeight = Number(heightCm.trim().replace(',', '.'));
        if (isNaN(parsedHeight) || parsedHeight <= 0) {
          throw new Error('Altezza non valida. Inserisci un numero positivo in cm.');
        }
        patchUser.heightCm = parsedHeight;
      }
      if (sex) patchUser.sex = sex;
      if (birthDate.trim()) {
        const parsedBirth = new Date(birthDate.trim());
        if (isNaN(parsedBirth.getTime())) {
          throw new Error('Data di nascita non valida (usa il formato AAAA-MM-GG).');
        }
        patchUser.birthDate = birthDate.trim();
      }
      if (lifestyleMultiplier) patchUser.lifestyleMultiplier = Number(lifestyleMultiplier);

      await apiClient.patch('/users/me', patchUser);

      // 2. Salva peso corrente se modificato con outbox offline idempotente
      if (weightKg.trim()) {
        const parsedWeight = Number(weightKg.trim().replace(',', '.'));
        if (!isNaN(parsedWeight) && parsedWeight > 0) {
          const measurementPayload = {
            weightKg: parsedWeight,
            recordedAt: new Date().toISOString(),
          };
          try {
            await apiClient.post('/measurements', measurementPayload);
          } catch (e: any) {
            const status = e?.response?.status;
            if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
              throw e;
            }
            console.warn('Rete non disponibile: inserimento misurazione in coda offline');
            await offlineSyncService.enqueue('CREATE_MEASUREMENT', measurementPayload);
          }
        }
      }

      // 3. Salva impostazioni generali e AI su /settings
      // Nota: in modalità SIMPLE non sovrascrivere customLlmBaseUrl o preferredLlmModel custom salvati
      const settingsPayload: Record<string, any> = {
        preferredLlmProvider: preferredProvider,
      };

      if (isAdvanced) {
        settingsPayload.customLlmBaseUrl = customBaseUrl.trim() || null;
      }

      if (targetWeightKg.trim()) {
        const parsedTargetWeight = Number(targetWeightKg.trim().replace(',', '.'));
        if (!isNaN(parsedTargetWeight) && parsedTargetWeight > 0) {
          settingsPayload.targetWeightKg = parsedTargetWeight;
        }
      }

      if (modelPreset === 'custom') {
        if (isAdvanced && customModel.trim()) {
          settingsPayload.preferredLlmModel = customModel.trim();
        }
      } else {
        const pMap = LLM_MODEL_PRESETS[preferredProvider] || LLM_MODEL_PRESETS.gemini;
        settingsPayload.preferredLlmModel = pMap[modelPreset] || 'gemini-2.5-flash';
      }

      if (llmApiKey.trim()) {
        settingsPayload.llmApiKey = llmApiKey.trim();
      }

      await apiClient.patch('/settings', settingsPayload);

      if (llmApiKey.trim()) {
        setHasExistingKey(true);
        setLlmApiKey('');
      }

      await hapticFeedback.success();
      setStatusMessage('Dati personali e preferenze salvati con successo.');
      Alert.alert(
        'Salvataggio completato',
        'I tuoi parametri fisici e le preferenze dell’assistente AI sono stati aggiornati.'
      );
    } catch (err: any) {
      const msg =
        err?.response?.data?.error?.message ||
        err?.response?.data?.message ||
        err?.message ||
        'Impossibile aggiornare i parametri.';
      Alert.alert('Errore salvataggio', msg);
    } finally {
      setIsSaving(false);
    }
  };

  const handleLogout = async () => {
    Alert.alert(
      'Disconnessione',
      'Vuoi disconnettere il tuo profilo da questo dispositivo?',
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Disconnetti',
          style: 'destructive',
          onPress: async () => {
            await hapticFeedback.medium();
            try {
              await apiClient.post('/auth/logout');
            } catch {
              // Ignora errori di rete in disconnessione
            } finally {
              await clearAuthTokens();
              router.replace('/(auth)/login');
            }
          },
        },
      ]
    );
  };

  if (isLoading) {
    return (
      <View style={[styles.container, styles.center]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>Caricamento del profilo…</Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {/* Intestazione Profilo */}
        <View style={styles.profileHeaderCard}>
          <View style={styles.profileIdentityGroup}>
            <View style={styles.avatarCircle}>
              <UserIcon size={20} color={colors.primary} />
            </View>
            <View style={styles.profileIdentityTextWrap}>
              <Text style={styles.profileEmailText} numberOfLines={1}>
                {email || 'Profilo locale'}
              </Text>
              <Text style={styles.profileSubtitleText}>Account personale HaruKaizen</Text>
            </View>
          </View>
          <View style={styles.roleBadge}>
            <Text style={styles.roleText}>
              {role === 'ADMIN' ? 'Admin' : 'Membro'}
            </Text>
          </View>
        </View>

        {/* Scheda Aspetto & Tema Chiaro / Scuro */}
        <View style={styles.card}>
          <Text style={styles.cardHeader}>Aspetto e tema</Text>
          <Text style={styles.subCardText}>
            Scegli l&apos;atmosfera più confortevole per la lettura e l&apos;allenamento.
          </Text>
          <View style={styles.themeSelectorRow}>
            <TouchableOpacity
              style={[
                styles.themeOptionBtn,
                themeMode === 'light' && styles.themeOptionBtnActive,
              ]}
              onPress={() => handleSelectTheme('light')}
              activeOpacity={0.85}
            >
              <SunIcon
                size={18}
                color={themeMode === 'light' ? colors.primary : colors.textMuted}
              />
              <View style={styles.themeOptionTextWrap}>
                <Text
                  style={[
                    styles.themeOptionTitle,
                    themeMode === 'light' && styles.themeOptionTitleActive,
                  ]}
                >
                  Tema Chiaro
                </Text>
                <Text style={styles.themeOptionSub}>Washi &amp; Matcha</Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.themeOptionBtn,
                themeMode === 'dark' && styles.themeOptionBtnActive,
              ]}
              onPress={() => handleSelectTheme('dark')}
              activeOpacity={0.85}
            >
              <MoonIcon
                size={18}
                color={themeMode === 'dark' ? colors.primary : colors.textMuted}
              />
              <View style={styles.themeOptionTextWrap}>
                <Text
                  style={[
                    styles.themeOptionTitle,
                    themeMode === 'dark' && styles.themeOptionTitleActive,
                  ]}
                >
                  Tema Scuro
                </Text>
                <Text style={styles.themeOptionSub}>Zen Charcoal</Text>
              </View>
            </TouchableOpacity>
          </View>
        </View>

        {/* Scheda Modalità Esperienza (Semplice / Avanzata) */}
        <View style={[styles.card, { marginTop: 16 }]}>
          <Text style={styles.cardHeader}>Modalità esperienza</Text>
          <Text style={styles.subCardText}>
            Scegli una visualizzazione essenziale o sblocca tutti gli strumenti tecnici. I tuoi dati restano sempre al sicuro.
          </Text>
          <View style={styles.themeSelectorRow}>
            <TouchableOpacity
              style={[
                styles.themeOptionBtn,
                experienceMode === ExperienceMode.SIMPLE && styles.themeOptionBtnActive,
              ]}
              onPress={() => handleSelectExperienceMode(ExperienceMode.SIMPLE)}
              disabled={isUpdatingMode}
              activeOpacity={0.85}
            >
              <LeafIcon
                size={18}
                color={experienceMode === ExperienceMode.SIMPLE ? colors.primary : colors.textMuted}
              />
              <View style={styles.themeOptionTextWrap}>
                <Text
                  style={[
                    styles.themeOptionTitle,
                    experienceMode === ExperienceMode.SIMPLE && styles.themeOptionTitleActive,
                  ]}
                >
                  {EXPERIENCE_MODE_METADATA[ExperienceMode.SIMPLE].label}
                </Text>
                <Text style={styles.themeOptionSub}>Essenziale e calma</Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.themeOptionBtn,
                experienceMode === ExperienceMode.ADVANCED && styles.themeOptionBtnActive,
              ]}
              onPress={() => handleSelectExperienceMode(ExperienceMode.ADVANCED)}
              disabled={isUpdatingMode}
              activeOpacity={0.85}
            >
              <SettingsIcon
                size={18}
                color={experienceMode === ExperienceMode.ADVANCED ? colors.primary : colors.textMuted}
              />
              <View style={styles.themeOptionTextWrap}>
                <Text
                  style={[
                    styles.themeOptionTitle,
                    experienceMode === ExperienceMode.ADVANCED && styles.themeOptionTitleActive,
                  ]}
                >
                  {EXPERIENCE_MODE_METADATA[ExperienceMode.ADVANCED].label}
                </Text>
                <Text style={styles.themeOptionSub}>Strumenti pro completi</Text>
              </View>
            </TouchableOpacity>
          </View>
          <Text style={[styles.themeOptionSub, { marginTop: 10, lineHeight: 16 }]}>
            {EXPERIENCE_MODE_METADATA[experienceMode].description}
          </Text>
        </View>

        {/* Scheda Parametri Fisici */}
        <View style={[styles.card, { marginTop: 16 }]}>
          <Text style={styles.cardHeader}>Parametri fisici</Text>
          <Text style={styles.subCardText}>
            Questi valori aiutano a stimare fabbisogno calorico e progressi.
          </Text>

          {/* Altezza e Peso Corrente */}
          <View style={styles.rowFields}>
            <View style={[styles.fieldGroup, { flex: 1 }]}>
              <Text style={styles.fieldLabel}>Altezza (cm)</Text>
              <TextInput
                style={styles.textInput}
                value={heightCm}
                onChangeText={setHeightCm}
                placeholder="178"
                placeholderTextColor={colors.textDim}
                keyboardType="decimal-pad"
              />
            </View>

            <View style={[styles.fieldGroup, { flex: 1 }]}>
              <Text style={styles.fieldLabel}>Peso attuale (kg)</Text>
              <TextInput
                style={styles.textInput}
                value={weightKg}
                onChangeText={setWeightKg}
                placeholder="75.0"
                placeholderTextColor={colors.textDim}
                keyboardType="decimal-pad"
              />
            </View>
          </View>

          {/* Peso Target e Data di Nascita */}
          <View style={styles.rowFields}>
            <View style={[styles.fieldGroup, { flex: 1 }]}>
              <Text style={styles.fieldLabel}>Peso obiettivo (kg)</Text>
              <TextInput
                style={styles.textInput}
                value={targetWeightKg}
                onChangeText={setTargetWeightKg}
                placeholder="72.0"
                placeholderTextColor={colors.textDim}
                keyboardType="decimal-pad"
              />
            </View>

            <View style={[styles.fieldGroup, { flex: 1 }]}>
              <Text style={styles.fieldLabel}>Nascita (AAAA-MM-GG)</Text>
              <TextInput
                style={styles.textInput}
                value={birthDate}
                onChangeText={setBirthDate}
                placeholder="1995-04-15"
                placeholderTextColor={colors.textDim}
              />
            </View>
          </View>

          {/* Sesso biologico */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Sesso biologico</Text>
            <View style={styles.sexButtonsRow}>
              <TouchableOpacity
                style={[styles.sexBtn, sex === 'M' && styles.sexBtnActive]}
                onPress={() => setSex('M')}
              >
                <Text style={[styles.sexBtnText, sex === 'M' && styles.sexBtnTextActive]}>
                  Maschio
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.sexBtn, sex === 'F' && styles.sexBtnActive]}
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
                { label: 'Sedentario (1.20) · Ufficio o riposo', val: '1.2' },
                { label: 'Moderato (1.375) · Attività 1–3 volte/sett.', val: '1.375' },
                { label: 'Attivo (1.55) · Allenamento 3–5 volte/sett.', val: '1.55' },
                { label: 'Intenso (1.725) · Allenamento 6–7 volte/sett.', val: '1.725' },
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
        </View>

        {/* Collegamento rapido Coach AI & Insights */}
        <TouchableOpacity
          style={styles.coachShortcutCard}
          onPress={() => {
            hapticFeedback.light();
            router.push('/insights' as any);
          }}
          activeOpacity={0.85}
        >
          <View style={styles.coachShortcutLeft}>
            <View style={styles.coachShortcutIconWrap}>
              <SparklesIcon size={18} color={colors.primary} />
            </View>
            <View style={styles.coachShortcutTextWrap}>
              <Text style={styles.coachShortcutTitle}>Coach AI e Insights</Text>
              <Text style={styles.coachShortcutSub}>
                Report settimanali, analisi e bozze piani AI
              </Text>
            </View>
          </View>
          <View style={styles.coachShortcutPill}>
            <Text style={styles.coachShortcutPillText}>Apri</Text>
          </View>
        </TouchableOpacity>

        {/* Assistente AI Personale */}
        <View style={[styles.card, { marginTop: 16 }]}>
          <Text style={styles.cardHeader}>Assistente AI personale</Text>
          <Text style={styles.subCardText}>
            Configura il tuo fornitore AI preferito per il Coach Kaizen e le schede.
          </Text>

          {/* Selettore Provider */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Fornitore</Text>
            <View style={styles.providerGrid}>
              {[
                { id: 'gemini', label: 'Gemini' },
                { id: 'openai', label: 'OpenAI' },
                { id: 'anthropic', label: 'Anthropic' },
                { id: 'openrouter', label: 'OpenRouter' },
                ...(isAdvanced || preferredProvider === 'local_custom'
                  ? [{ id: 'local_custom', label: 'Locale (LAN)' }]
                  : []),
              ].map((p) => (
                <TouchableOpacity
                  key={p.id}
                  style={[
                    styles.providerChip,
                    preferredProvider === p.id && styles.providerChipActive,
                  ]}
                  onPress={() => setPreferredProvider(p.id)}
                >
                  <Text
                    style={[
                      styles.providerChipText,
                      preferredProvider === p.id && styles.providerChipTextActive,
                    ]}
                  >
                    {p.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Preset Modello */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Profilo modello</Text>
            <View style={styles.modelPresetRow}>
              {[
                { id: 'fast', label: 'Veloce' },
                { id: 'reasoning', label: 'Analisi' },
                { id: 'vision', label: 'Visione' },
                ...(isAdvanced ? [{ id: 'custom', label: 'Custom' }] : []),
              ].map((preset) => (
                <TouchableOpacity
                  key={preset.id}
                  style={[
                    styles.modelPresetBtn,
                    modelPreset === preset.id && styles.modelPresetBtnActive,
                  ]}
                  onPress={() => setModelPreset(preset.id as 'fast' | 'reasoning' | 'vision' | 'custom')}
                >
                  <Text
                    style={[
                      styles.modelPresetBtnText,
                      modelPreset === preset.id && styles.modelPresetBtnTextActive,
                    ]}
                  >
                    {preset.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Custom Model ID */}
          {isAdvanced && modelPreset === 'custom' && (
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Nome modello personalizzato</Text>
              <TextInput
                style={styles.textInput}
                value={customModel}
                onChangeText={setCustomModel}
                placeholder="es. deepseek/deepseek-r1, llama3.3:70b"
                placeholderTextColor={colors.textDim}
                autoCapitalize="none"
              />
            </View>
          )}

          {/* API Key */}
          <View style={styles.fieldGroup}>
            <View style={styles.rowBetween}>
              <Text style={styles.fieldLabel}>Chiave API personale</Text>
              {hasExistingKey && (
                <Text style={styles.keySavedTag}>Salvata in modo sicuro</Text>
              )}
            </View>
            <View style={styles.apiKeyInputRow}>
              <TextInput
                style={[styles.textInput, { flex: 1 }]}
                value={llmApiKey}
                onChangeText={setLlmApiKey}
                placeholder={
                  preferredProvider === 'local_custom'
                    ? 'Opzionale per server locali'
                    : hasExistingKey
                    ? '••••••••••••••••••••••••'
                    : 'Incolla la tua chiave API'
                }
                placeholderTextColor={colors.textDim}
                secureTextEntry={!showApiKey}
                autoCapitalize="none"
              />
              <TouchableOpacity
                style={styles.btnToggleEye}
                onPress={() => setShowApiKey(!showApiKey)}
              >
                <Text style={styles.eyeText}>{showApiKey ? 'Nascondi' : 'Mostra'}</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Custom Base URL (Ollama / LAN) */}
          {isAdvanced && (
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Indirizzo LLM locale (opzionale)</Text>
              <TextInput
                style={styles.textInput}
                value={customBaseUrl}
                onChangeText={setCustomBaseUrl}
                placeholder="http://192.168.1.X:11434/v1"
                placeholderTextColor={colors.textDim}
                autoCapitalize="none"
              />
            </View>
          )}

          {statusMessage ? (
            <Text style={styles.statusSuccessText}>{statusMessage}</Text>
          ) : null}

          {/* Save Button */}
          <TouchableOpacity
            style={[styles.btnSave, isSaving && styles.btnSaveDisabled]}
            disabled={isSaving}
            onPress={handleSaveProfile}
            activeOpacity={0.85}
          >
            {isSaving ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <Text style={styles.btnSaveText}>Salva profilo e preferenze</Text>
            )}
          </TouchableOpacity>
        </View>

        {/* Configurazione Server */}
        {isAdvanced && (
          <View style={[styles.card, { marginTop: 16 }]}>
            <Text style={styles.cardHeader}>Connessione server</Text>
            <Text style={styles.sessionInfoText}>
              Indirizzo attivo: {API_BASE_URL}. Puoi collegare l&apos;app a un altro IP della rete locale o a un dominio privato.
            </Text>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Indirizzo API</Text>
              <TextInput
                style={styles.textInput}
                value={serverUrlInput}
                onChangeText={setServerUrlInput}
                placeholder="http://192.168.1.100:8002/api/v1"
                placeholderTextColor={colors.textDim}
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>

            {pingResult && (
              <View
                style={[
                  styles.pingBox,
                  pingResult.startsWith('Raggiungibile') ? styles.pingSuccess : styles.pingError,
                ]}
              >
                <Text
                  style={[
                    styles.pingText,
                    pingResult.startsWith('Raggiungibile')
                      ? styles.pingTextSuccess
                      : styles.pingTextError,
                  ]}
                >
                  {pingResult}
                </Text>
              </View>
            )}

            <View style={styles.endpointBtnRow}>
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

        {/* Sicurezza & Sessione */}
        <View style={[styles.card, { marginTop: 16 }]}>
          <Text style={styles.cardHeader}>Sicurezza e sessione</Text>
          <Text style={styles.sessionInfoText}>
            La sessione è protetta localmente su questo dispositivo. I tuoi dati personali non vengono condivisi con servizi esterni.
          </Text>

          <TouchableOpacity
            style={styles.btnLogout}
            onPress={handleLogout}
            activeOpacity={0.85}
          >
            <Text style={styles.btnLogoutText}>Disconnetti account</Text>
          </TouchableOpacity>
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
    center: {
      justifyContent: 'center',
      alignItems: 'center',
    },
    loadingText: {
      color: colors.textMuted,
      fontSize: 14,
      marginTop: 12,
    },
    scrollContent: {
      padding: 18,
      paddingBottom: 40,
    },
    profileHeaderCard: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 18,
      padding: 16,
      marginBottom: 16,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: colors.isDark ? 0.25 : 0.8,
      shadowRadius: 8,
      elevation: 1,
    },
    profileIdentityGroup: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      flex: 1,
      paddingRight: 10,
    },
    avatarCircle: {
      width: 42,
      height: 42,
      borderRadius: 14,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    profileIdentityTextWrap: {
      flex: 1,
    },
    profileEmailText: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '700',
    },
    profileSubtitleText: {
      color: colors.textMuted,
      fontSize: 12,
      marginTop: 2,
    },
    roleBadge: {
      backgroundColor: colors.sakuraSoft,
      paddingHorizontal: 11,
      paddingVertical: 5,
      borderRadius: 999,
    },
    roleText: {
      color: colors.tertiary,
      fontSize: 12,
      fontWeight: '600',
    },
    card: {
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 20,
      padding: 18,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: colors.isDark ? 0.25 : 0.8,
      shadowRadius: 10,
      elevation: 1,
    },
    cardHeader: {
      color: colors.text,
      fontSize: 17,
      fontWeight: '700',
      marginBottom: 4,
    },
    subCardText: {
      color: colors.textMuted,
      fontSize: 13,
      lineHeight: 19,
      marginBottom: 14,
    },
    themeSelectorRow: {
      flexDirection: 'row',
      gap: 10,
    },
    themeOptionBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 16,
      padding: 12,
    },
    themeOptionBtnActive: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    themeOptionTextWrap: {
      flex: 1,
    },
    themeOptionTitle: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '700',
    },
    themeOptionTitleActive: {
      color: colors.primary,
    },
    themeOptionSub: {
      color: colors.textDim,
      fontSize: 11,
      marginTop: 1,
    },
    rowFields: {
      flexDirection: 'row',
      gap: 12,
    },
    fieldGroup: {
      marginBottom: 14,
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
      color: colors.text,
      fontSize: 14,
      paddingHorizontal: 13,
      paddingVertical: 11,
    },
    sexButtonsRow: {
      flexDirection: 'row',
      gap: 10,
    },
    sexBtn: {
      flex: 1,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 14,
      paddingVertical: 11,
      alignItems: 'center',
    },
    sexBtnActive: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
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
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 14,
      paddingVertical: 10,
      paddingHorizontal: 13,
    },
    activityChipActive: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    activityChipText: {
      color: colors.textMuted,
      fontSize: 13,
    },
    activityChipTextActive: {
      color: colors.primary,
      fontWeight: '600',
    },
    providerGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    providerChip: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 999,
      paddingVertical: 8,
      paddingHorizontal: 14,
    },
    providerChipActive: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    providerChipText: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    providerChipTextActive: {
      color: colors.primary,
      fontWeight: '700',
    },
    modelPresetRow: {
      flexDirection: 'row',
      gap: 6,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 14,
      padding: 4,
    },
    modelPresetBtn: {
      flex: 1,
      paddingVertical: 8,
      alignItems: 'center',
      borderRadius: 10,
    },
    modelPresetBtnActive: {
      backgroundColor: colors.primary,
    },
    modelPresetBtnText: {
      color: colors.textMuted,
      fontSize: 11,
      fontWeight: '600',
    },
    modelPresetBtnTextActive: {
      color: colors.onPrimary,
      fontWeight: '700',
    },
    rowBetween: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 7,
    },
    keySavedTag: {
      color: colors.primary,
      fontSize: 11,
      fontWeight: '600',
    },
    apiKeyInputRow: {
      flexDirection: 'row',
      gap: 8,
    },
    btnToggleEye: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 14,
      paddingHorizontal: 14,
      justifyContent: 'center',
      alignItems: 'center',
    },
    eyeText: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    statusSuccessText: {
      color: colors.primary,
      fontSize: 13,
      fontWeight: '600',
      marginBottom: 12,
      textAlign: 'center',
    },
    btnSave: {
      backgroundColor: colors.primary,
      paddingVertical: 14,
      borderRadius: 16,
      alignItems: 'center',
      marginTop: 6,
    },
    btnSaveDisabled: {
      opacity: 0.6,
    },
    btnSaveText: {
      color: colors.onPrimary,
      fontSize: 14,
      fontWeight: '700',
    },
    sessionInfoText: {
      color: colors.textMuted,
      fontSize: 13,
      lineHeight: 19,
      marginBottom: 14,
    },
    btnLogout: {
      backgroundColor: colors.dangerSoft,
      borderWidth: 1,
      borderColor: colors.danger,
      paddingVertical: 13,
      borderRadius: 16,
      alignItems: 'center',
    },
    btnLogoutText: {
      color: colors.danger,
      fontSize: 14,
      fontWeight: '700',
    },
    pingBox: {
      paddingHorizontal: 12,
      paddingVertical: 9,
      borderRadius: 12,
      borderWidth: 1,
      marginBottom: 12,
    },
    pingSuccess: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.cardBorderGlow,
    },
    pingError: {
      backgroundColor: colors.dangerSoft,
      borderColor: colors.danger,
    },
    pingText: {
      fontSize: 12,
      fontWeight: '500',
    },
    pingTextSuccess: {
      color: colors.primary,
    },
    pingTextError: {
      color: colors.danger,
    },
    endpointBtnRow: {
      flexDirection: 'row',
      gap: 8,
    },
    endpointBtn: {
      flex: 1,
      paddingVertical: 11,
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
    coachShortcutCard: {
      marginTop: 16,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.cardBorderGlow,
      borderRadius: 18,
      padding: 15,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: colors.isDark ? 0.25 : 0.8,
      shadowRadius: 8,
      elevation: 1,
    },
    coachShortcutLeft: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    coachShortcutIconWrap: {
      width: 40,
      height: 40,
      borderRadius: 13,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    coachShortcutTextWrap: {
      flex: 1,
    },
    coachShortcutTitle: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '700',
    },
    coachShortcutSub: {
      color: colors.textMuted,
      fontSize: 12,
      marginTop: 2,
    },
    coachShortcutPill: {
      backgroundColor: colors.primarySoft,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 999,
    },
    coachShortcutPillText: {
      color: colors.primary,
      fontSize: 12,
      fontWeight: '700',
    },
  });
