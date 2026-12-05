import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Modal,
  TextInput,
  Alert,
  ActivityIndicator,
  Platform,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Svg, { Circle, Path } from 'react-native-svg';
import { BarcodeScannerModal, ScannedFoodResult } from '../../src/components/BarcodeScannerModal';
import { QuickAddModal } from '../../src/components/nutrition/QuickAddModal';
import { useOfflineSyncStore } from '../../src/services/offlineSyncQueue';
import { apiClient } from '../../src/services/api';
import { hapticFeedback } from '../../src/utils/haptics';
import { scheduleMealReminder } from '../../src/services/notificationService';
import { ThemeColors, useThemeColors } from '../../src/stores/themeStore';
import { CameraIcon, FlameIcon } from '../../src/components/ZenIcons';

const RECENT_FOODS_KEY = '@harukaizen:recent_scanned_foods';
const MAX_RECENT_FOODS = 15;

// Target Nutrizionali di default (derivabili da TDEE)
const NUTRITION_TARGETS = {
  calories: 2250,
  proteins: 160,
  carbs: 240,
  fats: 65,
};

interface LoggedFoodItem {
  id: string;
  name: string;
  brand?: string;
  grams: number;
  calories: number;
  proteins: number;
  carbs: number;
  fats: number;
  mealType: 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK';
}

const MEAL_TYPE_LABELS: Record<LoggedFoodItem['mealType'], string> = {
  BREAKFAST: 'Colazione',
  LUNCH: 'Pranzo',
  DINNER: 'Cena',
  SNACK: 'Spuntino',
};

function SearchIcon({ color, size = 18 }: { color: string; size?: number }) {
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

function BellIcon({ color, size = 18 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M18 15.5V10.2C18 6.9 15.3 4.2 12 4.2C8.7 4.2 6 6.9 6 10.2V15.5L4.3 17.5H19.7L18 15.5Z"
        stroke={color}
        strokeWidth={1.85}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M9.8 19.5C10.3 20.4 11.1 21 12 21C12.9 21 13.7 20.4 14.2 19.5"
        stroke={color}
        strokeWidth={1.85}
        strokeLinecap="round"
      />
    </Svg>
  );
}

export default function NutritionScreen() {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const [isServingModalOpen, setIsServingModalOpen] = useState(false);
  const [isReminderModalOpen, setIsReminderModalOpen] = useState(false);
  const [isSearchModalOpen, setIsSearchModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [pendingFood, setPendingFood] = useState<ScannedFoodResult | null>(null);
  const [servingGrams, setServingGrams] = useState<string>('100');
  const [selectedMealType, setSelectedMealType] = useState<'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK'>('LUNCH');

  const [recentFoods, setRecentFoods] = useState<ScannedFoodResult[]>([]);
  const [loggedItems, setLoggedItems] = useState<LoggedFoodItem[]>([]);

  // Carica i log reali di oggi da backend
  useEffect(() => {
    async function loadTodayLogs() {
      try {
        const today = new Date().toISOString().split('T')[0];
        const res = await apiClient.get(`/nutrition/logs?date=${today}`);
        const logs = res.data?.data || res.data;
        if (Array.isArray(logs) && logs.length > 0) {
          const mapped: LoggedFoodItem[] = logs.map((log: any) => ({
            id: log.id,
            name: log.customFoodName || log.foodItem?.name || 'Alimento',
            brand: log.foodItem?.brand || '',
            grams: Number(log.quantityG || 100),
            calories: Number(log.caloriesConsumed || 0),
            proteins: Number(log.proteinConsumed || 0),
            carbs: Number(log.carbsConsumed || 0),
            fats: Number(log.fatConsumed || 0),
            mealType: log.mealType || 'LUNCH',
          }));
          setLoggedItems(mapped);
        }
      } catch {
        // Fallback silenzioso se offline
      }
    }
    loadTodayLogs();
  }, []);

  // Carica la cronologia degli alimenti recenti all'avvio
  useEffect(() => {
    async function loadRecentFoods() {
      try {
        const raw = await AsyncStorage.getItem(RECENT_FOODS_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            setRecentFoods(parsed);
          }
        }
      } catch (err) {
        console.warn('Errore lettura alimenti recenti:', err);
      }
    }
    loadRecentFoods();
  }, []);

  const saveToRecentFoods = async (food: ScannedFoodResult) => {
    try {
      const filtered = recentFoods.filter(
        (f) => (f.code && f.code === food.code) ? false : f.name.toLowerCase() !== food.name.toLowerCase()
      );
      const updated = [food, ...filtered].slice(0, MAX_RECENT_FOODS);
      setRecentFoods(updated);
      await AsyncStorage.setItem(RECENT_FOODS_KEY, JSON.stringify(updated));
    } catch (err) {
      console.warn('Errore salvataggio alimenti recenti:', err);
    }
  };

  const handleFoodScanned = (food: ScannedFoodResult) => {
    setIsScannerOpen(false);
    setPendingFood(food);
    setServingGrams('100');
    setIsServingModalOpen(true);
  };

  const handleSelectRecentFood = (food: ScannedFoodResult) => {
    hapticFeedback.light();
    setPendingFood(food);
    setServingGrams('100');
    setIsServingModalOpen(true);
  };

  const handleSearchFoods = async (q: string) => {
    setSearchQuery(q);
    const trimmed = q.trim();
    if (!trimmed) {
      setSearchResults([]);
      return;
    }
    setIsSearching(true);
    setSearchError(null);
    try {
      const res = await apiClient.get('/nutrition/food/search', { params: { q: trimmed } });
      const items = res.data?.data || res.data;
      if (Array.isArray(items)) {
        setSearchResults(items);
      } else {
        setSearchResults([]);
      }
    } catch (err: any) {
      setSearchError(err.response?.data?.message || 'Errore durante la ricerca alimenti');
    } finally {
      setIsSearching(false);
    }
  };

  const handleSelectSearchResult = (item: any) => {
    hapticFeedback.light();
    setIsSearchModalOpen(false);
    const food: ScannedFoodResult = {
      code: item.barcode || '',
      name: item.name,
      brand: item.brand || '',
      calories: Number(item.kcalPer100g ?? item.calories ?? 0),
      proteins: Number(item.proteinPer100g ?? item.proteins ?? 0),
      carbs: Number(item.carbsPer100g ?? item.carbs ?? 0),
      fats: Number(item.fatPer100g ?? item.fats ?? 0),
    };
    handleFoodScanned(food);
  };

  const handleConfirmAddFood = async () => {
    if (!pendingFood) return;

    const parsedGrams = parseFloat(servingGrams.replace(',', '.'));
    const grams = Number.isFinite(parsedGrams) && parsedGrams > 0 ? parsedGrams : 100;
    const factor = grams / 100;

    const calculatedCalories = Math.round(pendingFood.calories * factor);
    const calculatedProteins = +(pendingFood.proteins * factor).toFixed(1);
    const calculatedCarbs = +(pendingFood.carbs * factor).toFixed(1);
    const calculatedFats = +(pendingFood.fats * factor).toFixed(1);

    const clientSyncId = `nutri_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const nowIso = new Date().toISOString();

    const serverPayload = {
      clientSideId: clientSyncId,
      clientUpdatedAt: nowIso,
      loggedAt: nowIso,
      mealType: selectedMealType,
      quantityG: grams,
      customFoodName: pendingFood.name,
      caloriesConsumed: calculatedCalories,
      proteinConsumed: calculatedProteins,
      carbsConsumed: calculatedCarbs,
      fatConsumed: calculatedFats,
    };

    try {
      await apiClient.post('/nutrition/logs', serverPayload);
    } catch (err: any) {
      const status = err?.response?.status;
      if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
        Alert.alert(
          'Errore salvataggio',
          err?.response?.data?.message || 'Impossibile registrare il pasto.'
        );
        return;
      }
      await useOfflineSyncStore
        .getState()
        .enqueueMutation('CREATE_NUTRITION_LOG', serverPayload, clientSyncId);
    }

    // Salva tra i recenti
    await saveToRecentFoods(pendingFood);

    // Aggiunge localmente alla vista UI
    const newItem: LoggedFoodItem = {
      id: clientSyncId,
      name: pendingFood.name,
      brand: pendingFood.brand,
      grams,
      calories: calculatedCalories,
      proteins: calculatedProteins,
      carbs: calculatedCarbs,
      fats: calculatedFats,
      mealType: selectedMealType,
    };

    setLoggedItems((prev) => [newItem, ...prev]);
    setIsServingModalOpen(false);
    setPendingFood(null);

    await hapticFeedback.success();
    Alert.alert('Alimento registrato', `${newItem.name} (${grams}g) salvato nel diario.`);
  };

  const handleSetReminder = async (hours: number, label: string) => {
    hapticFeedback.medium();
    setIsReminderModalOpen(false);
    const notifId = await scheduleMealReminder(label, hours * 60);
    if (notifId) {
      Alert.alert('Promemoria impostato', `Riceverai una notifica per "${label}" tra ${hours} ore.`);
    } else {
      Alert.alert('Promemoria', 'Abilita le notifiche nelle impostazioni del telefono per ricevere promemoria.');
    }
  };

  // Calcoli Somme e Percentuali vs Target TDEE
  const totalCalories = loggedItems.reduce((acc, curr) => acc + curr.calories, 0);
  const totalProteins = loggedItems.reduce((acc, curr) => acc + curr.proteins, 0);
  const totalCarbs = loggedItems.reduce((acc, curr) => acc + curr.carbs, 0);
  const totalFats = loggedItems.reduce((acc, curr) => acc + curr.fats, 0);

  const caloriesRemaining = Math.max(0, NUTRITION_TARGETS.calories - totalCalories);
  const calPercent = Math.min(100, Math.round((totalCalories / NUTRITION_TARGETS.calories) * 100));
  const protPercent = Math.min(100, Math.round((totalProteins / NUTRITION_TARGETS.proteins) * 100));
  const carbPercent = Math.min(100, Math.round((totalCarbs / NUTRITION_TARGETS.carbs) * 100));
  const fatPercent = Math.min(100, Math.round((totalFats / NUTRITION_TARGETS.fats) * 100));

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Header sereno con azioni rapide */}
        <View style={styles.topHeader}>
          <View style={styles.titleBlock}>
            <Text style={styles.title}>Diario nutrizionale</Text>
            <Text style={styles.subtitle}>Pasti quotidiani, ricerca e scansione barcode</Text>
          </View>

          <View style={styles.headerActions}>
            <TouchableOpacity
              style={styles.btnQuickAdd}
              onPress={() => {
                hapticFeedback.light();
                setIsQuickAddOpen(true);
              }}
              activeOpacity={0.8}
            >
              <FlameIcon size={15} color={colors.secondary} />
              <Text style={styles.btnQuickAddText}>Rapido</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.btnIconCircle}
              onPress={() => {
                hapticFeedback.light();
                setIsSearchModalOpen(true);
              }}
              activeOpacity={0.8}
              accessibilityLabel="Cerca alimento"
            >
              <SearchIcon color={colors.text} size={18} />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.btnIconCircle}
              onPress={() => {
                hapticFeedback.light();
                setIsReminderModalOpen(true);
              }}
              activeOpacity={0.8}
              accessibilityLabel="Imposta promemoria pasto"
            >
              <BellIcon color={colors.text} size={18} />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.btnScan}
              onPress={() => {
                hapticFeedback.light();
                setIsScannerOpen(true);
              }}
              activeOpacity={0.85}
            >
              <CameraIcon size={16} color={colors.onPrimary} />
              <Text style={styles.btnScanText}>Scansiona</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Totali Giornalieri Card & Target TDEE */}
        <View style={styles.summaryCard}>
          <View style={styles.calRow}>
            <View>
              <Text style={styles.calLabel}>Calorie giornaliere</Text>
              <Text style={styles.calValue}>
                {totalCalories}{' '}
                <Text style={styles.calUnit}>/ {NUTRITION_TARGETS.calories} kcal</Text>
              </Text>
            </View>
            <View style={styles.remainingPill}>
              <Text style={styles.remainingText}>
                {caloriesRemaining > 0 ? `${caloriesRemaining} rimaste` : 'Obiettivo raggiunto'}
              </Text>
            </View>
          </View>

          {/* Barra progresso Calorie */}
          <View style={styles.calProgressBarBg}>
            <View style={[styles.calProgressBarFill, { width: `${calPercent}%` }]} />
          </View>

          {/* Macro Grid con barre dinamiche */}
          <View style={styles.macroGrid}>
            <View style={styles.macroBox}>
              <Text style={styles.macroName}>Proteine</Text>
              <Text style={[styles.macroVal, { color: colors.primary }]}>
                {totalProteins.toFixed(0)}{' '}
                <Text style={styles.macroTargetSmall}>/ {NUTRITION_TARGETS.proteins}g</Text>
              </Text>
              <View style={styles.macroBarBg}>
                <View
                  style={[
                    styles.macroBarFill,
                    { width: `${protPercent}%`, backgroundColor: colors.primary },
                  ]}
                />
              </View>
            </View>

            <View style={styles.macroBox}>
              <Text style={styles.macroName}>Carboidrati</Text>
              <Text style={[styles.macroVal, { color: colors.secondary }]}>
                {totalCarbs.toFixed(0)}{' '}
                <Text style={styles.macroTargetSmall}>/ {NUTRITION_TARGETS.carbs}g</Text>
              </Text>
              <View style={styles.macroBarBg}>
                <View
                  style={[
                    styles.macroBarFill,
                    { width: `${carbPercent}%`, backgroundColor: colors.secondary },
                  ]}
                />
              </View>
            </View>

            <View style={styles.macroBox}>
              <Text style={styles.macroName}>Grassi</Text>
              <Text style={[styles.macroVal, { color: colors.tertiary }]}>
                {totalFats.toFixed(0)}{' '}
                <Text style={styles.macroTargetSmall}>/ {NUTRITION_TARGETS.fats}g</Text>
              </Text>
              <View style={styles.macroBarBg}>
                <View
                  style={[
                    styles.macroBarFill,
                    { width: `${fatPercent}%`, backgroundColor: colors.tertiary },
                  ]}
                />
              </View>
            </View>
          </View>
        </View>

        {/* Sezione Alimenti Recenti / Preferiti Rapidi */}
        {recentFoods.length > 0 && (
          <View style={styles.recentSection}>
            <Text style={styles.sectionHeader}>Recenti e preferiti</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.recentScroll}
            >
              {recentFoods.map((f, idx) => (
                <TouchableOpacity
                  key={`${f.name}-${idx}`}
                  style={styles.recentCard}
                  onPress={() => handleSelectRecentFood(f)}
                  activeOpacity={0.8}
                >
                  <View style={styles.recentHeaderRow}>
                    <Text style={styles.recentFoodName} numberOfLines={1}>
                      {f.name}
                    </Text>
                    <View style={styles.quickAddBadge}>
                      <Text style={styles.quickAddPlus}>+</Text>
                    </View>
                  </View>
                  <Text style={styles.recentFoodBrand} numberOfLines={1}>
                    {f.brand || '100g standard'}
                  </Text>
                  <Text style={styles.recentFoodCals}>
                    {f.calories} kcal <Text style={styles.recentMacrosText}>· P {f.proteins}g</Text>
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        )}

        {/* Lista Alimenti Odierni */}
        <Text style={styles.sectionHeader}>Pasti di oggi</Text>
        {loggedItems.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyText}>
              Nessun alimento registrato oggi. Usa Aggiunta rapida, Cerca o Scansiona per iniziare.
            </Text>
          </View>
        ) : (
          loggedItems.map((item) => (
            <View key={item.id} style={styles.foodCard}>
              <View style={styles.foodMainInfo}>
                <Text style={styles.foodName}>{item.name}</Text>
                {item.brand ? <Text style={styles.foodBrand}>{item.brand}</Text> : null}
                <Text style={styles.foodPortion}>
                  {item.grams}g · {MEAL_TYPE_LABELS[item.mealType] || item.mealType}
                </Text>
              </View>
              <View style={styles.foodMacros}>
                <Text style={styles.foodCal}>{item.calories} kcal</Text>
                <Text style={styles.foodMacroBreakdown}>
                  P {item.proteins}g · C {item.carbs}g · G {item.fats}g
                </Text>
              </View>
            </View>
          ))
        )}
      </ScrollView>

      {/* Modal Fotocamera Barcode Scanner */}
      <Modal visible={isScannerOpen} animationType="slide">
        <BarcodeScannerModal
          onFoodFound={handleFoodScanned}
          onClose={() => setIsScannerOpen(false)}
        />
      </Modal>

      {/* Modal Quantità e Porzione post-scansione o da recenti */}
      <Modal visible={isServingModalOpen} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalBox}>
            <Text style={styles.modalTitle}>Aggiungi alimento</Text>
            <Text style={styles.scannedFoodTitle}>{pendingFood?.name}</Text>
            {pendingFood?.brand ? (
              <Text style={styles.scannedFoodBrand}>{pendingFood.brand}</Text>
            ) : null}

            <Text style={styles.inputLabel}>Grammi consumati</Text>
            <TextInput
              style={styles.gramsInput}
              keyboardType="numeric"
              value={servingGrams}
              onChangeText={setServingGrams}
              placeholder="100"
              placeholderTextColor={colors.textDim}
            />

            <Text style={styles.inputLabel}>Momento della giornata</Text>
            <View style={styles.mealTypeButtons}>
              {(['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'] as const).map((type) => (
                <TouchableOpacity
                  key={type}
                  style={[
                    styles.mealTypeBtn,
                    selectedMealType === type && styles.mealTypeBtnActive,
                  ]}
                  onPress={() => {
                    hapticFeedback.light();
                    setSelectedMealType(type);
                  }}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.mealTypeBtnText,
                      selectedMealType === type && styles.mealTypeBtnTextActive,
                    ]}
                  >
                    {MEAL_TYPE_LABELS[type]}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalActionBtn, styles.modalBtnCancel]}
                onPress={() => {
                  setIsServingModalOpen(false);
                  setPendingFood(null);
                }}
                activeOpacity={0.8}
              >
                <Text style={styles.modalBtnCancelText}>Annulla</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalActionBtn, styles.modalBtnConfirm]}
                onPress={handleConfirmAddFood}
                activeOpacity={0.85}
              >
                <Text style={styles.modalBtnConfirmText}>Salva pasto</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Promemoria Pasto Schedulabile */}
      <Modal visible={isReminderModalOpen} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalBox}>
            <Text style={styles.modalTitle}>Promemoria pasto</Text>
            <Text style={styles.reminderDesc}>
              Ricevi una notifica sul dispositivo per ricordarti di registrare il tuo prossimo pasto:
            </Text>

            <TouchableOpacity
              style={styles.reminderOptionBtn}
              onPress={() => handleSetReminder(1, 'Spuntino pomeridiano')}
              activeOpacity={0.8}
            >
              <Text style={styles.reminderOptionTitle}>Tra 1 ora</Text>
              <Text style={styles.reminderOptionSub}>Spuntino o pre-allenamento</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.reminderOptionBtn}
              onPress={() => handleSetReminder(3, 'Pasto principale')}
              activeOpacity={0.8}
            >
              <Text style={styles.reminderOptionTitle}>Tra 3 ore</Text>
              <Text style={styles.reminderOptionSub}>Pranzo o cena</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.reminderOptionBtn}
              onPress={() => handleSetReminder(5, 'Controllo serale')}
              activeOpacity={0.8}
            >
              <Text style={styles.reminderOptionTitle}>Tra 5 ore</Text>
              <Text style={styles.reminderOptionSub}>Riepilogo serale macro</Text>
            </TouchableOpacity>

            <View style={[styles.modalActions, { marginTop: 14 }]}>
              <TouchableOpacity
                style={[styles.modalActionBtn, styles.modalBtnCancel]}
                onPress={() => setIsReminderModalOpen(false)}
                activeOpacity={0.8}
              >
                <Text style={styles.modalBtnCancelText}>Chiudi</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal Ricerca Alimenti */}
      <Modal visible={isSearchModalOpen} animationType="slide">
        <View style={styles.searchModalContainer}>
          <View style={styles.searchModalHeader}>
            <Text style={styles.searchModalTitle}>Cerca alimento</Text>
            <TouchableOpacity
              style={styles.searchCloseBtn}
              onPress={() => {
                hapticFeedback.light();
                setIsSearchModalOpen(false);
              }}
              activeOpacity={0.8}
            >
              <Text style={styles.searchCloseBtnText}>Chiudi</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.searchInputRow}>
            <SearchIcon color={colors.textDim} size={18} />
            <TextInput
              style={styles.searchTextInput}
              value={searchQuery}
              onChangeText={handleSearchFoods}
              placeholder="Cerca es. riso basmati, petto di pollo, avena..."
              placeholderTextColor={colors.textDim}
              autoCapitalize="none"
              autoFocus
            />
            {isSearching && (
              <ActivityIndicator
                size="small"
                color={colors.primary}
                style={{ marginLeft: 8 }}
              />
            )}
          </View>

          {searchError && (
            <Text style={styles.searchErrorText}>{searchError}</Text>
          )}

          <ScrollView style={styles.searchResultsList}>
            {searchResults.map((item, idx) => (
              <TouchableOpacity
                key={`${item.name}-${idx}`}
                style={styles.searchResultItem}
                onPress={() => handleSelectSearchResult(item)}
                activeOpacity={0.8}
              >
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={styles.searchResultName} numberOfLines={1}>
                    {item.name}
                  </Text>
                  {item.brand ? (
                    <Text style={styles.searchResultBrand} numberOfLines={1}>
                      {item.brand}
                    </Text>
                  ) : null}
                  <View style={styles.sourceBadgeRow}>
                    <View style={styles.sourceBadgePill}>
                      <Text style={styles.sourceBadgeText}>
                        {item.source || 'Catalogo'}
                      </Text>
                    </View>
                    {item.barcode ? (
                      <Text style={styles.barcodeSubText}>EAN {item.barcode}</Text>
                    ) : null}
                  </View>
                </View>
                <View style={styles.searchResultMacros}>
                  <Text style={styles.searchResultCal}>
                    {Math.round(item.kcalPer100g ?? item.calories ?? 0)} kcal
                  </Text>
                  <Text style={styles.searchResultMacroText}>
                    P {Math.round(item.proteinPer100g ?? item.proteins ?? 0)}g · C {Math.round(item.carbsPer100g ?? item.carbs ?? 0)}g
                  </Text>
                </View>
              </TouchableOpacity>
            ))}

            {!isSearching && searchResults.length === 0 && searchQuery.trim().length > 1 && (
              <Text style={styles.searchEmptyText}>
                Nessun alimento trovato per &quot;{searchQuery}&quot;
              </Text>
            )}
          </ScrollView>
        </View>
      </Modal>

      {/* Modal Quick Add Offline-First */}
      <QuickAddModal
        visible={isQuickAddOpen}
        onClose={() => setIsQuickAddOpen(false)}
        defaultMealType={selectedMealType}
        onSuccess={(newItem) => {
          setLoggedItems((prev) => [newItem, ...prev]);
        }}
      />
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    scrollContent: {
      padding: 18,
      paddingBottom: 40,
    },
    topHeader: {
      marginBottom: 20,
      gap: 14,
    },
    titleBlock: {
      gap: 2,
    },
    title: {
      color: colors.text,
      fontSize: 24,
      fontWeight: '700',
      letterSpacing: -0.4,
    },
    subtitle: {
      color: colors.textMuted,
      fontSize: 13,
    },
    headerActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    btnQuickAdd: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.secondaryContainer,
      paddingHorizontal: 13,
      paddingVertical: 10,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    btnQuickAddText: {
      color: colors.secondary,
      fontWeight: '700',
      fontSize: 13,
    },
    btnIconCircle: {
      backgroundColor: colors.card,
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    btnScan: {
      marginLeft: 'auto',
      backgroundColor: colors.primary,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: 999,
    },
    btnScanText: {
      color: colors.onPrimary,
      fontWeight: '700',
      fontSize: 13,
    },
    summaryCard: {
      backgroundColor: colors.card,
      borderRadius: 22,
      padding: 18,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      marginBottom: 22,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: colors.isDark ? 0.25 : 0.85,
      shadowRadius: 10,
      elevation: 2,
    },
    calRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 12,
      gap: 10,
    },
    calLabel: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
      marginBottom: 2,
    },
    calValue: {
      color: colors.text,
      fontSize: 25,
      fontWeight: '700',
      letterSpacing: -0.4,
      fontVariant: ['tabular-nums'],
    },
    calUnit: {
      fontSize: 14,
      color: colors.textDim,
      fontWeight: '500',
    },
    remainingPill: {
      backgroundColor: colors.primarySoft,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 999,
    },
    remainingText: {
      color: colors.primary,
      fontSize: 12,
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
    },
    calProgressBarBg: {
      height: 8,
      backgroundColor: colors.cardContainer,
      borderRadius: 999,
      overflow: 'hidden',
      marginBottom: 18,
    },
    calProgressBarFill: {
      height: '100%',
      backgroundColor: colors.primary,
      borderRadius: 999,
    },
    macroGrid: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: 10,
    },
    macroBox: {
      flex: 1,
      backgroundColor: colors.surface,
      padding: 11,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    macroName: {
      color: colors.textMuted,
      fontSize: 11,
      fontWeight: '600',
      marginBottom: 3,
    },
    macroVal: {
      fontSize: 15,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    macroTargetSmall: {
      fontSize: 11,
      color: colors.textDim,
      fontWeight: '500',
    },
    macroBarBg: {
      height: 5,
      backgroundColor: colors.cardContainer,
      borderRadius: 999,
      marginTop: 7,
      overflow: 'hidden',
    },
    macroBarFill: {
      height: '100%',
      borderRadius: 999,
    },
    recentSection: {
      marginBottom: 22,
    },
    recentScroll: {
      gap: 10,
      paddingVertical: 2,
    },
    recentCard: {
      backgroundColor: colors.card,
      borderRadius: 18,
      padding: 13,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      width: 156,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: colors.isDark ? 0.2 : 0.75,
      shadowRadius: 6,
      elevation: 1,
    },
    recentHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 3,
    },
    recentFoodName: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '700',
      flex: 1,
      marginRight: 6,
    },
    quickAddBadge: {
      backgroundColor: colors.primary,
      width: 22,
      height: 22,
      borderRadius: 11,
      justifyContent: 'center',
      alignItems: 'center',
    },
    quickAddPlus: {
      color: colors.onPrimary,
      fontWeight: '700',
      fontSize: 14,
      lineHeight: 16,
    },
    recentFoodBrand: {
      color: colors.textMuted,
      fontSize: 11,
      marginBottom: 6,
    },
    recentFoodCals: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    recentMacrosText: {
      color: colors.textDim,
      fontWeight: '500',
      fontSize: 11,
    },
    sectionHeader: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '700',
      marginBottom: 12,
    },
    emptyCard: {
      backgroundColor: colors.card,
      borderRadius: 18,
      padding: 18,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    emptyText: {
      color: colors.textMuted,
      fontSize: 13,
      lineHeight: 19,
      textAlign: 'center',
    },
    foodCard: {
      backgroundColor: colors.card,
      borderRadius: 18,
      padding: 15,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: colors.isDark ? 0.2 : 0.7,
      shadowRadius: 6,
      elevation: 1,
    },
    foodMainInfo: {
      flex: 1,
      paddingRight: 10,
    },
    foodName: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '700',
    },
    foodBrand: {
      color: colors.textMuted,
      fontSize: 12,
      marginTop: 2,
    },
    foodPortion: {
      color: colors.textDim,
      fontSize: 12,
      marginTop: 4,
      fontVariant: ['tabular-nums'],
    },
    foodMacros: {
      alignItems: 'flex-end',
    },
    foodCal: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    foodMacroBreakdown: {
      color: colors.textDim,
      fontSize: 11,
      marginTop: 4,
      fontVariant: ['tabular-nums'],
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(15, 20, 18, 0.55)',
      justifyContent: 'center',
      alignItems: 'center',
      padding: 24,
    },
    modalBox: {
      backgroundColor: colors.card,
      borderRadius: 24,
      padding: 22,
      width: '100%',
      borderWidth: 1,
      borderColor: colors.cardBorder,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: colors.isDark ? 0.35 : 0.9,
      shadowRadius: 16,
      elevation: 6,
    },
    modalTitle: {
      color: colors.primary,
      fontSize: 14,
      fontWeight: '700',
      marginBottom: 6,
    },
    reminderDesc: {
      color: colors.textMuted,
      fontSize: 13,
      marginBottom: 16,
      lineHeight: 19,
    },
    reminderOptionBtn: {
      backgroundColor: colors.surface,
      padding: 14,
      borderRadius: 16,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    reminderOptionTitle: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '700',
    },
    reminderOptionSub: {
      color: colors.textMuted,
      fontSize: 12,
      marginTop: 2,
    },
    scannedFoodTitle: {
      color: colors.text,
      fontSize: 19,
      fontWeight: '700',
    },
    scannedFoodBrand: {
      color: colors.textMuted,
      fontSize: 13,
      marginBottom: 14,
      marginTop: 2,
    },
    inputLabel: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '600',
      marginBottom: 7,
      marginTop: 10,
    },
    gramsInput: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      color: colors.text,
      fontSize: 18,
      fontWeight: '700',
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 11,
      marginBottom: 10,
      fontVariant: ['tabular-nums'],
    },
    mealTypeButtons: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginBottom: 20,
    },
    mealTypeBtn: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 13,
      paddingVertical: 9,
      borderRadius: 999,
    },
    mealTypeBtnActive: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    mealTypeBtnText: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    mealTypeBtnTextActive: {
      color: colors.primary,
      fontWeight: '700',
    },
    modalActions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 10,
    },
    modalActionBtn: {
      paddingHorizontal: 18,
      paddingVertical: 12,
      borderRadius: 14,
    },
    modalBtnCancel: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    modalBtnCancelText: {
      color: colors.textMuted,
      fontWeight: '600',
      fontSize: 13,
    },
    modalBtnConfirm: {
      backgroundColor: colors.primary,
    },
    modalBtnConfirmText: {
      color: colors.onPrimary,
      fontWeight: '700',
      fontSize: 13,
    },
    searchModalContainer: {
      flex: 1,
      backgroundColor: colors.background,
      padding: 18,
      paddingTop: Platform.OS === 'ios' ? 52 : 24,
    },
    searchModalHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 16,
    },
    searchModalTitle: {
      color: colors.text,
      fontSize: 20,
      fontWeight: '700',
    },
    searchCloseBtn: {
      backgroundColor: colors.card,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    searchCloseBtnText: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    searchInputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 16,
      paddingHorizontal: 14,
      paddingVertical: 11,
      marginBottom: 14,
    },
    searchTextInput: {
      flex: 1,
      color: colors.text,
      fontSize: 15,
    },
    searchErrorText: {
      color: colors.danger,
      fontSize: 13,
      marginBottom: 10,
    },
    searchResultsList: {
      flex: 1,
    },
    searchResultItem: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      backgroundColor: colors.card,
      borderRadius: 18,
      padding: 15,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    searchResultName: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '700',
    },
    searchResultBrand: {
      color: colors.textMuted,
      fontSize: 12,
      marginTop: 2,
    },
    sourceBadgeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 6,
    },
    sourceBadgePill: {
      backgroundColor: colors.primarySoft,
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: 999,
    },
    sourceBadgeText: {
      color: colors.primary,
      fontSize: 10,
      fontWeight: '700',
    },
    barcodeSubText: {
      color: colors.textDim,
      fontSize: 11,
      fontVariant: ['tabular-nums'],
    },
    searchResultMacros: {
      alignItems: 'flex-end',
    },
    searchResultCal: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    searchResultMacroText: {
      color: colors.textDim,
      fontSize: 11,
      marginTop: 2,
      fontVariant: ['tabular-nums'],
    },
    searchEmptyText: {
      color: colors.textDim,
      textAlign: 'center',
      marginTop: 32,
      fontSize: 14,
    },
  });


