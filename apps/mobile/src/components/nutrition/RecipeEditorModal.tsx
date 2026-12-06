import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import Svg, { Circle, Path } from 'react-native-svg';
import { calculateRecipeNutrition, RecipeIngredientInput } from '@harukaizen/shared';
import { apiClient } from '../../services/api';
import { isDatabaseInitialized } from '../../db/client';
import { searchFoods } from '../../db/repositories/foodRepository';
import {
  createRecipe,
  getRecipeById,
  markRecipeSynced,
  updateRecipe,
} from '../../db/repositories/recipeRepository';
import { useAuthStore } from '../../stores/authStore';
import { generateClientSideId, useOfflineSyncStore } from '../../services/offlineSyncQueue';
import { searchFoodsDirect, syncOffFoodDeltaToBackend } from '../../services/openFoodFactsDirect';
import { ThemeColors, useThemeColors } from '../../stores/themeStore';
import { useExperienceModeStore } from '../../stores/experienceModeStore';
import { hapticFeedback } from '../../utils/haptics';

export interface RecipeEditorModalProps {
  visible: boolean;
  editingRecipe?: any | null;
  onClose: () => void;
  onSaved: (savedRecipe?: any, queuedOffline?: boolean) => void;
}

type IngredientUnit = 'g' | 'ml' | 'serving' | 'piece';

interface IngredientRow {
  localKey: string;
  foodItemId?: string;
  foodItemClientSideId?: string;
  name: string;
  brand?: string;
  quantity: string;
  unit: IngredientUnit;
  calories100g: number;
  protein100g: number;
  carbs100g: number;
  fat100g: number;
  fiber100g?: number | null;
  servingSizeG?: number | null;
}

const UNIT_OPTIONS: { value: IngredientUnit; label: string }[] = [
  { value: 'g', label: 'g' },
  { value: 'ml', label: 'ml' },
  { value: 'serving', label: 'porz.' },
  { value: 'piece', label: 'pz' },
];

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

function SearchIcon({ color, size = 16 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="11" cy="11" r="6.8" stroke={color} strokeWidth={1.85} />
      <Path
        d="M16.2 16.2L20.5 20.5"
        stroke={color}
        strokeWidth={1.85}
        strokeLinecap="round"
      />
    </Svg>
  );
}

function TrashIcon({ color, size = 15 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4.5 7H19.5M9.5 7V4.8C9.5 4.35817 9.85817 4 10.3 4H13.7C14.1418 4 14.5 4.35817 14.5 4.8V7M7.5 7L8.2 19.1C8.24 19.6 8.66 20 9.16 20H14.84C15.34 20 15.76 19.6 15.8 19.1L16.5 7"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function parsePositiveFloat(raw: string): number | null {
  const normalized = raw.trim().replace(',', '.');
  if (!normalized) return null;
  const num = Number(normalized);
  if (!Number.isFinite(num) || num <= 0) return null;
  return num;
}

function mapRecipeIngredientsToRows(recipe: any): IngredientRow[] {
  if (Array.isArray(recipe?.ingredients) && recipe.ingredients.length > 0) {
    return recipe.ingredients.map((ing: any, idx: number) => {
      const food = ing.foodItem || {};
      return {
        localKey: `${ing.foodItemId || ing.foodItemClientSideId || idx}_${idx}`,
        foodItemId: ing.foodItemId || food.id,
        foodItemClientSideId: ing.foodItemClientSideId || undefined,
        name: ing.foodName || food.name || ing.foodItemName || 'Ingrediente',
        brand: ing.brand ?? food.brand,
        quantity: String(ing.quantity ?? ing.rawQuantity ?? 100),
        unit: (['g', 'ml', 'serving', 'piece'].includes(ing.unit) ? ing.unit : 'g') as IngredientUnit,
        calories100g: Number(ing.calories100g ?? food.calories100g ?? food.kcalPer100g ?? 0),
        protein100g: Number(ing.protein100g ?? food.protein100g ?? food.proteinPer100g ?? 0),
        carbs100g: Number(ing.carbs100g ?? food.carbs100g ?? food.carbsPer100g ?? 0),
        fat100g: Number(ing.fat100g ?? food.fat100g ?? food.fatPer100g ?? 0),
        fiber100g: ing.fiber100g ?? food.fiber100g ?? food.fiberPer100g ?? null,
        servingSizeG: ing.servingSizeG ?? food.servingSizeG ?? null,
      };
    });
  }

  const calcIngs = recipe?.calculation?.ingredients;
  if (Array.isArray(calcIngs) && calcIngs.length > 0) {
    return calcIngs.map((ing: any, idx: number) => {
      const weightG = Number(ing.computedWeightG || ing.rawQuantity || 100);
      const factor = weightG > 0 ? 100 / weightG : 1;
      return {
        localKey: `${ing.foodItemId || idx}_${idx}`,
        foodItemId: ing.foodItemId,
        name: ing.foodItemName || 'Ingrediente',
        quantity: String(ing.rawQuantity ?? 100),
        unit: (['g', 'ml', 'serving', 'piece'].includes(ing.unit) ? ing.unit : 'g') as IngredientUnit,
        calories100g: Math.round(Number(ing.calories || 0) * factor),
        protein100g: +(Number(ing.protein || 0) * factor).toFixed(1),
        carbs100g: +(Number(ing.carbs || 0) * factor).toFixed(1),
        fat100g: +(Number(ing.fat || 0) * factor).toFixed(1),
        fiber100g:
          ing.fiber !== null && ing.fiber !== undefined
            ? +(Number(ing.fiber) * factor).toFixed(1)
            : null,
      };
    });
  }

  return [];
}

export function RecipeEditorModal({
  visible,
  editingRecipe,
  onClose,
  onSaved,
}: RecipeEditorModalProps) {
  const colors = useThemeColors();
  const isAdvanced = useExperienceModeStore((state) => state.isAdvanced);
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [name, setName] = useState('');
  const [servings, setServings] = useState('1');
  const [cookedWeightG, setCookedWeightG] = useState('');
  const [notes, setNotes] = useState('');
  const [ingredients, setIngredients] = useState<IngredientRow[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isResolvingIngredient, setIsResolvingIngredient] = useState(false);
  const [isLoadingRecipeDetail, setIsLoadingRecipeDetail] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const searchSeqRef = useRef(0);
  const nextLocalKeyRef = useRef(0);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!visible) {
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
      return;
    }

    let active = true;

    queueMicrotask(() => {
      if (!active) return;
      setErrorMsg(null);
      setSearchQuery('');
      setSearchResults([]);
      setIsSearching(false);
      setIsSaving(false);

      if (editingRecipe) {
        setName(editingRecipe.name || '');
        setServings(String(editingRecipe.defaultServings ?? editingRecipe.servings ?? 1));
        setCookedWeightG(
          editingRecipe.finishedWeightG !== null && editingRecipe.finishedWeightG !== undefined
            ? String(editingRecipe.finishedWeightG)
            : editingRecipe.cookedWeightG !== null && editingRecipe.cookedWeightG !== undefined
            ? String(editingRecipe.cookedWeightG)
            : ''
        );
        setNotes(editingRecipe.notes || '');
        setIngredients(mapRecipeIngredientsToRows(editingRecipe));

        if (editingRecipe.id) {
          if (isDatabaseInitialized()) {
            const localRec = getRecipeById(String(editingRecipe.id));
            if (localRec) {
              const rows = mapRecipeIngredientsToRows(localRec);
              if (rows.length > 0) {
                setIngredients(rows);
              }
            }
          }
          if (useAuthStore.getState().appMode === 'CLOUD_PAIRED') {
            setIsLoadingRecipeDetail(true);
            apiClient
              .get(`/nutrition/recipes/${editingRecipe.id}`)
              .then((res) => {
                if (!active) return;
                const detail = res.data?.data ?? res.data;
                if (detail) {
                  const rows = mapRecipeIngredientsToRows(detail);
                  if (rows.length > 0) {
                    setIngredients(rows);
                  }
                }
              })
              .catch(() => {
                // Mantiene i dati calcolati già disponibili se offline
              })
              .finally(() => {
                if (active) setIsLoadingRecipeDetail(false);
              });
          } else {
            setIsLoadingRecipeDetail(false);
          }
        }
      } else {
        setName('');
        setServings('1');
        setCookedWeightG('');
        setNotes('');
        setIngredients([]);
        setIsLoadingRecipeDetail(false);
      }
    });

    return () => {
      active = false;
    };
  }, [visible, editingRecipe]);

  const runIngredientSearch = async (rawQuery: string) => {
    const trimmed = rawQuery.trim();
    const seq = ++searchSeqRef.current;

    if (trimmed.length < 2) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    try {
      const localItems = isDatabaseInitialized() ? searchFoods(trimmed, 15) : [];
      // 1. Query diretta su Open Food Facts dal dispositivo
      const directItems = await searchFoodsDirect(trimmed).catch(() => []);
      if (seq !== searchSeqRef.current) return;

      const combined = [...localItems, ...directItems];
      if (combined.length > 0) {
        setSearchResults(combined);
        setIsSearching(false);
        return;
      }

      // 2. Fallback al backend solo se collegati al server Docker
      if (useAuthStore.getState().appMode === 'CLOUD_PAIRED') {
        const res = await apiClient.get('/nutrition/food/search', { params: { q: trimmed } });
        if (seq !== searchSeqRef.current) return;
        const items = res.data?.data ?? res.data;
        setSearchResults(Array.isArray(items) ? items : []);
      } else {
        setSearchResults([]);
      }
    } catch {
      if (seq !== searchSeqRef.current) return;
      setSearchResults([]);
    } finally {
      if (seq === searchSeqRef.current) {
        setIsSearching(false);
      }
    }
  };

  const handleSearchInputChange = (val: string) => {
    setSearchQuery(val);
    if (searchDebounceRef.current) {
      clearTimeout(searchDebounceRef.current);
    }
    if (val.trim().length < 2) {
      searchSeqRef.current++;
      setSearchResults([]);
      setIsSearching(false);
      return;
    }
    searchDebounceRef.current = setTimeout(() => {
      void runIngredientSearch(val);
    }, 350);
  };

  const handleSelectIngredient = async (item: any) => {
    if (isResolvingIngredient) return;
    await hapticFeedback.light();
    setErrorMsg(null);

    let foodItemId: string | undefined = typeof item.id === 'string' ? item.id : undefined;
    let foodItemClientSideId: string | undefined;

    const kcal = Number(item.kcalPer100g ?? item.calories100g ?? item.calories ?? 0);
    const protein = Number(item.proteinPer100g ?? item.protein100g ?? item.proteins ?? 0);
    const carbs = Number(item.carbsPer100g ?? item.carbs100g ?? item.carbs ?? 0);
    const fat = Number(item.fatPer100g ?? item.fat100g ?? item.fats ?? 0);
    const fiber =
      item.fiberPer100g !== undefined || item.fiber100g !== undefined
        ? Number(item.fiberPer100g ?? item.fiber100g)
        : null;

    if (!foodItemId && item.source === 'OPEN_FOOD_FACTS') {
      setIsResolvingIngredient(true);
      try {
        const deltaResult = await syncOffFoodDeltaToBackend({
          source: item.source,
          externalId: item.externalId || item.barcode,
          barcode: item.barcode,
          name: item.name,
          brand: item.brand,
          kcalPer100g: kcal,
          proteinPer100g: protein,
          carbsPer100g: carbs,
          fatPer100g: fat,
          fiberPer100g: fiber ?? undefined,
        });
        foodItemId = deltaResult.foodItemId;
        if (deltaResult.queuedOffline) {
          foodItemClientSideId = deltaResult.clientSideId;
        }
      } catch (err: any) {
        const msg =
          err?.response?.data?.error?.message ||
          err?.response?.data?.message ||
          err?.message ||
          'Impossibile associare questo alimento.';
        setErrorMsg(Array.isArray(msg) ? msg.join(', ') : msg);
        setIsResolvingIngredient(false);
        return;
      } finally {
        setIsResolvingIngredient(false);
      }
    }

    const row: IngredientRow = {
      localKey: `ing_${++nextLocalKeyRef.current}`,
      foodItemId,
      foodItemClientSideId,
      name: item.name || 'Alimento',
      brand: item.brand,
      quantity: '100',
      unit: 'g',
      calories100g: kcal,
      protein100g: protein,
      carbs100g: carbs,
      fat100g: fat,
      fiber100g: fiber,
      servingSizeG: item.servingSizeG ?? null,
    };

    setIngredients((prev) => [...prev, row]);
    setSearchQuery('');
    setSearchResults([]);
  };

  const handleUpdateIngredientQty = (localKey: string, quantity: string) => {
    setIngredients((prev) =>
      prev.map((row) => (row.localKey === localKey ? { ...row, quantity } : row))
    );
  };

  const handleUpdateIngredientUnit = (localKey: string, unit: IngredientUnit) => {
    hapticFeedback.light();
    setIngredients((prev) =>
      prev.map((row) => (row.localKey === localKey ? { ...row, unit } : row))
    );
  };

  const handleRemoveIngredient = (localKey: string) => {
    hapticFeedback.light();
    setIngredients((prev) => prev.filter((row) => row.localKey !== localKey));
  };

  // Anteprima live macro per porzione e per 100g con motore condiviso
  const liveCalculation = useMemo(() => {
    const parsedServings = parsePositiveFloat(servings) ?? 1;
    const parsedCooked = parsePositiveFloat(cookedWeightG);

    const calcInputs: RecipeIngredientInput[] = ingredients.map((ing) => ({
      foodItemId: ing.foodItemId || ing.foodItemClientSideId || ing.localKey,
      foodItemName: ing.name,
      quantity: parsePositiveFloat(ing.quantity) ?? 0,
      unit: ing.unit,
      servingSizeG: ing.servingSizeG,
      calories100g: ing.calories100g,
      protein100g: ing.protein100g,
      carbs100g: ing.carbs100g,
      fat100g: ing.fat100g,
      fiber100g: ing.fiber100g,
    }));

    return calculateRecipeNutrition({
      ingredients: calcInputs,
      defaultServings: parsedServings,
      finishedWeightG: parsedCooked,
    });
  }, [ingredients, servings, cookedWeightG]);

  const handleSave = async () => {
    if (isSaving) return;
    setErrorMsg(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMsg('Inserisci il nome della ricetta.');
      return;
    }

    const parsedServings = parsePositiveFloat(servings);
    if (!parsedServings) {
      setErrorMsg('Specifica un numero di porzioni maggiore di 0.');
      return;
    }

    let parsedCookedWeight: number | null = null;
    if (cookedWeightG.trim() !== '') {
      const w = parsePositiveFloat(cookedWeightG);
      if (!w) {
        setErrorMsg('Il peso finale cotto deve essere un numero positivo in grammi.');
        return;
      }
      parsedCookedWeight = w;
    }

    if (ingredients.length === 0) {
      setErrorMsg('Aggiungi almeno un ingrediente alla ricetta.');
      return;
    }

    const normalizedIngredients: {
      foodItemId?: string;
      foodItemClientSideId?: string;
      foodNameSnapshot?: string;
      quantity: number;
      unit: IngredientUnit;
    }[] = [];

    for (const ing of ingredients) {
      const qty = parsePositiveFloat(ing.quantity);
      if (!qty) {
        setErrorMsg(`Inserisci una quantità valida (> 0) per "${ing.name}".`);
        return;
      }
      normalizedIngredients.push({
        ...(ing.foodItemId
          ? { foodItemId: ing.foodItemId }
          : { foodItemClientSideId: ing.foodItemClientSideId }),
        foodNameSnapshot: ing.name,
        quantity: qty,
        unit: ing.unit,
      });
    }

    setIsSaving(true);
    await hapticFeedback.medium();

    const nowIso = new Date().toISOString();
    const isEditMode = Boolean(editingRecipe?.id);
    const isStandalone = useAuthStore.getState().appMode === 'STANDALONE';
    const hasPendingOfflineIngredients = normalizedIngredients.some((ing) => !ing.foodItemId);

    try {
      if (isEditMode) {
        let localUpdated: any = null;
        if (isDatabaseInitialized()) {
          localUpdated = updateRecipe(String(editingRecipe.id), {
            name: trimmedName,
            defaultServings: parsedServings,
            finishedWeightG: parsedCookedWeight,
            notes: notes.trim() || null,
            ingredients: normalizedIngredients,
            syncStatus: isStandalone ? 'LOCAL_ONLY' : 'PENDING',
          });
        }

        if (isStandalone) {
          await hapticFeedback.success();
          onSaved(localUpdated, false);
          onClose();
          return;
        }

        if (hasPendingOfflineIngredients) {
          setErrorMsg(
            'Alcuni ingredienti sono stati aggiunti offline. Sincronizza prima di modificare sul server.'
          );
          return;
        }

        const updatePayload = {
          name: trimmedName,
          defaultServings: parsedServings,
          finishedWeightG: parsedCookedWeight,
          notes: notes.trim() || undefined,
          clientUpdatedAt: nowIso,
          ingredients: normalizedIngredients.map((ing) => ({
            foodItemId: ing.foodItemId!,
            quantity: ing.quantity,
            unit: ing.unit,
          })),
        };

        try {
          const targetServerId = localUpdated?.serverId || editingRecipe.serverId || editingRecipe.id;
          const res = await apiClient.put(`/nutrition/recipes/${targetServerId}`, updatePayload);
          const envelope = res.data?.data ?? res.data;
          const saved = envelope?.data ?? envelope;
          if (isDatabaseInitialized() && localUpdated) {
            markRecipeSynced(localUpdated.id, saved?.id ?? targetServerId);
          }
          await hapticFeedback.success();
          onSaved(saved ?? localUpdated, false);
          onClose();
          return;
        } catch (putErr: any) {
          const status = putErr?.response?.status;
          if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
            throw putErr;
          }
          await hapticFeedback.success();
          onSaved(localUpdated, true);
          onClose();
          return;
        }
      }

      // Creazione nuova ricetta (SQLite-first, poi server se CLOUD_PAIRED)
      const clientSideId = generateClientSideId();
      let localCreated: any = null;
      if (isDatabaseInitialized()) {
        localCreated = createRecipe({
          id: clientSideId,
          clientSideId,
          name: trimmedName,
          defaultServings: parsedServings,
          finishedWeightG: parsedCookedWeight,
          notes: notes.trim() || null,
          ingredients: normalizedIngredients,
          syncStatus: isStandalone ? 'LOCAL_ONLY' : 'PENDING',
        });
      }

      if (isStandalone) {
        await hapticFeedback.success();
        onSaved(localCreated, false);
        onClose();
        return;
      }

      const apiIngredients = normalizedIngredients.map(({ foodNameSnapshot: _drop, ...rest }) => rest);
      const createPayload = {
        name: trimmedName,
        defaultServings: parsedServings,
        finishedWeightG: parsedCookedWeight,
        notes: notes.trim() || undefined,
        clientSideId,
        clientUpdatedAt: nowIso,
        ingredients: apiIngredients,
      };

      if (!hasPendingOfflineIngredients) {
        try {
          const res = await apiClient.post('/nutrition/recipes', {
            ...createPayload,
            ingredients: normalizedIngredients.map((ing) => ({
              foodItemId: ing.foodItemId!,
              quantity: ing.quantity,
              unit: ing.unit,
            })),
          });
          const envelope = res.data?.data ?? res.data;
          const saved = envelope?.data ?? envelope;
          if (isDatabaseInitialized() && saved?.id) {
            markRecipeSynced(clientSideId, saved.id);
          }
          await hapticFeedback.success();
          onSaved(saved ?? localCreated, false);
          onClose();
          return;
        } catch (postErr: any) {
          const status = postErr?.response?.status;
          if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
            throw postErr;
          }
          // Rete assente o errore transitorio -> fallback coda offline
        }
      }

      await useOfflineSyncStore
        .getState()
        .enqueueMutation('CREATE_RECIPE', createPayload, clientSideId);

      await hapticFeedback.success();
      const offlinePreview = localCreated ?? {
        id: clientSideId,
        clientSideId,
        name: trimmedName,
        defaultServings: parsedServings,
        finishedWeightG: parsedCookedWeight,
        notes: notes.trim() || undefined,
        ingredientsCount: normalizedIngredients.length,
        calculation: liveCalculation,
        isOfflinePending: true,
      };
      onSaved(offlinePreview, true);
      onClose();
    } catch (err: any) {
      const rawMsg =
        err?.response?.data?.error?.message ||
        err?.response?.data?.message ||
        err?.message ||
        'Errore durante il salvataggio della ricetta.';
      const formattedMsg = Array.isArray(rawMsg) ? rawMsg.join(', ') : String(rawMsg);
      setErrorMsg(formattedMsg);
      Alert.alert('Salvataggio non riuscito', formattedMsg);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.sheetContainer}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerTextWrap}>
              <Text style={styles.title}>
                {editingRecipe ? 'Modifica ricetta' : 'Nuova ricetta'}
              </Text>
              <Text style={styles.subtitle}>
                Componi gli ingredienti e calcola i macro per porzione
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={styles.btnClose}
              activeOpacity={0.8}
              accessibilityLabel="Chiudi editor ricetta"
            >
              <CloseIcon color={colors.textMuted} size={16} />
            </TouchableOpacity>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
          >
            {errorMsg ? (
              <View style={styles.errorBanner}>
                <Text style={styles.errorBannerText}>{errorMsg}</Text>
              </View>
            ) : null}

            {/* Nome ricetta */}
            <Text style={styles.fieldLabel}>
              Nome della ricetta <Text style={styles.requiredStar}>*</Text>
            </Text>
            <TextInput
              style={styles.input}
              placeholder="Es. Porridge proteico con avena e mirtilli"
              placeholderTextColor={colors.textDim}
              value={name}
              onChangeText={setName}
            />

            {/* Porzioni e Peso Cotto */}
            <View style={styles.rowFields}>
              <View style={styles.colField}>
                <Text style={styles.fieldLabel}>Porzioni totali</Text>
                <TextInput
                  style={[styles.input, styles.numInput]}
                  keyboardType="decimal-pad"
                  value={servings}
                  onChangeText={setServings}
                  placeholder="1"
                  placeholderTextColor={colors.textDim}
                />
              </View>

              {isAdvanced && (
                <View style={styles.colField}>
                  <Text style={styles.fieldLabel}>Peso cotto (g, opz.)</Text>
                  <TextInput
                    style={[styles.input, styles.numInput]}
                    keyboardType="decimal-pad"
                    value={cookedWeightG}
                    onChangeText={setCookedWeightG}
                    placeholder="Es. 450"
                    placeholderTextColor={colors.textDim}
                  />
                </View>
              )}
            </View>

            {/* Anteprima Macro Live per Porzione */}
            <View style={styles.previewCard}>
              <View style={styles.previewHeaderRow}>
                <Text style={styles.previewTitle}>Anteprima per porzione</Text>
                <Text style={styles.previewWeightHint}>
                  {cookedWeightG.trim()
                    ? `Peso cotto: ${cookedWeightG.trim()}g`
                    : `Peso crudo: ${liveCalculation.totalWeightG}g`}
                </Text>
              </View>

              <View style={styles.previewMacroRow}>
                <View style={styles.previewMacroItem}>
                  <Text style={styles.previewMacroLabel}>Calorie</Text>
                  <Text style={[styles.previewMacroValue, { color: colors.text }]}>
                    {liveCalculation.perServing.calories} kcal
                  </Text>
                </View>
                <View style={styles.previewMacroItem}>
                  <Text style={styles.previewMacroLabel}>Proteine</Text>
                  <Text style={[styles.previewMacroValue, { color: colors.primary }]}>
                    {liveCalculation.perServing.protein} g
                  </Text>
                </View>
                <View style={styles.previewMacroItem}>
                  <Text style={styles.previewMacroLabel}>Carbo</Text>
                  <Text style={[styles.previewMacroValue, { color: colors.secondary }]}>
                    {liveCalculation.perServing.carbs} g
                  </Text>
                </View>
                <View style={styles.previewMacroItem}>
                  <Text style={styles.previewMacroLabel}>Grassi</Text>
                  <Text style={[styles.previewMacroValue, { color: colors.tertiary }]}>
                    {liveCalculation.perServing.fat} g
                  </Text>
                </View>
              </View>

              {isAdvanced && (
                <Text style={styles.previewPer100Text}>
                  Per 100g: {liveCalculation.per100g.calories} kcal · P {liveCalculation.per100g.protein}g · C{' '}
                  {liveCalculation.per100g.carbs}g · G {liveCalculation.per100g.fat}g
                </Text>
              )}
            </View>

            {/* Sezione Ricerca Ingredienti */}
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>Ingredienti ({ingredients.length})</Text>
              {isLoadingRecipeDetail ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : null}
            </View>

            <View style={styles.searchBar}>
              <SearchIcon color={colors.textDim} size={16} />
              <TextInput
                style={styles.searchInput}
                placeholder="Cerca alimento da aggiungere..."
                placeholderTextColor={colors.textDim}
                value={searchQuery}
                onChangeText={handleSearchInputChange}
                autoCapitalize="none"
              />
              {isSearching || isResolvingIngredient ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : null}
            </View>

            {/* Risultati Ricerca Ingredienti */}
            {searchResults.length > 0 && (
              <View style={styles.searchResultsBox}>
                {searchResults.slice(0, 8).map((item, idx) => (
                  <TouchableOpacity
                    key={`${item.id || item.barcode || item.name}-${idx}`}
                    style={[
                      styles.searchResultRow,
                      idx === Math.min(searchResults.length, 8) - 1 && { borderBottomWidth: 0 },
                    ]}
                    onPress={() => handleSelectIngredient(item)}
                    activeOpacity={0.8}
                  >
                    <View style={styles.searchResultLeft}>
                      <Text style={styles.searchResultName} numberOfLines={1}>
                        {item.name}
                      </Text>
                      <Text style={styles.searchResultSub} numberOfLines={1}>
                        {item.brand ? `${item.brand} · ` : ''}
                        {item.source === 'OPEN_FOOD_FACTS' ? 'Open Food Facts' : 'Catalogo'}
                      </Text>
                    </View>
                    <View style={styles.searchResultRight}>
                      <Text style={styles.searchResultKcal}>
                        {Math.round(item.kcalPer100g ?? item.calories100g ?? item.calories ?? 0)} kcal
                      </Text>
                      <Text style={styles.searchResultAdd}>+ Aggiungi</Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {/* Lista Ingredienti Selezionati */}
            {ingredients.length === 0 ? (
              <View style={styles.emptyIngredientsBox}>
                <Text style={styles.emptyIngredientsText}>
                  Cerca e tocca un alimento qui sopra per aggiungerlo alla ricetta.
                </Text>
              </View>
            ) : (
              <View style={styles.ingredientsList}>
                {ingredients.map((ing) => (
                  <View key={ing.localKey} style={styles.ingredientCard}>
                    <View style={styles.ingredientTopRow}>
                      <View style={{ flex: 1, paddingRight: 8 }}>
                        <Text style={styles.ingredientName} numberOfLines={1}>
                          {ing.name}
                        </Text>
                        <Text style={styles.ingredientMeta}>
                          {Math.round(ing.calories100g)} kcal / 100g · P {ing.protein100g}g
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={styles.btnRemoveIng}
                        onPress={() => handleRemoveIngredient(ing.localKey)}
                        activeOpacity={0.8}
                        accessibilityLabel={`Rimuovi ${ing.name}`}
                      >
                        <TrashIcon color={colors.danger} size={15} />
                      </TouchableOpacity>
                    </View>

                    <View style={styles.ingredientControlsRow}>
                      <TextInput
                        style={styles.qtyInput}
                        keyboardType="decimal-pad"
                        value={ing.quantity}
                        onChangeText={(val) => handleUpdateIngredientQty(ing.localKey, val)}
                        placeholder="100"
                        placeholderTextColor={colors.textDim}
                      />

                      <View style={styles.unitPillsRow}>
                        {UNIT_OPTIONS.map((u) => {
                          const active = ing.unit === u.value;
                          return (
                            <TouchableOpacity
                              key={u.value}
                              style={[styles.unitPill, active && styles.unitPillActive]}
                              onPress={() => handleUpdateIngredientUnit(ing.localKey, u.value)}
                              activeOpacity={0.8}
                            >
                              <Text style={[styles.unitPillText, active && styles.unitPillTextActive]}>
                                {u.label}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  </View>
                ))}
              </View>
            )}

            {/* Note / Procedimento */}
            <Text style={[styles.fieldLabel, { marginTop: 14 }]}>Note o preparazione (opzionale)</Text>
            <TextInput
              style={[styles.input, styles.notesInput]}
              placeholder="Es. Mescolare a freddo e lasciare riposare 10 minuti..."
              placeholderTextColor={colors.textDim}
              value={notes}
              onChangeText={setNotes}
              multiline
            />

            {/* Azioni Footer */}
            <View style={styles.actionsRow}>
              <TouchableOpacity
                style={styles.btnCancel}
                onPress={onClose}
                disabled={isSaving}
                activeOpacity={0.8}
              >
                <Text style={styles.btnCancelText}>Annulla</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btnSubmit, isSaving && styles.btnDisabled]}
                onPress={handleSave}
                disabled={isSaving}
                activeOpacity={0.85}
              >
                {isSaving ? (
                  <ActivityIndicator color={colors.onPrimary} size="small" />
                ) : (
                  <Text style={styles.btnSubmitText}>
                    {editingRecipe ? 'Aggiorna ricetta' : 'Salva ricetta'}
                  </Text>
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
      maxHeight: '92%',
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: -4 },
      shadowOpacity: colors.isDark ? 0.45 : 0.9,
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
    headerTextWrap: {
      flex: 1,
      paddingRight: 10,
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
      paddingBottom: 32,
    },
    errorBanner: {
      backgroundColor: colors.dangerSoft,
      borderWidth: 1,
      borderColor: colors.danger,
      borderRadius: 14,
      padding: 12,
      marginBottom: 14,
    },
    errorBannerText: {
      color: colors.danger,
      fontSize: 12,
      fontWeight: '600',
      lineHeight: 17,
    },
    fieldLabel: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.textMuted,
      marginBottom: 6,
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
      paddingHorizontal: 13,
      paddingVertical: 11,
      fontSize: 14,
      marginBottom: 12,
    },
    numInput: {
      fontVariant: ['tabular-nums'],
      fontWeight: '600',
    },
    notesInput: {
      minHeight: 64,
      textAlignVertical: 'top',
    },
    rowFields: {
      flexDirection: 'row',
      gap: 10,
    },
    colField: {
      flex: 1,
    },
    previewCard: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorderGlow,
      borderRadius: 18,
      padding: 14,
      marginTop: 4,
      marginBottom: 16,
    },
    previewHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 10,
    },
    previewTitle: {
      color: colors.primary,
      fontSize: 12,
      fontWeight: '700',
    },
    previewWeightHint: {
      color: colors.textDim,
      fontSize: 11,
      fontVariant: ['tabular-nums'],
    },
    previewMacroRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: 8,
    },
    previewMacroItem: {
      flex: 1,
      backgroundColor: colors.card,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingVertical: 8,
      paddingHorizontal: 6,
      alignItems: 'center',
    },
    previewMacroLabel: {
      color: colors.textDim,
      fontSize: 10,
      fontWeight: '600',
      marginBottom: 2,
    },
    previewMacroValue: {
      fontSize: 13,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    previewPer100Text: {
      color: colors.textMuted,
      fontSize: 11,
      marginTop: 10,
      textAlign: 'center',
      fontVariant: ['tabular-nums'],
    },
    sectionHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 8,
    },
    sectionTitle: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '700',
    },
    searchBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 14,
      paddingHorizontal: 12,
      paddingVertical: 10,
      marginBottom: 10,
    },
    searchInput: {
      flex: 1,
      color: colors.text,
      fontSize: 14,
      padding: 0,
    },
    searchResultsBox: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 16,
      marginBottom: 12,
      overflow: 'hidden',
    },
    searchResultRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 13,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: colors.cardBorder,
    },
    searchResultLeft: {
      flex: 1,
      paddingRight: 10,
    },
    searchResultName: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '600',
    },
    searchResultSub: {
      color: colors.textDim,
      fontSize: 11,
      marginTop: 2,
    },
    searchResultRight: {
      alignItems: 'flex-end',
    },
    searchResultKcal: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    searchResultAdd: {
      color: colors.primary,
      fontSize: 11,
      fontWeight: '700',
      marginTop: 2,
    },
    emptyIngredientsBox: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 14,
      padding: 14,
      alignItems: 'center',
    },
    emptyIngredientsText: {
      color: colors.textDim,
      fontSize: 12,
      textAlign: 'center',
    },
    ingredientsList: {
      gap: 10,
    },
    ingredientCard: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 16,
      padding: 12,
      gap: 10,
    },
    ingredientTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    ingredientName: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '700',
    },
    ingredientMeta: {
      color: colors.textDim,
      fontSize: 11,
      marginTop: 2,
      fontVariant: ['tabular-nums'],
    },
    btnRemoveIng: {
      width: 30,
      height: 30,
      borderRadius: 10,
      backgroundColor: colors.dangerSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    ingredientControlsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    qtyInput: {
      width: 78,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 12,
      paddingHorizontal: 10,
      paddingVertical: 8,
      color: colors.text,
      fontSize: 14,
      fontWeight: '700',
      textAlign: 'center',
      fontVariant: ['tabular-nums'],
    },
    unitPillsRow: {
      flex: 1,
      flexDirection: 'row',
      gap: 5,
    },
    unitPill: {
      flex: 1,
      paddingVertical: 8,
      borderRadius: 10,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
    },
    unitPillActive: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    unitPillText: {
      color: colors.textMuted,
      fontSize: 11,
      fontWeight: '600',
    },
    unitPillTextActive: {
      color: colors.primary,
      fontWeight: '700',
    },
    actionsRow: {
      flexDirection: 'row',
      gap: 10,
      marginTop: 12,
    },
    btnCancel: {
      flex: 1,
      paddingVertical: 14,
      borderRadius: 16,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
    },
    btnCancelText: {
      color: colors.textMuted,
      fontSize: 14,
      fontWeight: '600',
    },
    btnSubmit: {
      flex: 2,
      paddingVertical: 14,
      borderRadius: 16,
      backgroundColor: colors.primary,
      alignItems: 'center',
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
