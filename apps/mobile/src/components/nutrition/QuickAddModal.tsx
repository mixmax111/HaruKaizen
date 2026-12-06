import React, { useState, useRef, useMemo } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useOfflineSyncStore, generateClientSideId } from '../../services/offlineSyncQueue';
import { apiClient } from '../../services/api';
import { isDatabaseInitialized } from '../../db/client';
import {
  createNutritionLog,
  markNutritionLogSynced,
} from '../../db/repositories/nutritionLogRepository';
import { useAuthStore } from '../../stores/authStore';
import { hapticFeedback } from '../../utils/haptics';
import { ThemeColors, useThemeColors } from '../../stores/themeStore';
import { useExperienceModeStore } from '../../stores/experienceModeStore';
import { FlameIcon } from '../ZenIcons';

export interface QuickAddModalProps {
  visible: boolean;
  onClose: () => void;
  onSuccess: (newItem: {
    id: string;
    name: string;
    grams: number;
    calories: number;
    proteins: number;
    carbs: number;
    fats: number;
    mealType: 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK';
  }) => void;
  defaultMealType?: 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK';
  defaultMealSlotId?: string | null;
}

function CloseIcon({ color, size = 16 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M6.5 6.5L17.5 17.5M17.5 6.5L6.5 17.5"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function QuickAddModal({
  visible,
  onClose,
  onSuccess,
  defaultMealType = 'LUNCH',
  defaultMealSlotId = null,
}: QuickAddModalProps) {
  const colors = useThemeColors();
  const isAdvanced = useExperienceModeStore((state) => state.isAdvanced);
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [name, setName] = useState('');
  const [calories, setCalories] = useState('');
  const [proteins, setProteins] = useState('');
  const [carbs, setCarbs] = useState('');
  const [fats, setFats] = useState('');
  const [fiber, setFiber] = useState('');
  const [mealType, setMealType] = useState<'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK'>(defaultMealType);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLockRef = useRef<boolean>(false);

  const handleReset = () => {
    setName('');
    setCalories('');
    setProteins('');
    setCarbs('');
    setFats('');
    setFiber('');
    setMealType(defaultMealType);
    submitLockRef.current = false;
    setIsSubmitting(false);
  };

  const handleClose = () => {
    handleReset();
    onClose();
  };

  const handleSubmit = async () => {
    if (submitLockRef.current) return;

    const calNum = Number(calories.trim().replace(',', '.'));
    if (!Number.isFinite(calNum) || calNum <= 0) {
      Alert.alert('Calorie obbligatorie', 'Inserisci un valore calorico positivo valido per procedere.');
      return;
    }

    const parseNonNegativeMacro = (raw: string, fieldLabel: string): number | undefined => {
      const normalized = raw.trim().replace(',', '.');
      if (!normalized) return 0;
      const parsed = Number(normalized);
      if (!Number.isFinite(parsed) || parsed < 0) {
        Alert.alert('Valore non valido', `${fieldLabel} deve essere un numero maggiore o uguale a 0.`);
        return undefined;
      }
      return parsed;
    };

    const protNum = parseNonNegativeMacro(proteins, 'Proteine');
    if (protNum === undefined) return;
    const carbsNum = parseNonNegativeMacro(carbs, 'Carboidrati');
    if (carbsNum === undefined) return;
    const fatsNum = parseNonNegativeMacro(fats, 'Grassi');
    if (fatsNum === undefined) return;

    let fiberNum: number | null = null;
    const normalizedFiber = isAdvanced ? fiber.trim().replace(',', '.') : '';
    if (normalizedFiber) {
      const parsedFiber = Number(normalizedFiber);
      if (!Number.isFinite(parsedFiber) || parsedFiber < 0) {
        Alert.alert('Valore non valido', 'Le fibre devono essere un numero maggiore o uguale a 0.');
        return;
      }
      fiberNum = parsedFiber;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);
    hapticFeedback.medium();

    const clientSideId = generateClientSideId();
    const nowIso = new Date().toISOString();
    const foodName = name.trim() || 'Aggiunta rapida';
    const isStandalone = useAuthStore.getState().appMode === 'STANDALONE';

    if (isDatabaseInitialized()) {
      try {
        createNutritionLog({
          id: clientSideId,
          clientSideId,
          mealSlotId: defaultMealSlotId ?? null,
          loggedAt: nowIso,
          mealType,
          entryType: 'QUICK_ADD',
          customFoodName: foodName,
          quantityG: 100,
          caloriesConsumed: Math.round(calNum),
          proteinConsumed: protNum,
          carbsConsumed: carbsNum,
          fatConsumed: fatsNum,
          fiberConsumed: fiberNum,
          syncStatus: isStandalone ? 'LOCAL_ONLY' : 'PENDING',
        });
      } catch (dbErr) {
        console.warn('[QuickAddModal] Errore salvataggio SQLite:', dbErr);
      }
    }

    const payload: Record<string, any> = {
      clientSideId,
      clientUpdatedAt: nowIso,
      loggedAt: nowIso,
      mealType,
      entryType: 'QUICK_ADD',
      customFoodName: foodName,
      caloriesConsumed: Math.round(calNum),
      proteinConsumed: protNum,
      carbsConsumed: carbsNum,
      fatConsumed: fatsNum,
      fiberConsumed: fiberNum,
      quantityG: 100,
    };
    if (defaultMealSlotId) {
      payload.mealSlotId = defaultMealSlotId;
    }

    try {
      if (!isStandalone) {
        // 1. Tenta sincronizzazione immediata online
        try {
          const res = await apiClient.post('/nutrition/logs', payload);
          const envelope = res?.data?.data ?? res?.data;
          const serverId = typeof envelope?.id === 'string' ? envelope.id : null;
          if (isDatabaseInitialized() && serverId) {
            markNutritionLogSynced(clientSideId, serverId);
          }
        } catch (postErr: any) {
          const status = postErr?.response?.status;
          if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
            const msg =
              postErr?.response?.data?.message ||
              postErr?.response?.data?.error?.message ||
              `Impossibile salvare il pasto (HTTP ${status}).`;
            Alert.alert('Errore salvataggio', msg);
            return;
          }
          // 2. Fallback offline-first: inserimento sicuro nella outbox queue con stesso clientSideId
          await useOfflineSyncStore
            .getState()
            .enqueueMutation('CREATE_NUTRITION_LOG', payload, clientSideId);
        }
      }

      await hapticFeedback.success();

      onSuccess({
        id: clientSideId,
        name: foodName,
        grams: 100,
        calories: Math.round(calNum),
        proteins: protNum,
        carbs: carbsNum,
        fats: fatsNum,
        mealType,
      });

      handleClose();
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const mealOptions: Array<{ type: 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK'; label: string }> = [
    { type: 'BREAKFAST', label: 'Colazione' },
    { type: 'LUNCH', label: 'Pranzo' },
    { type: 'DINNER', label: 'Cena' },
    { type: 'SNACK', label: 'Spuntino' },
  ];

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={handleClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.sheetContainer}>
          <View style={styles.header}>
            <View style={styles.headerTitleGroup}>
              <View style={styles.titleRow}>
                <FlameIcon size={18} color={colors.secondary} />
                <Text style={styles.title}>Aggiunta rapida</Text>
              </View>
              <Text style={styles.subtitle}>Registra calorie e macro in pochi secondi</Text>
            </View>
            <TouchableOpacity onPress={handleClose} style={styles.btnClose} activeOpacity={0.8}>
              <CloseIcon color={colors.textMuted} size={16} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
            {/* Scelta Slot Pasto */}
            <Text style={styles.fieldLabel}>Momento della giornata</Text>
            <View style={styles.slotsRow}>
              {mealOptions.map((opt) => (
                <TouchableOpacity
                  key={opt.type}
                  style={[styles.slotChip, mealType === opt.type && styles.slotChipActive]}
                  onPress={() => {
                    hapticFeedback.light();
                    setMealType(opt.type);
                  }}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.slotChipText,
                      mealType === opt.type && styles.slotChipTextActive,
                    ]}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Nome Alimento (opzionale) */}
            <Text style={styles.fieldLabel}>Nome o nota (opzionale)</Text>
            <TextInput
              style={styles.input}
              placeholder="Es. Pranzo fuori, barretta, mela..."
              placeholderTextColor={colors.textDim}
              value={name}
              onChangeText={setName}
            />

            {/* Calorie (Obbligatorie) */}
            <Text style={styles.fieldLabel}>
              Calorie totali (kcal) <Text style={styles.requiredStar}>*</Text>
            </Text>
            <TextInput
              style={[styles.input, styles.inputHighlight]}
              placeholder="Es. 450"
              placeholderTextColor={colors.textDim}
              keyboardType="numeric"
              value={calories}
              onChangeText={setCalories}
            />

            {/* Macro Opzionali */}
            <Text style={styles.sectionDivider}>Macronutrienti opzionali (g)</Text>
            <View style={styles.macroRow}>
              <View style={styles.macroCol}>
                <Text style={styles.macroLabel}>Proteine</Text>
                <TextInput
                  style={styles.macroInput}
                  placeholder="0"
                  placeholderTextColor={colors.textDim}
                  keyboardType="numeric"
                  value={proteins}
                  onChangeText={setProteins}
                />
              </View>
              <View style={styles.macroCol}>
                <Text style={styles.macroLabel}>Carboidrati</Text>
                <TextInput
                  style={styles.macroInput}
                  placeholder="0"
                  placeholderTextColor={colors.textDim}
                  keyboardType="numeric"
                  value={carbs}
                  onChangeText={setCarbs}
                />
              </View>
              <View style={styles.macroCol}>
                <Text style={styles.macroLabel}>Grassi</Text>
                <TextInput
                  style={styles.macroInput}
                  placeholder="0"
                  placeholderTextColor={colors.textDim}
                  keyboardType="numeric"
                  value={fats}
                  onChangeText={setFats}
                />
              </View>
            </View>

            {/* Fibre Opzionali */}
            {isAdvanced && (
              <View style={[styles.macroCol, { marginTop: 12 }]}>
                <Text style={styles.macroLabel}>Fibre (opzionale)</Text>
                <TextInput
                  style={styles.macroInput}
                  placeholder="Opzionale"
                  placeholderTextColor={colors.textDim}
                  keyboardType="numeric"
                  value={fiber}
                  onChangeText={setFiber}
                />
              </View>
            )}

            {/* Pulsanti Azione */}
            <View style={styles.actionsRow}>
              <TouchableOpacity
                style={styles.btnCancel}
                onPress={handleClose}
                disabled={isSubmitting}
                activeOpacity={0.8}
              >
                <Text style={styles.btnCancelText}>Annulla</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btnSubmit, isSubmitting && styles.btnDisabled]}
                onPress={handleSubmit}
                disabled={isSubmitting}
                activeOpacity={0.85}
              >
                {isSubmitting ? (
                  <ActivityIndicator color={colors.onPrimary} size="small" />
                ) : (
                  <Text style={styles.btnSubmitText}>Salva nel diario</Text>
                )}
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: 'rgba(15, 20, 18, 0.55)',
      justifyContent: 'flex-end',
    },
    sheetContainer: {
      backgroundColor: colors.card,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      maxHeight: '90%',
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: -4 },
      shadowOpacity: colors.isDark ? 0.4 : 0.9,
      shadowRadius: 16,
      elevation: 16,
    },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: 20,
      paddingTop: 18,
      paddingBottom: 14,
      borderBottomWidth: 1,
      borderBottomColor: colors.cardBorder,
    },
    headerTitleGroup: {
      flex: 1,
      paddingRight: 10,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    title: {
      fontSize: 18,
      fontWeight: '700',
      color: colors.text,
    },
    subtitle: {
      fontSize: 12,
      color: colors.textMuted,
      marginTop: 3,
    },
    btnClose: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    content: {
      padding: 20,
    },
    fieldLabel: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.textMuted,
      marginBottom: 7,
    },
    requiredStar: {
      color: colors.danger,
    },
    input: {
      backgroundColor: colors.surface,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      color: colors.text,
      paddingHorizontal: 14,
      paddingVertical: 12,
      fontSize: 15,
      marginBottom: 16,
    },
    inputHighlight: {
      borderColor: colors.primary,
      fontWeight: '700',
      fontSize: 17,
      fontVariant: ['tabular-nums'],
    },
    slotsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginBottom: 16,
    },
    slotChip: {
      paddingHorizontal: 14,
      paddingVertical: 9,
      borderRadius: 999,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    slotChipActive: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    slotChipText: {
      fontSize: 13,
      color: colors.textMuted,
      fontWeight: '600',
    },
    slotChipTextActive: {
      color: colors.primary,
      fontWeight: '700',
    },
    sectionDivider: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.textMuted,
      marginBottom: 10,
      marginTop: 4,
    },
    macroRow: {
      flexDirection: 'row',
      gap: 10,
    },
    macroCol: {
      flex: 1,
    },
    macroLabel: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.textDim,
      marginBottom: 5,
    },
    macroInput: {
      backgroundColor: colors.surface,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      color: colors.text,
      paddingHorizontal: 10,
      paddingVertical: 10,
      fontSize: 15,
      fontWeight: '600',
      textAlign: 'center',
      fontVariant: ['tabular-nums'],
    },
    actionsRow: {
      flexDirection: 'row',
      gap: 12,
      marginTop: 24,
      marginBottom: 16,
    },
    btnCancel: {
      flex: 1,
      paddingVertical: 14,
      borderRadius: 16,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    btnCancelText: {
      color: colors.textMuted,
      fontSize: 14,
      fontWeight: '600',
    },
    btnSubmit: {
      flex: 2,
      backgroundColor: colors.primary,
      paddingVertical: 14,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
    },
    btnSubmitText: {
      color: colors.onPrimary,
      fontSize: 14,
      fontWeight: '700',
    },
    btnDisabled: {
      opacity: 0.6,
    },
  });


