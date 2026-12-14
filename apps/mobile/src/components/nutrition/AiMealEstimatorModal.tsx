import React, { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import Svg, { Path } from 'react-native-svg';
import { apiClient } from '../../services/api';
import { ThemeColors, useThemeColors } from '../../stores/themeStore';
import { hapticFeedback } from '../../utils/haptics';
import { CameraIcon, FlameIcon } from '../ZenIcons';

export type MealTypeOption = 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK';

export interface AiMealEstimateResult {
  foodName: string;
  estimatedWeightG: number;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number;
  confidenceScore?: number;
  notes?: string;
}

interface AiMealEstimatorModalProps {
  visible: boolean;
  onClose: () => void;
  isStandalone: boolean;
  defaultMealType: MealTypeOption;
  initialMode?: 'TEXT' | 'PHOTO';
  onSaveEstimatedMeal: (
    estimate: AiMealEstimateResult & { mealType: MealTypeOption },
  ) => Promise<void> | void;
  onSwitchToQuickAdd?: () => void;
}

const MEAL_TYPE_OPTIONS: { value: MealTypeOption; label: string }[] = [
  { value: 'BREAKFAST', label: 'Colazione' },
  { value: 'LUNCH', label: 'Pranzo' },
  { value: 'DINNER', label: 'Cena' },
  { value: 'SNACK', label: 'Snack' },
];

const QUICK_PROMPT_CHIPS = [
  '150g pollo alla griglia, 80g riso basmati, 1 cucchiaio olio EVO',
  '200g yogurt greco 0%, 30g avena, 15g miele e mirtilli',
  '120g pasta al pomodoro con 20g parmigiano',
];

function SparkleGlyph({ color, size = 18 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z"
        stroke={color}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function parsePositiveNumber(raw: string, fallback = 0): number {
  const normalized = raw.replace(',', '.').trim();
  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return parsed;
}

const AiMealEstimatorContent: React.FC<Omit<AiMealEstimatorModalProps, 'visible'>> = ({
  onClose,
  isStandalone,
  defaultMealType,
  initialMode = 'TEXT',
  onSaveEstimatedMeal,
  onSwitchToQuickAdd,
}) => {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView | null>(null);

  const [mode, setMode] = useState<'TEXT' | 'PHOTO'>(initialMode);
  const [mealType, setMealType] = useState<MealTypeOption>(defaultMealType);
  const [textPrompt, setTextPrompt] = useState('');
  const [photoPrompt, setPhotoPrompt] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [estimate, setEstimate] = useState<AiMealEstimateResult | null>(null);
  const [editName, setEditName] = useState('');
  const [editWeight, setEditWeight] = useState('100');
  const [editCalories, setEditCalories] = useState('0');
  const [editProtein, setEditProtein] = useState('0');
  const [editCarbs, setEditCarbs] = useState('0');
  const [editFat, setEditFat] = useState('0');
  const [editFiber, setEditFiber] = useState('0');

  const applyEstimateToForm = (raw: Record<string, unknown>) => {
    const parsed: AiMealEstimateResult = {
      foodName:
        typeof raw.foodName === 'string' && raw.foodName.trim().length > 0
          ? raw.foodName.trim()
          : 'Pasto stimato con AI',
      estimatedWeightG:
        typeof raw.estimatedWeightG === 'number' &&
        Number.isFinite(raw.estimatedWeightG) &&
        raw.estimatedWeightG > 0
          ? Math.round(raw.estimatedWeightG)
          : 150,
      calories:
        typeof raw.calories === 'number' && Number.isFinite(raw.calories)
          ? Math.round(raw.calories)
          : 0,
      proteinG:
        typeof raw.proteinG === 'number' && Number.isFinite(raw.proteinG)
          ? Number(raw.proteinG.toFixed(1))
          : 0,
      carbsG:
        typeof raw.carbsG === 'number' && Number.isFinite(raw.carbsG)
          ? Number(raw.carbsG.toFixed(1))
          : 0,
      fatG:
        typeof raw.fatG === 'number' && Number.isFinite(raw.fatG)
          ? Number(raw.fatG.toFixed(1))
          : 0,
      fiberG:
        typeof raw.fiberG === 'number' && Number.isFinite(raw.fiberG)
          ? Number(raw.fiberG.toFixed(1))
          : 0,
      confidenceScore:
        typeof raw.confidenceScore === 'number' && Number.isFinite(raw.confidenceScore)
          ? raw.confidenceScore
          : undefined,
      notes: typeof raw.notes === 'string' ? raw.notes : undefined,
    };

    setEstimate(parsed);
    setEditName(parsed.foodName);
    setEditWeight(String(parsed.estimatedWeightG));
    setEditCalories(String(parsed.calories));
    setEditProtein(String(parsed.proteinG));
    setEditCarbs(String(parsed.carbsG));
    setEditFat(String(parsed.fatG));
    setEditFiber(String(parsed.fiberG));
  };

  const handleAnalyzeText = async () => {
    if (isStandalone) return;
    const trimmed = textPrompt.trim();
    if (trimmed.length < 3) {
      setErrorMessage('Descrivi il pasto con almeno 3 caratteri per ottenere una stima.');
      return;
    }

    setIsAnalyzing(true);
    setErrorMessage(null);
    hapticFeedback.light();

    try {
      const response = await apiClient.post(
        '/nutrition/ai/estimate-text',
        { description: trimmed },
        { timeout: 30000 },
      );
      const payload = (response.data?.data ?? response.data) as Record<string, unknown>;
      if (!payload || typeof payload !== 'object') {
        throw new Error('Risposta AI non valida');
      }
      applyEstimateToForm(payload);
      hapticFeedback.success();
    } catch (err: unknown) {
      const maybeAxios = err as { response?: { data?: { message?: string } }; message?: string };
      const msg =
        maybeAxios?.response?.data?.message ||
        maybeAxios?.message ||
        'Impossibile contattare il servizio di stima AI sul server.';
      setErrorMessage(typeof msg === 'string' ? msg : 'Errore durante la stima AI.');
      hapticFeedback.warning();
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleCaptureAndAnalyzePhoto = async () => {
    if (isStandalone) return;
    if (!cameraRef.current) {
      setErrorMessage('Fotocamera non pronta. Attendi un istante e riprova.');
      return;
    }

    setIsAnalyzing(true);
    setErrorMessage(null);
    hapticFeedback.light();

    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.7,
        skipProcessing: Platform.OS === 'android',
      });

      if (!photo?.uri) {
        throw new Error('Acquisizione immagine non riuscita');
      }

      const formData = new FormData();
      formData.append('image', {
        uri: photo.uri,
        name: 'meal-photo.jpg',
        type: 'image/jpeg',
      } as unknown as Blob);
      if (photoPrompt.trim().length > 0) {
        formData.append('prompt', photoPrompt.trim());
      }

      const response = await apiClient.post('/nutrition/ai/estimate-image', formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
        timeout: 45000,
      });

      const payload = (response.data?.data ?? response.data) as Record<string, unknown>;
      if (!payload || typeof payload !== 'object') {
        throw new Error('Risposta AI non valida');
      }
      applyEstimateToForm(payload);
      hapticFeedback.success();
    } catch (err: unknown) {
      const maybeAxios = err as { response?: { data?: { message?: string } }; message?: string };
      const msg =
        maybeAxios?.response?.data?.message ||
        maybeAxios?.message ||
        'Analisi foto non riuscita. Verifica connessione e configurazione AI del server.';
      setErrorMessage(typeof msg === 'string' ? msg : 'Errore analisi foto.');
      hapticFeedback.warning();
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleConfirmSave = async () => {
    const finalName = editName.trim();
    if (!finalName) {
      Alert.alert('Nome mancante', 'Inserisci un nome per il pasto prima di salvare.');
      return;
    }
    const finalWeight = Math.max(1, Math.round(parsePositiveNumber(editWeight, 100)));
    const finalCalories = Math.round(parsePositiveNumber(editCalories, 0));
    const finalProtein = Number(parsePositiveNumber(editProtein, 0).toFixed(1));
    const finalCarbs = Number(parsePositiveNumber(editCarbs, 0).toFixed(1));
    const finalFat = Number(parsePositiveNumber(editFat, 0).toFixed(1));
    const finalFiber = Number(parsePositiveNumber(editFiber, 0).toFixed(1));

    setIsSaving(true);
    try {
      await onSaveEstimatedMeal({
        foodName: finalName,
        estimatedWeightG: finalWeight,
        calories: finalCalories,
        proteinG: finalProtein,
        carbsG: finalCarbs,
        fatG: finalFat,
        fiberG: finalFiber,
        mealType,
        notes: estimate?.notes,
      });
      hapticFeedback.success();
      onClose();
    } catch {
      Alert.alert('Errore salvataggio', 'Non è stato possibile salvare il pasto stimato.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <View style={styles.overlay}>
      <View style={styles.sheet}>
        <View style={styles.headerRow}>
          <View style={styles.titleCluster}>
            <View style={styles.iconBadge}>
              <SparkleGlyph color={colors.primary} size={18} />
            </View>
            <View>
              <Text style={styles.title}>Stima Pasto AI</Text>
              <Text style={styles.subtitle}>Testo naturale o foto piatto</Text>
            </View>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Text style={styles.closeBtnText}>Chiudi</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.segmentRow}>
          <TouchableOpacity
            style={[styles.segmentBtn, mode === 'TEXT' && styles.segmentBtnActive]}
            onPress={() => {
              setMode('TEXT');
              setErrorMessage(null);
            }}
          >
            <SparkleGlyph
              color={mode === 'TEXT' ? colors.onPrimary : colors.textMuted}
              size={15}
            />
            <Text
              style={[styles.segmentText, mode === 'TEXT' && styles.segmentTextActive]}
            >
              AI Testo
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.segmentBtn, mode === 'PHOTO' && styles.segmentBtnActive]}
            onPress={() => {
              setMode('PHOTO');
              setErrorMessage(null);
            }}
          >
            <CameraIcon
              color={mode === 'PHOTO' ? colors.onPrimary : colors.textMuted}
              size={15}
            />
            <Text
              style={[styles.segmentText, mode === 'PHOTO' && styles.segmentTextActive]}
            >
              AI Foto
            </Text>
          </TouchableOpacity>
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {isStandalone ? (
            <View style={styles.standaloneCard}>
              <Text style={styles.standaloneTitle}>Modalità Standalone (Zero-Server)</Text>
              <Text style={styles.standaloneBody}>
                La stima AI tramite testo o foto invia la richiesta al tuo server personale e non è
                disponibile offline in modalità Standalone. Puoi registrare all&apos;istante tramite
                Preferiti, Recenti, Barcode o Inserimento Rapido.
              </Text>
              {onSwitchToQuickAdd && (
                <TouchableOpacity
                  style={styles.secondaryActionBtn}
                  onPress={() => {
                    onClose();
                    onSwitchToQuickAdd();
                  }}
                >
                  <FlameIcon color={colors.primary} size={15} />
                  <Text style={styles.secondaryActionText}>Apri Inserimento Rapido</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : !estimate ? (
            mode === 'TEXT' ? (
              <View style={styles.section}>
                <Text style={styles.fieldLabel}>Descrivi cosa hai mangiato</Text>
                <TextInput
                  style={styles.textArea}
                  value={textPrompt}
                  onChangeText={setTextPrompt}
                  placeholder="Es: 150g petto di pollo alla piastra con 80g riso basmati e zucchine"
                  placeholderTextColor={colors.textDim}
                  multiline
                  numberOfLines={4}
                  textAlignVertical="top"
                />

                <Text style={styles.chipsHeading}>Esempi rapidi</Text>
                <View style={styles.chipsWrap}>
                  {QUICK_PROMPT_CHIPS.map((sample) => (
                    <TouchableOpacity
                      key={sample}
                      style={styles.chipBtn}
                      onPress={() => setTextPrompt(sample)}
                    >
                      <Text style={styles.chipText} numberOfLines={1}>
                        {sample}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {errorMessage && <Text style={styles.errorText}>{errorMessage}</Text>}

                <TouchableOpacity
                  style={[styles.primaryBtn, isAnalyzing && styles.disabledBtn]}
                  disabled={isAnalyzing}
                  onPress={handleAnalyzeText}
                >
                  {isAnalyzing ? (
                    <ActivityIndicator size="small" color={colors.onPrimary} />
                  ) : (
                    <Text style={styles.primaryBtnText}>Analizza con AI</Text>
                  )}
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.section}>
                {!permission?.granted ? (
                  <View style={styles.permissionCard}>
                    <CameraIcon color={colors.primary} size={28} />
                    <Text style={styles.permissionTitle}>Accesso fotocamera necessario</Text>
                    <Text style={styles.permissionBody}>
                      Consenti la fotocamera per inquadrare il piatto e ottenere macro stimati.
                    </Text>
                    <TouchableOpacity
                      style={styles.primaryBtn}
                      onPress={() => {
                        void requestPermission();
                      }}
                    >
                      <Text style={styles.primaryBtnText}>Abilita Fotocamera</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <>
                    <View style={styles.cameraFrame}>
                      <CameraView
                        ref={cameraRef}
                        style={styles.cameraPreview}
                        facing="back"
                      />
                    </View>
                    <Text style={styles.fieldLabel}>Dettaglio opzionale</Text>
                    <TextInput
                      style={styles.input}
                      value={photoPrompt}
                      onChangeText={setPhotoPrompt}
                      placeholder="Es: porzione media, condito con 1 cucchiaio d'olio"
                      placeholderTextColor={colors.textDim}
                    />

                    {errorMessage && <Text style={styles.errorText}>{errorMessage}</Text>}

                    <TouchableOpacity
                      style={[styles.primaryBtn, isAnalyzing && styles.disabledBtn]}
                      disabled={isAnalyzing}
                      onPress={handleCaptureAndAnalyzePhoto}
                    >
                      {isAnalyzing ? (
                        <ActivityIndicator size="small" color={colors.onPrimary} />
                      ) : (
                        <Text style={styles.primaryBtnText}>Scatta &amp; Analizza Piatto</Text>
                      )}
                    </TouchableOpacity>
                  </>
                )}
              </View>
            )
          ) : (
            <View style={styles.section}>
              <View style={styles.estimateHeader}>
                <Text style={styles.estimateBadge}>
                  Stima AI{' '}
                  {typeof estimate.confidenceScore === 'number'
                    ? `(${Math.round(estimate.confidenceScore * 100)}% confidenza)`
                    : 'pronta'}
                </Text>
                <TouchableOpacity onPress={() => setEstimate(null)}>
                  <Text style={styles.retryLink}>Nuova analisi</Text>
                </TouchableOpacity>
              </View>

              {estimate.notes ? (
                <Text style={styles.notesBanner}>{estimate.notes}</Text>
              ) : null}

              <Text style={styles.fieldLabel}>Pasto di destinazione</Text>
              <View style={styles.mealTypeRow}>
                {MEAL_TYPE_OPTIONS.map((opt) => (
                  <TouchableOpacity
                    key={opt.value}
                    style={[
                      styles.mealChip,
                      mealType === opt.value && styles.mealChipActive,
                    ]}
                    onPress={() => setMealType(opt.value)}
                  >
                    <Text
                      style={[
                        styles.mealChipText,
                        mealType === opt.value && styles.mealChipTextActive,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.fieldLabel}>Nome alimento / piatto</Text>
              <TextInput
                style={styles.input}
                value={editName}
                onChangeText={setEditName}
                placeholderTextColor={colors.textDim}
              />

              <View style={styles.gridRow}>
                <View style={styles.gridCol}>
                  <Text style={styles.fieldLabel}>Peso stimato (g)</Text>
                  <TextInput
                    style={styles.input}
                    value={editWeight}
                    onChangeText={setEditWeight}
                    keyboardType="numeric"
                  />
                </View>
                <View style={styles.gridCol}>
                  <Text style={styles.fieldLabel}>Calorie (kcal)</Text>
                  <TextInput
                    style={styles.input}
                    value={editCalories}
                    onChangeText={setEditCalories}
                    keyboardType="numeric"
                  />
                </View>
              </View>

              <View style={styles.gridRow}>
                <View style={styles.gridCol}>
                  <Text style={styles.fieldLabel}>Proteine (g)</Text>
                  <TextInput
                    style={styles.input}
                    value={editProtein}
                    onChangeText={setEditProtein}
                    keyboardType="decimal-pad"
                  />
                </View>
                <View style={styles.gridCol}>
                  <Text style={styles.fieldLabel}>Carbo (g)</Text>
                  <TextInput
                    style={styles.input}
                    value={editCarbs}
                    onChangeText={setEditCarbs}
                    keyboardType="decimal-pad"
                  />
                </View>
              </View>

              <View style={styles.gridRow}>
                <View style={styles.gridCol}>
                  <Text style={styles.fieldLabel}>Grassi (g)</Text>
                  <TextInput
                    style={styles.input}
                    value={editFat}
                    onChangeText={setEditFat}
                    keyboardType="decimal-pad"
                  />
                </View>
                <View style={styles.gridCol}>
                  <Text style={styles.fieldLabel}>Fibre (g)</Text>
                  <TextInput
                    style={styles.input}
                    value={editFiber}
                    onChangeText={setEditFiber}
                    keyboardType="decimal-pad"
                  />
                </View>
              </View>

              <TouchableOpacity
                style={[styles.primaryBtn, isSaving && styles.disabledBtn]}
                disabled={isSaving}
                onPress={handleConfirmSave}
              >
                {isSaving ? (
                  <ActivityIndicator size="small" color={colors.onPrimary} />
                ) : (
                  <Text style={styles.primaryBtnText}>Registra nel diario</Text>
                )}
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>
      </View>
    </View>
  );
};

export const AiMealEstimatorModal: React.FC<AiMealEstimatorModalProps> = ({
  visible,
  onClose,
  ...rest
}) => (
  <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
    {visible ? <AiMealEstimatorContent onClose={onClose} {...rest} /> : null}
  </Modal>
);

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: 'rgba(24, 30, 26, 0.46)',
      justifyContent: 'flex-end',
    },
    sheet: {
      backgroundColor: colors.card,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      paddingHorizontal: 20,
      paddingTop: 18,
      paddingBottom: 28,
      maxHeight: '88%',
      borderTopWidth: 1,
      borderColor: colors.cardBorder,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 14,
    },
    titleCluster: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    iconBadge: {
      width: 36,
      height: 36,
      borderRadius: 12,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    title: {
      fontSize: 18,
      fontWeight: '700',
      color: colors.text,
    },
    subtitle: {
      fontSize: 12,
      color: colors.textMuted,
      marginTop: 1,
    },
    closeBtn: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 10,
      backgroundColor: colors.surface,
    },
    closeBtnText: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.textMuted,
    },
    segmentRow: {
      flexDirection: 'row',
      backgroundColor: colors.surface,
      borderRadius: 14,
      padding: 4,
      gap: 6,
      marginBottom: 16,
    },
    segmentBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 9,
      borderRadius: 11,
    },
    segmentBtnActive: {
      backgroundColor: colors.primary,
    },
    segmentText: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.textMuted,
    },
    segmentTextActive: {
      color: colors.onPrimary,
    },
    scrollContent: {
      paddingBottom: 16,
    },
    section: {
      gap: 10,
    },
    standaloneCard: {
      backgroundColor: colors.surface,
      borderRadius: 16,
      padding: 16,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      gap: 10,
    },
    standaloneTitle: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.text,
    },
    standaloneBody: {
      fontSize: 13,
      lineHeight: 19,
      color: colors.textMuted,
    },
    secondaryActionBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: colors.primarySoft,
      borderRadius: 12,
      paddingVertical: 11,
      marginTop: 4,
    },
    secondaryActionText: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.primary,
    },
    fieldLabel: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.textMuted,
      marginTop: 2,
    },
    textArea: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 14,
      padding: 12,
      minHeight: 96,
      fontSize: 14,
      color: colors.text,
    },
    input: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 14,
      color: colors.text,
    },
    chipsHeading: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.textDim,
      marginTop: 4,
    },
    chipsWrap: {
      gap: 6,
    },
    chipBtn: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 8,
    },
    chipText: {
      fontSize: 12,
      color: colors.textMuted,
    },
    cameraFrame: {
      height: 220,
      borderRadius: 16,
      overflow: 'hidden',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    cameraPreview: {
      flex: 1,
    },
    permissionCard: {
      backgroundColor: colors.surface,
      borderRadius: 16,
      padding: 20,
      alignItems: 'center',
      gap: 10,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    permissionTitle: {
      fontSize: 15,
      fontWeight: '700',
      color: colors.text,
    },
    permissionBody: {
      fontSize: 13,
      color: colors.textMuted,
      textAlign: 'center',
      lineHeight: 18,
    },
    errorText: {
      fontSize: 13,
      color: colors.danger,
      backgroundColor: colors.dangerSoft,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    primaryBtn: {
      backgroundColor: colors.primary,
      borderRadius: 14,
      paddingVertical: 13,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 6,
    },
    disabledBtn: {
      opacity: 0.65,
    },
    primaryBtnText: {
      color: colors.onPrimary,
      fontSize: 14,
      fontWeight: '700',
    },
    estimateHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    estimateBadge: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.primary,
      backgroundColor: colors.primarySoft,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
      overflow: 'hidden',
    },
    retryLink: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.textMuted,
    },
    notesBanner: {
      fontSize: 12,
      lineHeight: 17,
      color: colors.textMuted,
      backgroundColor: colors.surface,
      borderRadius: 10,
      padding: 10,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    mealTypeRow: {
      flexDirection: 'row',
      gap: 6,
    },
    mealChip: {
      flex: 1,
      paddingVertical: 8,
      borderRadius: 10,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
    },
    mealChipActive: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    mealChipText: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.textMuted,
    },
    mealChipTextActive: {
      color: colors.primary,
    },
    gridRow: {
      flexDirection: 'row',
      gap: 10,
    },
    gridCol: {
      flex: 1,
    },
  });
