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
  Switch,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  API_BASE_URL,
  initApiBaseUrl,
  setDynamicApiBaseUrl,
  resetDynamicApiBaseUrl,
} from '../../src/config';
import { initializeDatabase, isDatabaseInitialized } from '../../src/db/client';
import {
  addMeasurement,
  getLatestMeasurement,
  upsertMeasurementFromServer,
} from '../../src/db/repositories/measurementRepository';
import {
  getProfile,
  markProfileSynced,
  upsertLocalProfile,
  upsertProfileFromServer,
} from '../../src/db/repositories/profileRepository';
import {
  getSettings,
  markSettingsSynced,
  updateLocalSettings,
  upsertSettingsFromServer,
} from '../../src/db/repositories/settingsRepository';
import {
  apiClient,
  clearAuthTokens,
  disconnectSessionToStandalone,
  getAccessToken,
  logoutSession,
} from '../../src/services/api';
import {
  clearUserOwnedLocalData,
  mergeStandaloneToCloud,
  offlineSyncService,
} from '../../src/services/offlineSyncQueue';
import { getLocalLlmApiKey, setLocalLlmApiKey } from '../../src/services/secureTokenStorage';
import { useAuthStore } from '../../src/stores/authStore';
import { hapticFeedback } from '../../src/utils/haptics';
import {
  EXPERIENCE_MODE_METADATA,
  ExperienceMode,
  getMinSafeCaloricFloorKcal,
} from '@harukaizen/shared';
import { ThemeColors, useThemeColors, useThemeStore } from '../../src/stores/themeStore';
import { useExperienceModeStore } from '../../src/stores/experienceModeStore';
import { QrPairingModal } from '../../src/components/pairing/QrPairingModal';
import { WearablesSettingsModal } from '../../src/components/biometrics/WearablesSettingsModal';
import { MedicalDisclaimerBanner } from '../../src/components/common/MedicalDisclaimerBanner';
import {
  LeafIcon,
  MoonIcon,
  SettingsIcon,
  ShieldCheckIcon,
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

const normalizeGoalTypeOption = (value: string | null | undefined): 'CUT' | 'MAINTENANCE' | 'BULK' => {
  if (value === 'CUT' || value === 'BULK') return value;
  return 'MAINTENANCE';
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
  const appMode = useAuthStore((state) => state.appMode);
  const pairedEmail = useAuthStore((state) => state.pairedEmail);
  const setAppMode = useAuthStore((state) => state.setAppMode);
  const styles = useMemo(() => createStyles(colors), [colors]);

  // User state
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('USER');
  const [heightCm, setHeightCm] = useState('');
  const [weightKg, setWeightKg] = useState('');
  const [loadedLatestWeightKg, setLoadedLatestWeightKg] = useState<number | null>(null);
  const [targetWeightKg, setTargetWeightKg] = useState('');
  const [sex, setSex] = useState<'M' | 'F'>('M');
  const [birthDate, setBirthDate] = useState('');
  const [lifestyleMultiplier, setLifestyleMultiplier] = useState('1.55');

  // Nutrition Goals & Targets
  const [goalType, setGoalType] = useState<'CUT' | 'MAINTENANCE' | 'BULK'>('MAINTENANCE');
  const [targetMode, setTargetMode] = useState<'AUTO' | 'MANUAL'>('AUTO');
  const [targetCalories, setTargetCalories] = useState('');
  const [targetProteinG, setTargetProteinG] = useState('');
  const [targetCarbsG, setTargetCarbsG] = useState('');
  const [targetFatG, setTargetFatG] = useState('');
  const [targetFiberG, setTargetFiberG] = useState('');
  const [manualFloorConfirmed, setManualFloorConfirmed] = useState(false);

  const minSafeFloorKcal = getMinSafeCaloricFloorKcal(sex);
  const parsedManualCaloriesPreview = Number(targetCalories.replace(',', '.'));
  const isManualBelowFloor =
    targetMode === 'MANUAL' &&
    targetCalories.trim().length > 0 &&
    Number.isFinite(parsedManualCaloriesPreview) &&
    parsedManualCaloriesPreview > 0 &&
    parsedManualCaloriesPreview < minSafeFloorKcal;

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
  const [totpEnabled, setTotpEnabled] = useState<boolean | null>(null);

  // Pairing & server connection state
  const [serverUrlInput, setServerUrlInput] = useState(API_BASE_URL);
  const [pingResult, setPingResult] = useState<string | null>(null);
  const [isTestingPing, setIsTestingPing] = useState(false);
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  const [isWearablesModalOpen, setIsWearablesModalOpen] = useState(false);
  const [isSyncingNow, setIsSyncingNow] = useState(false);
  const [syncBannerMessage, setSyncBannerMessage] = useState<string | null>(null);

  const hydrateFromSqlite = useCallback((hasLocalSecureKey: boolean) => {
    const localProfile = getProfile();
    const localSettings = getSettings();
    const latestMeas = getLatestMeasurement();
    const storePairedEmail = useAuthStore.getState().pairedEmail;

    setEmail(localProfile.email || localSettings.pairedEmail || storePairedEmail || '');
    setRole(localProfile.role || 'USER');
    setHeightCm(localProfile.heightCm != null ? String(localProfile.heightCm) : '');
    setSex(localProfile.sex === 'F' ? 'F' : 'M');
    if (localProfile.birthDate) {
      const parsedBirth = new Date(localProfile.birthDate);
      setBirthDate(
        !isNaN(parsedBirth.getTime())
          ? parsedBirth.toISOString().split('T')[0]
          : localProfile.birthDate,
      );
    } else {
      setBirthDate('');
    }
    setLifestyleMultiplier(
      localProfile.lifestyleMultiplier != null ? String(localProfile.lifestyleMultiplier) : '1.55',
    );

    if (latestMeas?.weightKg != null) {
      setWeightKg(String(latestMeas.weightKg));
      setLoadedLatestWeightKg(latestMeas.weightKg);
    } else {
      setWeightKg('');
      setLoadedLatestWeightKg(null);
    }

    setTargetWeightKg(
      localSettings.targetWeightKg != null ? String(localSettings.targetWeightKg) : '',
    );
    setGoalType(normalizeGoalTypeOption(localSettings.goalType));
    setTargetMode(localSettings.targetMode === 'MANUAL' ? 'MANUAL' : 'AUTO');
    setTargetCalories(
      localSettings.targetCalories != null ? String(localSettings.targetCalories) : '',
    );
    setTargetProteinG(
      localSettings.targetProteinG != null ? String(localSettings.targetProteinG) : '',
    );
    setTargetCarbsG(localSettings.targetCarbsG != null ? String(localSettings.targetCarbsG) : '');
    setTargetFatG(localSettings.targetFatG != null ? String(localSettings.targetFatG) : '');
    setTargetFiberG(localSettings.targetFiberG != null ? String(localSettings.targetFiberG) : '');

    const prov = localSettings.preferredLlmProvider || 'gemini';
    setPreferredProvider(prov);
    setCustomBaseUrl(localSettings.customLlmBaseUrl || '');
    setHasExistingKey(Boolean(localSettings.hasApiKey || hasLocalSecureKey));

    const model = localSettings.preferredLlmModel || '';
    const pMap = LLM_MODEL_PRESETS[prov] || LLM_MODEL_PRESETS.gemini;
    if (model === pMap.fast) {
      setModelPreset('fast');
      setCustomModel('');
    } else if (model === pMap.reasoning) {
      setModelPreset('reasoning');
      setCustomModel('');
    } else if (model === pMap.vision) {
      setModelPreset('vision');
      setCustomModel('');
    } else if (model) {
      setCustomModel(model);
      setModelPreset('custom');
    } else {
      setModelPreset('fast');
      setCustomModel('');
    }
  }, []);

  const loadProfileData = useCallback(async () => {
    setIsLoading(true);
    try {
      if (!isDatabaseInitialized()) {
        await initializeDatabase();
      }
      const localKey = await getLocalLlmApiKey();
      hydrateFromSqlite(Boolean(localKey));

      const authState = useAuthStore.getState();
      const token = await getAccessToken();
      if (authState.appMode !== 'CLOUD_PAIRED' || !token) {
        setTotpEnabled(null);
        return;
      }

      // In CLOUD_PAIRED proviamo ad aggiornare da server mantenendo i dati SQLite se offline
      try {
        const userRes = await apiClient.get('/users/me');
        const user = userRes.data?.data || userRes.data;
        if (user) {
          upsertProfileFromServer(user);
          setTotpEnabled(typeof user.totpEnabled === 'boolean' ? user.totpEnabled : null);
        } else {
          setTotpEnabled(null);
        }
      } catch (userErr: unknown) {
        if (
          typeof userErr === 'object' &&
          userErr !== null &&
          'response' in userErr &&
          (userErr as { response?: { status?: unknown } }).response?.status === 401
        ) {
          throw userErr;
        }
        setTotpEnabled(null);
      }

      try {
        const settingsRes = await apiClient.get('/settings');
        const settings = settingsRes.data?.data || settingsRes.data;
        if (settings) {
          upsertSettingsFromServer(settings);
          await syncFromServerSettings(settings);
        }
      } catch (settingsErr: any) {
        if (settingsErr?.response?.status === 401) throw settingsErr;
      }

      try {
        const measRes = await apiClient.get('/measurements');
        const list = measRes.data?.data || measRes.data;
        if (Array.isArray(list) && list.length > 0) {
          upsertMeasurementFromServer(list[0]);
        }
      } catch (measErr: any) {
        if (measErr?.response?.status === 401) throw measErr;
      }

      hydrateFromSqlite(Boolean(localKey));
    } catch (err: any) {
      if (err?.response?.status === 401) {
        await clearAuthTokens();
        router.replace('/(auth)/welcome' as any);
        return;
      }
      console.warn('Errore caricamento profilo:', err);
    } finally {
      setIsLoading(false);
    }
  }, [hydrateFromSqlite, router, syncFromServerSettings]);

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

  const handleSyncNow = async () => {
    setIsSyncingNow(true);
    setSyncBannerMessage(null);
    try {
      const merge = await mergeStandaloneToCloud({ forceFullPull: false });
      await hapticFeedback.success();
      setSyncBannerMessage(
        `Sincronizzazione completata: ${merge.pushed} inviati, ${merge.mediaUploaded} foto caricate, ${merge.pulled.updated + merge.pulled.deleted} aggiornamenti ricevuti.`,
      );
      await loadProfileData();
    } catch (err: any) {
      await hapticFeedback.warning();
      setSyncBannerMessage(
        err?.message || 'Impossibile completare la sincronizzazione con il server.',
      );
    } finally {
      setIsSyncingNow(false);
    }
  };

  const handleSwitchToStandalone = () => {
    Alert.alert(
      'Passa a Solo Telefono',
      'Scollegherai la sessione dal server Docker ma tutti i tuoi dati locali (misurazioni, allenamenti, nutrizione e foto) resteranno sul telefono.',
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Scollega server',
          onPress: async () => {
            await hapticFeedback.medium();
            await disconnectSessionToStandalone();
            setTotpEnabled(null);
            setSyncBannerMessage(
              'Sei ora in modalità Solo Telefono. Puoi ricollegare un server Docker in qualsiasi momento.',
            );
          },
        },
      ],
    );
  };

  const handleSaveProfile = async () => {
    setIsSaving(true);
    setStatusMessage('');
    await hapticFeedback.medium();

    try {
      if (!isDatabaseInitialized()) {
        await initializeDatabase();
      }

      // 1. Valida dati biometrici e nutrizionali
      let parsedHeight: number | null = null;
      if (heightCm.trim()) {
        parsedHeight = Number(heightCm.trim().replace(',', '.'));
        if (isNaN(parsedHeight) || parsedHeight <= 0) {
          throw new Error('Altezza non valida. Inserisci un numero positivo in cm.');
        }
      }

      let normalizedBirthDate: string | null = null;
      if (birthDate.trim()) {
        const parsedBirth = new Date(birthDate.trim());
        if (isNaN(parsedBirth.getTime())) {
          throw new Error('Data di nascita non valida (usa il formato AAAA-MM-GG).');
        }
        normalizedBirthDate = birthDate.trim();
      }

      const parsedLifestyle = Number(lifestyleMultiplier);
      if (isNaN(parsedLifestyle) || parsedLifestyle < 1.0) {
        throw new Error('Livello di attività non valido.');
      }

      let parsedWeight: number | null = null;
      if (weightKg.trim()) {
        parsedWeight = Number(weightKg.trim().replace(',', '.'));
        if (isNaN(parsedWeight) || parsedWeight <= 0) {
          throw new Error('Peso attuale non valido.');
        }
      }

      let parsedTargetWeight: number | null = null;
      if (targetWeightKg.trim()) {
        parsedTargetWeight = Number(targetWeightKg.trim().replace(',', '.'));
        if (isNaN(parsedTargetWeight) || parsedTargetWeight <= 0) {
          throw new Error('Peso obiettivo non valido.');
        }
      }

      const parseOptionalPositive = (raw: string, label: string): number | null => {
        if (!raw.trim()) return null;
        const val = Number(raw.trim().replace(',', '.'));
        if (isNaN(val) || val < 0) {
          throw new Error(`${label} non valido.`);
        }
        return val;
      };

      const parsedCalories = parseOptionalPositive(targetCalories, 'Calorie target');
      const parsedProtein = parseOptionalPositive(targetProteinG, 'Proteine target');
      const parsedCarbs = parseOptionalPositive(targetCarbsG, 'Carboidrati target');
      const parsedFat = parseOptionalPositive(targetFatG, 'Grassi target');
      const parsedFiber = parseOptionalPositive(targetFiberG, 'Fibre target');

      if (targetMode === 'MANUAL' && (!parsedCalories || parsedCalories <= 0)) {
        throw new Error('In modalità target manuale inserisci almeno le kcal giornaliere.');
      }
      if (targetMode === 'MANUAL' && parsedCalories && parsedCalories < minSafeFloorKcal && !manualFloorConfirmed) {
        throw new Error(
          `Conferma l'avviso di sicurezza per salvare un target manuale inferiore a ${minSafeFloorKcal} kcal/die.`,
        );
      }

      const nowIso = new Date().toISOString();
      const authState = useAuthStore.getState();
      const token = await getAccessToken();
      const isCloudPaired = authState.appMode === 'CLOUD_PAIRED' && Boolean(token);
      const localSyncStatus: 'PENDING' | 'LOCAL_ONLY' = isCloudPaired ? 'PENDING' : 'LOCAL_ONLY';

      // 2. Persistenza immediata in SQLite (funziona 100% offline/standalone)
      upsertLocalProfile({
        heightCm: parsedHeight,
        sex,
        birthDate: normalizedBirthDate,
        lifestyleMultiplier: parsedLifestyle,
        syncStatus: localSyncStatus,
        clientUpdatedAt: nowIso,
      });

      let createdLocalMeasurement: ReturnType<typeof addMeasurement> | null = null;
      if (
        parsedWeight !== null &&
        (loadedLatestWeightKg === null || Math.abs(parsedWeight - loadedLatestWeightKg) > 0.001)
      ) {
        createdLocalMeasurement = addMeasurement({
          weightKg: parsedWeight,
          recordedAt: nowIso,
          syncStatus: localSyncStatus,
          clientUpdatedAt: nowIso,
        });
        setLoadedLatestWeightKg(parsedWeight);
      }

      const trimmedApiKey = llmApiKey.trim();
      if (trimmedApiKey) {
        await setLocalLlmApiKey(trimmedApiKey);
      }

      let resolvedLlmModel: string | undefined;
      if (modelPreset === 'custom') {
        if (isAdvanced && customModel.trim()) {
          resolvedLlmModel = customModel.trim();
        }
      } else {
        const pMap = LLM_MODEL_PRESETS[preferredProvider] || LLM_MODEL_PRESETS.gemini;
        resolvedLlmModel = pMap[modelPreset] || 'gemini-2.5-flash';
      }

      updateLocalSettings(
        {
          preferredLlmProvider: preferredProvider,
          ...(resolvedLlmModel ? { preferredLlmModel: resolvedLlmModel } : {}),
          ...(isAdvanced ? { customLlmBaseUrl: customBaseUrl.trim() || null } : {}),
          targetWeightKg: parsedTargetWeight,
          goalType,
          targetMode,
          targetCalories: parsedCalories !== null ? Math.round(parsedCalories) : null,
          targetProteinG: parsedProtein,
          targetCarbsG: parsedCarbs,
          targetFatG: parsedFat,
          targetFiberG: parsedFiber,
          hasApiKey: Boolean(trimmedApiKey) || hasExistingKey,
        },
        { syncStatus: localSyncStatus, clientUpdatedAt: nowIso },
      );

      if (trimmedApiKey) {
        setHasExistingKey(true);
        setLlmApiKey('');
      }

      if (!isCloudPaired) {
        await hapticFeedback.success();
        setStatusMessage('Dati salvati in locale sul dispositivo.');
        Alert.alert(
          'Salvataggio completato',
          'Profilo, obiettivi nutrizionali e preferenze salvati sul telefono.',
        );
        return;
      }

      // 3. In CLOUD_PAIRED allineiamo col server (con fallback offline idempotente)
      let queuedOffline = false;
      const patchUser: Record<string, any> = {
        sex,
        lifestyleMultiplier: parsedLifestyle,
        clientUpdatedAt: nowIso,
      };
      if (parsedHeight !== null) patchUser.heightCm = parsedHeight;
      if (normalizedBirthDate !== null) patchUser.birthDate = normalizedBirthDate;

      try {
        await apiClient.patch('/users/me', patchUser);
        markProfileSynced(nowIso);
      } catch (e: any) {
        const status = e?.response?.status;
        if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
          throw e;
        }
        queuedOffline = true;
        await offlineSyncService.enqueue('UPDATE_PROFILE', patchUser);
      }

      if (createdLocalMeasurement) {
        const measurementPayload = {
          weightKg: createdLocalMeasurement.weightKg,
          recordedAt: createdLocalMeasurement.recordedAt,
          clientSideId: createdLocalMeasurement.clientSideId || createdLocalMeasurement.id,
        };
        try {
          const measRes = await apiClient.post('/measurements', measurementPayload);
          const created = measRes.data?.data || measRes.data;
          if (created && typeof created === 'object') {
            upsertMeasurementFromServer({
              ...created,
              clientSideId: measurementPayload.clientSideId,
            });
          }
        } catch (e: any) {
          const status = e?.response?.status;
          if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
            throw e;
          }
          queuedOffline = true;
          await offlineSyncService.enqueue('CREATE_MEASUREMENT', measurementPayload);
        }
      }

      const baseSettingsPayload: Record<string, any> = {
        preferredLlmProvider: preferredProvider,
        goalType,
        targetMode,
        clientUpdatedAt: nowIso,
      };
      if (isAdvanced) {
        baseSettingsPayload.customLlmBaseUrl = customBaseUrl.trim() || null;
      }
      if (parsedTargetWeight !== null) {
        baseSettingsPayload.targetWeightKg = parsedTargetWeight;
      }
      if (targetMode === 'MANUAL') {
        if (parsedCalories !== null) baseSettingsPayload.targetCalories = Math.round(parsedCalories);
        if (parsedProtein !== null) baseSettingsPayload.targetProteinG = parsedProtein;
        if (parsedCarbs !== null) baseSettingsPayload.targetCarbsG = parsedCarbs;
        if (parsedFat !== null) baseSettingsPayload.targetFatG = parsedFat;
        if (parsedFiber !== null) baseSettingsPayload.targetFiberG = parsedFiber;
      }
      if (resolvedLlmModel) {
        baseSettingsPayload.preferredLlmModel = resolvedLlmModel;
      }

      const onlineSettingsPayload = trimmedApiKey
        ? { ...baseSettingsPayload, llmApiKey: trimmedApiKey }
        : baseSettingsPayload;

      try {
        await apiClient.patch('/settings', onlineSettingsPayload);
        markSettingsSynced(nowIso);
      } catch (e: any) {
        const status = e?.response?.status;
        if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
          throw e;
        }
        queuedOffline = true;
        await offlineSyncService.enqueue('UPDATE_SETTINGS', baseSettingsPayload);
      }

      await hapticFeedback.success();
      if (queuedOffline) {
        setStatusMessage('Salvato in locale. Verrà sincronizzato al prossimo collegamento.');
        Alert.alert(
          'Salvato offline',
          'Dati aggiornati sul dispositivo. Saranno sincronizzati automaticamente appena il server torna online.',
        );
      } else {
        setStatusMessage('Dati personali e preferenze salvati con successo.');
        Alert.alert(
          'Salvataggio completato',
          'I tuoi parametri fisici, obiettivi e preferenze AI sono stati aggiornati.',
        );
      }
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
    const isPaired = useAuthStore.getState().appMode === 'CLOUD_PAIRED';
    if (!isPaired) {
      await hapticFeedback.light();
      await setAppMode('UNBOARDED');
      router.replace('/(auth)/welcome' as any);
      return;
    }

    Alert.alert(
      'Disconnessione',
      'Vuoi disconnettere il tuo account dal server? Puoi sempre usare Solo Telefono senza perdere i dati locali.',
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Disconnetti',
          style: 'destructive',
          onPress: async () => {
            await hapticFeedback.medium();
            await logoutSession();
            router.replace('/(auth)/welcome' as any);
          },
        },
      ],
    );
  };

  const handleClearLocalData = () => {
    Alert.alert(
      'Cancella dati locali',
      'Questa azione elimina tutti i tuoi log locali (allenamenti, pasti, misurazioni, ricette e foto) su questo dispositivo.',
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Elimina tutto',
          style: 'destructive',
          onPress: async () => {
            await hapticFeedback.medium();
            await clearUserOwnedLocalData();
            await setAppMode('UNBOARDED');
            router.replace('/(auth)/welcome' as any);
          },
        },
      ],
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

  const isCloudPaired = appMode === 'CLOUD_PAIRED';

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <MedicalDisclaimerBanner style={{ marginBottom: 12 }} />
        {/* Intestazione Profilo */}
        <View style={styles.profileHeaderCard}>
          <View style={styles.profileIdentityGroup}>
            <View style={styles.avatarCircle}>
              <UserIcon size={20} color={colors.primary} />
            </View>
            <View style={styles.profileIdentityTextWrap}>
              <Text style={styles.profileEmailText} numberOfLines={1}>
                {isCloudPaired ? email || pairedEmail || 'Account collegato' : 'Profilo Solo Telefono'}
              </Text>
              <Text style={styles.profileSubtitleText}>
                {isCloudPaired
                  ? 'Sincronizzato con il tuo server HaruKaizen'
                  : 'Dati privati salvati sul dispositivo'}
              </Text>
            </View>
          </View>
          <View style={[styles.roleBadge, !isCloudPaired && styles.modeLocalBadge]}>
            <Text style={[styles.roleText, !isCloudPaired && styles.modeLocalBadgeText]}>
              {isCloudPaired ? (role === 'ADMIN' ? 'Admin' : 'Cloud') : 'Locale'}
            </Text>
          </View>
        </View>

        {/* Scheda Modalità & Collegamento Server Docker */}
        <View style={[styles.card, { marginBottom: 16 }]}>
          <View style={styles.modeCardHeaderRow}>
            <View style={styles.modeCardIconWrap}>
              <ShieldCheckIcon size={18} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardHeader}>
                {isCloudPaired ? 'Collegato al server Docker' : 'Modalità Solo Telefono'}
              </Text>
              <Text style={styles.themeOptionSub}>
                {isCloudPaired
                  ? `Server attivo: ${API_BASE_URL}`
                  : 'Zero server richiesti · Upgrade con QR disponibile'}
              </Text>
            </View>
          </View>

          <Text style={[styles.subCardText, { marginTop: 10 }]}>
            {isCloudPaired
              ? 'Tutti i tuoi dati vengono salvati prima in locale sul telefono e sincronizzati con il tuo server privato.'
              : 'Tutti i tuoi allenamenti, pasti, misurazioni e foto restano esclusivamente sul telefono. Quando vuoi puoi collegare un tuo server Docker senza perdere nulla.'}
          </Text>

          {syncBannerMessage ? (
            <View testID="profile-sync-banner" style={[styles.pingBox, styles.pingSuccess]}>
              <Text style={[styles.pingText, styles.pingTextSuccess]}>{syncBannerMessage}</Text>
            </View>
          ) : null}

          {!isCloudPaired ? (
            <View style={styles.pairingActionsCol}>
              <TouchableOpacity
                style={styles.btnPrimaryAction}
                onPress={() => {
                  hapticFeedback.light();
                  setIsQrModalOpen(true);
                }}
                activeOpacity={0.85}
              >
                <Text style={styles.btnSaveText}>Collega al server Docker (QR)</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.btnSecondaryAction}
                onPress={() => {
                  hapticFeedback.light();
                  router.push('/(auth)/login' as any);
                }}
                activeOpacity={0.85}
              >
                <Text style={styles.btnSecondaryActionText}>Accedi o registrati con Email</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.pairingActionsCol}>
              <TouchableOpacity
                testID="profile-sync-now-btn"
                style={[styles.btnPrimaryAction, isSyncingNow && styles.btnSaveDisabled]}
                onPress={handleSyncNow}
                disabled={isSyncingNow}
                activeOpacity={0.85}
              >
                {isSyncingNow ? (
                  <ActivityIndicator color={colors.onPrimary} />
                ) : (
                  <Text style={styles.btnSaveText}>Fondi / Sincronizza ora</Text>
                )}
              </TouchableOpacity>
              <View style={styles.endpointBtnRow}>
                <TouchableOpacity
                  style={[styles.endpointBtn, styles.endpointBtnPing]}
                  onPress={() => {
                    hapticFeedback.light();
                    setIsQrModalOpen(true);
                  }}
                >
                  <Text style={styles.endpointBtnTextPing}>Scansiona QR</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.endpointBtn, styles.endpointBtnReset]}
                  onPress={handleSwitchToStandalone}
                >
                  <Text style={styles.endpointBtnTextReset}>Passa a Solo Telefono</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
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
              testID="profile-exp-mode-SIMPLE"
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
              testID="profile-exp-mode-ADVANCED"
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

        {/* Obiettivi nutrizionali */}
        <View style={[styles.card, { marginTop: 16 }]}>
          <Text style={styles.cardHeader}>Obiettivi nutrizionali</Text>
          <Text style={styles.subCardText}>
            Imposta il tuo obiettivo calorico e scegli tra calcolo TDEE automatico o target manuali.
          </Text>

          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Obiettivo</Text>
            <View style={styles.modelPresetRow}>
              {[
                { id: 'CUT' as const, label: 'Dimagrimento' },
                { id: 'MAINTENANCE' as const, label: 'Mantenimento' },
                { id: 'BULK' as const, label: 'Massa' },
              ].map((opt) => (
                <TouchableOpacity
                  key={opt.id}
                  style={[
                    styles.modelPresetBtn,
                    goalType === opt.id && styles.modelPresetBtnActive,
                  ]}
                  onPress={() => setGoalType(opt.id)}
                >
                  <Text
                    style={[
                      styles.modelPresetBtnText,
                      goalType === opt.id && styles.modelPresetBtnTextActive,
                    ]}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Calcolo fabbisogno</Text>
            <View style={styles.sexButtonsRow}>
              <TouchableOpacity
                style={[styles.sexBtn, targetMode === 'AUTO' && styles.sexBtnActive]}
                onPress={() => setTargetMode('AUTO')}
              >
                <Text style={[styles.sexBtnText, targetMode === 'AUTO' && styles.sexBtnTextActive]}>
                  Automatico (TDEE)
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.sexBtn, targetMode === 'MANUAL' && styles.sexBtnActive]}
                onPress={() => setTargetMode('MANUAL')}
              >
                <Text style={[styles.sexBtnText, targetMode === 'MANUAL' && styles.sexBtnTextActive]}>
                  Manuale
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {targetMode === 'MANUAL' && (
            <>
              <View style={styles.rowFields}>
                <View style={[styles.fieldGroup, { flex: 1 }]}>
                  <Text style={styles.fieldLabel}>Calorie (kcal)</Text>
                  <TextInput
                    style={styles.textInput}
                    value={targetCalories}
                    onChangeText={(val) => {
                      setTargetCalories(val);
                      setManualFloorConfirmed(false);
                    }}
                    placeholder="2200"
                    placeholderTextColor={colors.textDim}
                    keyboardType="numeric"
                  />
                </View>
                <View style={[styles.fieldGroup, { flex: 1 }]}>
                  <Text style={styles.fieldLabel}>Proteine (g)</Text>
                  <TextInput
                    style={styles.textInput}
                    value={targetProteinG}
                    onChangeText={setTargetProteinG}
                    placeholder="150"
                    placeholderTextColor={colors.textDim}
                    keyboardType="decimal-pad"
                  />
                </View>
              </View>
              <View style={styles.rowFields}>
                <View style={[styles.fieldGroup, { flex: 1 }]}>
                  <Text style={styles.fieldLabel}>Carboidrati (g)</Text>
                  <TextInput
                    style={styles.textInput}
                    value={targetCarbsG}
                    onChangeText={setTargetCarbsG}
                    placeholder="220"
                    placeholderTextColor={colors.textDim}
                    keyboardType="decimal-pad"
                  />
                </View>
                <View style={[styles.fieldGroup, { flex: 1 }]}>
                  <Text style={styles.fieldLabel}>Grassi (g)</Text>
                  <TextInput
                    style={styles.textInput}
                    value={targetFatG}
                    onChangeText={setTargetFatG}
                    placeholder="70"
                    placeholderTextColor={colors.textDim}
                    keyboardType="decimal-pad"
                  />
                </View>
                <View style={[styles.fieldGroup, { flex: 1 }]}>
                  <Text style={styles.fieldLabel}>Fibre (g)</Text>
                  <TextInput
                    style={styles.textInput}
                    value={targetFiberG}
                    onChangeText={setTargetFiberG}
                    placeholder="30"
                    placeholderTextColor={colors.textDim}
                    keyboardType="decimal-pad"
                  />
                </View>
              </View>
              {isManualBelowFloor && (
                <View
                  testID="mobile-manual-floor-warning"
                  style={{
                    marginTop: 8,
                    padding: 12,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: colors.danger,
                    backgroundColor: colors.dangerSoft,
                    gap: 8,
                  }}
                >
                  <View
                    style={{
                      alignSelf: 'flex-start',
                      paddingHorizontal: 8,
                      paddingVertical: 2,
                      borderRadius: 999,
                      backgroundColor: colors.warning,
                    }}
                  >
                    <Text style={{ fontSize: 10, fontWeight: '700', color: '#FFFFFF' }}>
                      Sotto soglia consigliata
                    </Text>
                  </View>
                  <Text style={{ fontSize: 12, lineHeight: 17, color: colors.text }}>
                    Il target manuale inserito ({Math.round(parsedManualCaloriesPreview)} kcal) è
                    inferiore al minimo di sicurezza consigliato ({minSafeFloorKcal} kcal/die).
                    Prosegui solo se prescritto da un medico o nutrizionista.
                  </Text>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <Text style={{ flex: 1, fontSize: 12, fontWeight: '600', color: colors.text }}>
                      Confermo indicazione medica
                    </Text>
                    <Switch
                      testID="mobile-manual-floor-confirm-switch"
                      value={manualFloorConfirmed}
                      onValueChange={setManualFloorConfirmed}
                      trackColor={{ false: colors.cardBorder, true: colors.danger }}
                    />
                  </View>
                </View>
              )}
            </>
          )}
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

        {/* Wearables & Biometria */}
        <TouchableOpacity
          testID="profile-open-wearables-btn"
          style={[styles.coachShortcutCard, { marginTop: 16 }]}
          onPress={() => {
            void hapticFeedback.light();
            setIsWearablesModalOpen(true);
          }}
          activeOpacity={0.85}
        >
          <View style={styles.coachShortcutLeft}>
            <View style={styles.coachShortcutIconWrap}>
              <ShieldCheckIcon size={18} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.coachShortcutTitle}>
                {Platform.OS === 'ios' ? 'Apple Salute & Wearables' : 'Health Connect & Wearables'}
              </Text>
              <Text style={styles.coachShortcutSub}>
                Passi, sonno, FC, HRV, peso e calorie informative
              </Text>
            </View>
          </View>
          <View style={styles.coachShortcutPill}>
            <Text style={styles.coachShortcutPillText}>Configura</Text>
          </View>
        </TouchableOpacity>

        {/* Sicurezza & Sessione */}
        <View style={[styles.card, { marginTop: 16 }]}>
          <Text style={styles.cardHeader}>Sicurezza e dati locali</Text>
          <Text style={styles.sessionInfoText}>
            {isCloudPaired
              ? 'La sessione è protetta su questo dispositivo con token cifrati localmente.'
              : 'I tuoi dati risiedono solo sul telefono in SQLite locale, senza invio a terzi.'}
          </Text>

          {isCloudPaired ? (
            <View style={styles.twoFactorStatusBox}>
              <View
                testID="profile-2fa-status-badge"
                style={[
                  styles.twoFactorBadge,
                  totpEnabled === true
                    ? styles.twoFactorBadgeEnabled
                    : totpEnabled === false
                      ? styles.twoFactorBadgeDisabled
                      : styles.twoFactorBadgeUnknown,
                ]}
              >
                <ShieldCheckIcon
                  size={14}
                  color={
                    totpEnabled === true
                      ? colors.primary
                      : totpEnabled === false
                        ? colors.warning
                        : colors.textMuted
                  }
                />
                <Text
                  style={[
                    styles.twoFactorBadgeText,
                    totpEnabled === true
                      ? styles.twoFactorBadgeTextEnabled
                      : totpEnabled === false
                        ? styles.twoFactorBadgeTextDisabled
                        : styles.twoFactorBadgeTextUnknown,
                  ]}
                >
                  {totpEnabled === true
                    ? '2FA: Attiva'
                    : totpEnabled === false
                      ? '2FA: Non attiva'
                      : 'Stato 2FA non verificabile offline'}
                </Text>
              </View>
              <Text style={styles.twoFactorHintText}>
                Attivazione, QR e codici di recupero 2FA si gestiscono dalla Web App in /security.
              </Text>
            </View>
          ) : null}

          <View style={styles.pairingActionsCol}>
            {isCloudPaired ? (
              <TouchableOpacity
                style={styles.btnLogout}
                onPress={handleLogout}
                activeOpacity={0.85}
              >
                <Text style={styles.btnLogoutText}>Disconnetti account</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={styles.btnSecondaryAction}
                onPress={handleLogout}
                activeOpacity={0.85}
              >
                <Text style={styles.btnSecondaryActionText}>Torna alla schermata iniziale</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={styles.btnDangerOutline}
              onPress={handleClearLocalData}
              activeOpacity={0.85}
            >
              <Text style={styles.btnLogoutText}>Cancella tutti i dati locali</Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>

      <QrPairingModal
        visible={isQrModalOpen}
        initialServerUrl={serverUrlInput}
        onClose={() => setIsQrModalOpen(false)}
        onPaired={async ({ serverUrl, merge }) => {
          setServerUrlInput(serverUrl);
          setSyncBannerMessage(
            `Collegato a ${serverUrl}! Uniti ${merge.pushed} dati locali, ${merge.mediaUploaded} foto e ${merge.pulled.updated + merge.pulled.deleted} aggiornamenti dal server.`,
          );
          await loadProfileData();
        }}
      />

      <WearablesSettingsModal
        visible={isWearablesModalOpen}
        onClose={() => setIsWearablesModalOpen(false)}
        onSynced={() => {
          void loadProfileData();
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
    modeLocalBadge: {
      backgroundColor: colors.primarySoft,
    },
    modeLocalBadgeText: {
      color: colors.primary,
    },
    modeCardHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    modeCardIconWrap: {
      width: 38,
      height: 38,
      borderRadius: 12,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pairingActionsCol: {
      gap: 10,
    },
    btnPrimaryAction: {
      backgroundColor: colors.primary,
      paddingVertical: 13,
      borderRadius: 16,
      alignItems: 'center',
    },
    btnSecondaryAction: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingVertical: 13,
      borderRadius: 16,
      alignItems: 'center',
    },
    btnSecondaryActionText: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '600',
    },
    btnDangerOutline: {
      backgroundColor: 'transparent',
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingVertical: 12,
      borderRadius: 16,
      alignItems: 'center',
    },
    twoFactorStatusBox: {
      marginBottom: 14,
      gap: 6,
    },
    twoFactorBadge: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 11,
      paddingVertical: 6,
      borderRadius: 999,
      borderWidth: 1,
    },
    twoFactorBadgeEnabled: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.cardBorderGlow,
    },
    twoFactorBadgeDisabled: {
      backgroundColor: colors.secondaryContainer,
      borderColor: colors.warning,
    },
    twoFactorBadgeUnknown: {
      backgroundColor: colors.cardContainer,
      borderColor: colors.cardBorder,
    },
    twoFactorBadgeText: {
      fontSize: 12,
      fontWeight: '700',
    },
    twoFactorBadgeTextEnabled: {
      color: colors.primary,
    },
    twoFactorBadgeTextDisabled: {
      color: colors.warning,
    },
    twoFactorBadgeTextUnknown: {
      color: colors.textMuted,
    },
    twoFactorHintText: {
      color: colors.textDim,
      fontSize: 12,
      lineHeight: 17,
    },
  });
