import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  TextInput,
  Animated,
} from 'react-native';
import { CameraView, useCameraPermissions, BarcodeScanningResult } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { apiClient } from '../../services/api';
import { isDatabaseInitialized } from '../../db/client';
import { findFoodByBarcode, upsertFoodItem } from '../../db/repositories/foodRepository';
import {
  createNutritionLog,
  markNutritionLogSynced,
} from '../../db/repositories/nutritionLogRepository';
import { useAuthStore } from '../../stores/authStore';
import { hapticFeedback } from '../../utils/haptics';
import { useOfflineSyncStore } from '../../services/offlineSyncQueue';
import { ThemeColors, useThemeColors } from '../../stores/themeStore';
import { generateUuid } from '../../utils/uuid';
import {
  fetchProductByBarcodeDirect,
  syncOffFoodDeltaToBackend,
} from '../../services/openFoodFactsDirect';

const SCAN_AREA_SIZE = 260;

export interface ScannedProduct {
  id?: string;
  code: string;
  name: string;
  brand?: string;
  calories: number; // per 100g
  proteins: number;
  carbs: number;
  fats: number;
  fiberPer100g?: number;
  source?: string;
  externalId?: string;
}

export type ScannedFoodResult = ScannedProduct;

interface BarcodeScannerModalProps {
  isOpen?: boolean;
  onClose: () => void;
  onFoodFound?: (food: ScannedProduct) => void;
  onFoodCommitted?: (food: {
    id: string;
    name: string;
    brand?: string;
    grams: number;
    calories: number;
    proteins: number;
    carbs: number;
    fats: number;
    mealType: 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK';
  }) => void;
}

export function BarcodeScannerModal({
  isOpen,
  onClose,
  onFoodFound,
  onFoodCommitted,
}: BarcodeScannerModalProps) {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [permission, requestPermission] = useCameraPermissions();
  const [isScanning, setIsScanning] = useState(true);
  const [isQuerying, setIsQuerying] = useState(false);
  const [scannedProduct, setScannedProduct] = useState<ScannedProduct | null>(null);
  const [quantityG, setQuantityG] = useState('100');
  const [mealType, setMealType] = useState<'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK'>('LUNCH');
  const [isCommitting, setIsCommitting] = useState(false);
  const [errorStatus, setErrorStatus] = useState<string | null>(null);

  const scanLockRef = useRef(false);
  const commitLockRef = useRef(false);
  const isMountedRef = useRef(true);

  // Linea di scansione animata
  const scanLineAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isOpen) {
      scanLockRef.current = false;
      commitLockRef.current = false;
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && isScanning && !scannedProduct) {
      const loopAnim = Animated.loop(
        Animated.sequence([
          Animated.timing(scanLineAnim, {
            toValue: SCAN_AREA_SIZE - 4,
            duration: 1800,
            useNativeDriver: true,
          }),
          Animated.timing(scanLineAnim, {
            toValue: 0,
            duration: 1800,
            useNativeDriver: true,
          }),
        ])
      );
      loopAnim.start();
      return () => {
        loopAnim.stop();
        scanLineAnim.stopAnimation();
      };
    } else {
      scanLineAnim.stopAnimation();
    }
  }, [isOpen, isScanning, scannedProduct, scanLineAnim]);

  if (!isOpen) return null;

  if (!permission) {
    return (
      <View style={styles.permissionContainer}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={styles.permissionContainer}>
        <Text style={styles.permissionTitle}>Accesso alla fotocamera</Text>
        <Text style={styles.permissionDesc}>
          Consenti l&apos;accesso alla fotocamera per leggere i codici a barre alimentari (EAN-13, EAN-8, UPC).
        </Text>
        <TouchableOpacity style={styles.btnPrimary} onPress={requestPermission} activeOpacity={0.85}>
          <Text style={styles.btnPrimaryText}>Consenti fotocamera</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.btnSecondary} onPress={onClose} activeOpacity={0.8}>
          <Text style={styles.btnSecondaryText}>Annulla</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const handleBarcodeScanned = async (result: BarcodeScanningResult) => {
    if (scanLockRef.current || !isScanning || isQuerying || scannedProduct) return;

    scanLockRef.current = true;
    setIsScanning(false);
    setIsQuerying(true);
    setErrorStatus(null);

    try {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {}

    const barcode = result.data;

    try {
      let product: ScannedProduct | null = null;
      const appMode = useAuthStore.getState().appMode;

      // 0. Ricerca immediata nel catalogo locale SQLite
      if (isDatabaseInitialized()) {
        const cached = findFoodByBarcode(barcode);
        if (cached) {
          product = {
            id: cached.id,
            code: cached.barcode || barcode,
            name: cached.name,
            brand: cached.brand || '',
            calories: cached.calories100g,
            proteins: cached.protein100g,
            carbs: cached.carbs100g,
            fats: cached.fat100g,
            fiberPer100g: cached.fiber100g ?? undefined,
            source: cached.source,
            externalId: cached.externalId || barcode,
          };
        }
      }

      if (!product) {
        // 1. Query diretta a Open Food Facts dal dispositivo mobile (zero traffico proxy sul backend)
        const directFood = await fetchProductByBarcodeDirect(barcode);
        if (!isMountedRef.current) return;

        if (directFood) {
          let localId: string | undefined;
          if (isDatabaseInitialized()) {
            try {
              const cid = `off_${directFood.externalId || directFood.barcode || barcode}`;
              const savedLocal = upsertFoodItem({
                id: cid,
                clientSideId: cid,
                name: directFood.name,
                brand: directFood.brand ?? null,
                barcode: directFood.barcode || barcode,
                calories100g: directFood.kcalPer100g,
                protein100g: directFood.proteinPer100g,
                carbs100g: directFood.carbsPer100g,
                fat100g: directFood.fatPer100g,
                fiber100g: directFood.fiberPer100g ?? null,
                source: directFood.source || 'OPEN_FOOD_FACTS',
                externalId: directFood.externalId || barcode,
                syncStatus: appMode === 'STANDALONE' ? 'LOCAL_ONLY' : 'PENDING',
              });
              localId = savedLocal.id;
            } catch {
              // ignore
            }
          }
          product = {
            id: localId,
            code: directFood.barcode || barcode,
            name: directFood.name,
            brand: directFood.brand || '',
            calories: directFood.kcalPer100g,
            proteins: directFood.proteinPer100g,
            carbs: directFood.carbsPer100g,
            fats: directFood.fatPer100g,
            fiberPer100g: directFood.fiberPer100g,
            source: directFood.source,
            externalId: directFood.externalId || barcode,
          };
        } else if (appMode === 'CLOUD_PAIRED') {
          // 2. Fallback sul backend solo se collegati al server Docker
          const res = await apiClient.get(`/nutrition/food/barcode/${encodeURIComponent(barcode)}`);
          if (!isMountedRef.current) return;
          const item = res.data?.data || res.data;

          product = {
            id: item.id,
            code: barcode,
            name: item.name || item.product_name || 'Alimento scansionato',
            brand: item.brand || item.brands || '',
            calories: Number(item.kcalPer100g ?? item.calories100g ?? item.calories ?? item.nutriments?.energy_kcal ?? 0),
            proteins: Number(item.proteinPer100g ?? item.protein100g ?? item.proteins ?? item.nutriments?.proteins ?? 0),
            carbs: Number(item.carbsPer100g ?? item.carbs100g ?? item.carbs ?? item.nutriments?.carbohydrates ?? 0),
            fats: Number(item.fatPer100g ?? item.fat100g ?? item.fats ?? item.nutriments?.fat ?? 0),
            fiberPer100g:
              item.fiberPer100g !== undefined || item.fiber100g !== undefined
                ? Number(item.fiberPer100g ?? item.fiber100g)
                : undefined,
            source: item.source,
            externalId: item.externalId || item.barcode || barcode,
          };
        } else {
          throw new Error('Prodotto non trovato nel catalogo locale o su Open Food Facts.');
        }
      }

      setScannedProduct(product);
      setQuantityG('100');
      if (onFoodFound) {
        onFoodFound(product);
      }
    } catch (err: any) {
      if (!isMountedRef.current) return;
      setErrorStatus(err.response?.data?.error?.message || err.response?.data?.message || err.message || 'Prodotto non trovato');
      setIsScanning(true);
      scanLockRef.current = false;
    } finally {
      if (isMountedRef.current) {
        setIsQuerying(false);
      }
    }
  };

  const handleCommitLog = async () => {
    if (!scannedProduct || commitLockRef.current) return;

    commitLockRef.current = true;
    setIsCommitting(true);
    await hapticFeedback.medium();

    const parsedRaw = parseFloat(quantityG.replace(',', '.'));
    const parsedGrams = Math.max(1, Number.isFinite(parsedRaw) ? parsedRaw : 100);
    const factor = parsedGrams / 100;
    const finalCalories = Math.round(scannedProduct.calories * factor);
    const finalProteins = +(scannedProduct.proteins * factor).toFixed(1);
    const finalCarbs = +(scannedProduct.carbs * factor).toFixed(1);
    const finalFats = +(scannedProduct.fats * factor).toFixed(1);
    const finalFiber =
      scannedProduct.fiberPer100g !== undefined
        ? +(scannedProduct.fiberPer100g * factor).toFixed(1)
        : undefined;

    const clientSideId = generateUuid();
    const nowIso = new Date().toISOString();
    const isStandalone = useAuthStore.getState().appMode === 'STANDALONE';

    let resolvedFoodItemId = scannedProduct.id;
    let offlineFoodClientSideId: string | undefined;

    if ((!resolvedFoodItemId || isStandalone) && scannedProduct.source === 'OPEN_FOOD_FACTS') {
      try {
        const deltaResult = await syncOffFoodDeltaToBackend({
          source: scannedProduct.source,
          externalId: scannedProduct.externalId || scannedProduct.code,
          barcode: scannedProduct.code,
          name: scannedProduct.name,
          brand: scannedProduct.brand,
          kcalPer100g: scannedProduct.calories,
          proteinPer100g: scannedProduct.proteins,
          carbsPer100g: scannedProduct.carbs,
          fatPer100g: scannedProduct.fats,
          fiberPer100g: scannedProduct.fiberPer100g,
        });
        if (deltaResult.foodItemId) {
          resolvedFoodItemId = deltaResult.foodItemId;
        } else if (deltaResult.queuedOffline) {
          offlineFoodClientSideId = deltaResult.clientSideId;
        }
      } catch {
        // Fallback sicuro su log custom se la persistenza alimento non è riuscita
      }
    }

    if (isDatabaseInitialized()) {
      try {
        createNutritionLog({
          id: clientSideId,
          clientSideId,
          foodItemId: resolvedFoodItemId ?? offlineFoodClientSideId ?? null,
          loggedAt: nowIso,
          mealType,
          entryType: resolvedFoodItemId ? 'FOOD_ITEM' : 'QUICK_ADD',
          customFoodName: scannedProduct.name,
          quantityG: parsedGrams,
          caloriesConsumed: finalCalories,
          proteinConsumed: finalProteins,
          carbsConsumed: finalCarbs,
          fatConsumed: finalFats,
          fiberConsumed: finalFiber ?? null,
          syncStatus: isStandalone ? 'LOCAL_ONLY' : 'PENDING',
        });
      } catch (dbErr) {
        console.warn('[BarcodeScannerModal] Errore salvataggio log SQLite:', dbErr);
      }
    }

    const serverPayload: Record<string, any> = {
      clientSideId,
      clientUpdatedAt: nowIso,
      loggedAt: nowIso,
      mealType,
      quantityG: parsedGrams,
      customFoodName: scannedProduct.name,
      caloriesConsumed: finalCalories,
      proteinConsumed: finalProteins,
      carbsConsumed: finalCarbs,
      fatConsumed: finalFats,
    };

    if (finalFiber !== undefined) {
      serverPayload.fiberConsumed = finalFiber;
    }
    if (resolvedFoodItemId) {
      serverPayload.foodItemId = resolvedFoodItemId;
      serverPayload.entryType = 'FOOD_ITEM';
    }

    try {
      let savedOnServer = false;
      if (!isStandalone) {
        try {
          const postRes = await apiClient.post('/nutrition/logs', serverPayload);
          savedOnServer = true;
          const envelope = postRes?.data?.data ?? postRes?.data;
          const serverId = typeof envelope?.id === 'string' ? envelope.id : null;
          if (isDatabaseInitialized() && serverId) {
            markNutritionLogSynced(clientSideId, serverId);
          }
        } catch (postErr: any) {
          const status = postErr?.response?.status;
          if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
            throw postErr;
          }
          // Rete assente o errore transitorio 5xx
        }

        if (!savedOnServer) {
          // Fallback automatico offline idempotente con serverPayload (*Consumed) e stesso clientSideId
          const offlinePayload = offlineFoodClientSideId
            ? { ...serverPayload, foodItemClientSideId: offlineFoodClientSideId }
            : serverPayload;
          await useOfflineSyncStore
            .getState()
            .enqueueMutation('CREATE_NUTRITION_LOG', offlinePayload, clientSideId);
        }
      }

      await hapticFeedback.success();

      if (onFoodCommitted) {
        onFoodCommitted({
          id: clientSideId,
          name: scannedProduct.name,
          brand: scannedProduct.brand,
          grams: parsedGrams,
          calories: finalCalories,
          proteins: finalProteins,
          carbs: finalCarbs,
          fats: finalFats,
          mealType,
        });
      }

      onClose();
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.response?.data?.error?.message ||
        err?.message ||
        'Errore sconosciuto';
      setErrorStatus(`Salvataggio non riuscito: ${msg}`);
    } finally {
      commitLockRef.current = false;
      if (isMountedRef.current) {
        setIsCommitting(false);
      }
    }
  };

  const parsedInput = parseFloat(quantityG.replace(',', '.'));
  const factor = (Number.isFinite(parsedInput) && parsedInput > 0 ? parsedInput : 100) / 100;

  return (
    <View style={styles.overlayContainer}>
      {/* Camera Feed */}
      <CameraView
        style={StyleSheet.absoluteFill}
        barcodeScannerSettings={{
          barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e'],
        }}
        onBarcodeScanned={scannedProduct || isQuerying || !isScanning ? undefined : handleBarcodeScanned}
      />

      {/* Barra superiore */}
      <View style={styles.topBar}>
        <View style={styles.topStatus}>
          <View style={styles.pulseDot} />
          <Text style={styles.topStatusText}>
            {scannedProduct ? 'Prodotto rilevato' : 'Scanner attivo'}
          </Text>
        </View>
        <TouchableOpacity style={styles.btnClose} onPress={onClose} activeOpacity={0.8}>
          <Text style={styles.btnCloseText}>Chiudi</Text>
        </TouchableOpacity>
      </View>

      {/* Cornice di scansione */}
      {!scannedProduct && (
        <View style={styles.viewfinderCenter}>
          <View style={styles.viewfinderFrame}>
            <View style={[styles.corner, styles.cornerTL]} />
            <View style={[styles.corner, styles.cornerTR]} />
            <View style={[styles.corner, styles.cornerBL]} />
            <View style={[styles.corner, styles.cornerBR]} />

            <Animated.View
              style={[
                styles.laserLine,
                { transform: [{ translateY: scanLineAnim }] },
              ]}
            />
          </View>
          <View style={styles.viewfinderHintWrap}>
            <Text style={styles.viewfinderHint}>
              Inquadra il codice a barre nella cornice
            </Text>
          </View>

          {isQuerying && (
            <View style={styles.queryingBox}>
              <ActivityIndicator color={colors.primary} size="small" />
              <Text style={styles.queryingText}>Ricerca prodotto in corso…</Text>
            </View>
          )}

          {errorStatus && (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{errorStatus}</Text>
            </View>
          )}
        </View>
      )}

      {/* Scheda Prodotto Scansionato */}
      {scannedProduct && (
        <View style={styles.productCard}>
          <View style={styles.productHeader}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={styles.productCode}>EAN {scannedProduct.code}</Text>
              <Text style={styles.productName} numberOfLines={2}>
                {scannedProduct.name}
              </Text>
              {scannedProduct.brand ? (
                <Text style={styles.productBrand}>{scannedProduct.brand}</Text>
              ) : null}
            </View>
            <TouchableOpacity
              style={styles.btnRescan}
              onPress={() => {
                scanLockRef.current = false;
                setScannedProduct(null);
                setIsScanning(true);
              }}
              activeOpacity={0.8}
            >
              <Text style={styles.btnRescanText}>Scansiona altro</Text>
            </TouchableOpacity>
          </View>

          {/* Valori nutrizionali dinamici */}
          <View style={styles.macroGrid}>
            <View style={styles.macroItem}>
              <Text style={styles.macroLabel}>Calorie</Text>
              <Text style={[styles.macroVal, { color: colors.text }]}>
                {Math.round(scannedProduct.calories * factor)} kcal
              </Text>
            </View>
            <View style={styles.macroItem}>
              <Text style={styles.macroLabel}>Proteine</Text>
              <Text style={[styles.macroVal, { color: colors.primary }]}>
                {(scannedProduct.proteins * factor).toFixed(1)} g
              </Text>
            </View>
            <View style={styles.macroItem}>
              <Text style={styles.macroLabel}>Carboidrati</Text>
              <Text style={[styles.macroVal, { color: colors.secondary }]}>
                {(scannedProduct.carbs * factor).toFixed(1)} g
              </Text>
            </View>
            <View style={styles.macroItem}>
              <Text style={styles.macroLabel}>Grassi</Text>
              <Text style={[styles.macroVal, { color: colors.tertiary }]}>
                {(scannedProduct.fats * factor).toFixed(1)} g
              </Text>
            </View>
          </View>

          {/* Quantità in grammi */}
          <View style={styles.inputRow}>
            <Text style={styles.inputLabel}>Quantità (grammi)</Text>
            <TextInput
              style={styles.gramInput}
              keyboardType="numeric"
              value={quantityG}
              onChangeText={setQuantityG}
              selectTextOnFocus
              placeholderTextColor={colors.textDim}
            />
          </View>

          {/* Scelta Pasto */}
          <View style={styles.mealTypeRow}>
            {(['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'] as const).map((m) => (
              <TouchableOpacity
                key={m}
                style={[styles.mealBtn, mealType === m && styles.mealBtnActive]}
                onPress={() => setMealType(m)}
                activeOpacity={0.8}
              >
                <Text style={[styles.mealBtnText, mealType === m && styles.mealBtnTextActive]}>
                  {m === 'BREAKFAST'
                    ? 'Colazione'
                    : m === 'LUNCH'
                    ? 'Pranzo'
                    : m === 'DINNER'
                    ? 'Cena'
                    : 'Spuntino'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Salva nel diario */}
          <TouchableOpacity
            style={[styles.btnCommit, isCommitting && styles.btnCommitDisabled]}
            disabled={isCommitting}
            onPress={handleCommitLog}
            activeOpacity={0.85}
          >
            {isCommitting ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <Text style={styles.btnCommitText}>Aggiungi al diario</Text>
            )}
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    overlayContainer: {
      ...StyleSheet.absoluteFill,
      backgroundColor: '#0F1211',
      zIndex: 9999,
    },
    permissionContainer: {
      ...StyleSheet.absoluteFill,
      backgroundColor: colors.background,
      justifyContent: 'center',
      alignItems: 'center',
      padding: 24,
      zIndex: 9999,
    },
    permissionTitle: {
      color: colors.text,
      fontSize: 21,
      fontWeight: '700',
      marginBottom: 10,
      textAlign: 'center',
    },
    permissionDesc: {
      color: colors.textMuted,
      fontSize: 14,
      textAlign: 'center',
      marginBottom: 24,
      lineHeight: 21,
    },
    btnPrimary: {
      backgroundColor: colors.primary,
      paddingVertical: 14,
      paddingHorizontal: 24,
      borderRadius: 16,
      marginBottom: 12,
      width: '100%',
      alignItems: 'center',
    },
    btnPrimaryText: {
      color: colors.onPrimary,
      fontWeight: '700',
      fontSize: 15,
    },
    btnSecondary: {
      paddingVertical: 13,
      paddingHorizontal: 24,
      borderRadius: 16,
      width: '100%',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    btnSecondaryText: {
      color: colors.textMuted,
      fontSize: 14,
      fontWeight: '600',
    },
    topBar: {
      position: 'absolute',
      top: 52,
      left: 18,
      right: 18,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      zIndex: 10,
    },
    topStatus: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: 'rgba(15, 18, 17, 0.75)',
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: 'rgba(238, 242, 239, 0.16)',
    },
    pulseDot: {
      width: 7,
      height: 7,
      borderRadius: 3.5,
      backgroundColor: colors.primary,
      marginRight: 8,
    },
    topStatusText: {
      color: '#EEF2EF',
      fontSize: 13,
      fontWeight: '600',
    },
    btnClose: {
      backgroundColor: 'rgba(15, 18, 17, 0.75)',
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: 'rgba(238, 242, 239, 0.16)',
    },
    btnCloseText: {
      color: '#EEF2EF',
      fontSize: 13,
      fontWeight: '600',
    },
    viewfinderCenter: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: 24,
    },
    viewfinderFrame: {
      width: SCAN_AREA_SIZE,
      height: SCAN_AREA_SIZE,
      position: 'relative',
      backgroundColor: 'rgba(15, 18, 17, 0.2)',
      borderRadius: 20,
      overflow: 'hidden',
    },
    corner: {
      position: 'absolute',
      width: 28,
      height: 28,
      borderColor: colors.primary,
    },
    cornerTL: {
      top: 0,
      left: 0,
      borderTopWidth: 3.5,
      borderLeftWidth: 3.5,
      borderTopLeftRadius: 16,
    },
    cornerTR: {
      top: 0,
      right: 0,
      borderTopWidth: 3.5,
      borderRightWidth: 3.5,
      borderTopRightRadius: 16,
    },
    cornerBL: {
      bottom: 0,
      left: 0,
      borderBottomWidth: 3.5,
      borderLeftWidth: 3.5,
      borderBottomLeftRadius: 16,
    },
    cornerBR: {
      bottom: 0,
      right: 0,
      borderBottomWidth: 3.5,
      borderRightWidth: 3.5,
      borderBottomRightRadius: 16,
    },
    laserLine: {
      position: 'absolute',
      left: 6,
      right: 6,
      height: 2,
      borderRadius: 1,
      backgroundColor: colors.primary,
      shadowColor: colors.primary,
      shadowOffset: { width: 0, height: 0 },
      shadowOpacity: 0.75,
      shadowRadius: 6,
      elevation: 4,
    },
    viewfinderHintWrap: {
      marginTop: 22,
      backgroundColor: 'rgba(15, 18, 17, 0.75)',
      paddingHorizontal: 16,
      paddingVertical: 8,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: 'rgba(238, 242, 239, 0.14)',
    },
    viewfinderHint: {
      color: '#EEF2EF',
      fontSize: 13,
      fontWeight: '500',
    },
    queryingBox: {
      marginTop: 16,
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.card,
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: 999,
      gap: 8,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    queryingText: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '600',
    },
    errorBox: {
      marginTop: 16,
      backgroundColor: colors.dangerSoft,
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.danger,
    },
    errorText: {
      color: colors.danger,
      fontSize: 13,
      fontWeight: '600',
      textAlign: 'center',
    },
    productCard: {
      position: 'absolute',
      bottom: 0,
      left: 0,
      right: 0,
      backgroundColor: colors.card,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      padding: 22,
      paddingBottom: 28,
      borderTopWidth: 1,
      borderColor: colors.cardBorder,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: -4 },
      shadowOpacity: colors.isDark ? 0.45 : 0.9,
      shadowRadius: 14,
      elevation: 16,
    },
    productHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      marginBottom: 16,
    },
    productCode: {
      color: colors.textDim,
      fontSize: 11,
      fontWeight: '600',
      marginBottom: 3,
      fontVariant: ['tabular-nums'],
    },
    productName: {
      color: colors.text,
      fontSize: 18,
      fontWeight: '700',
    },
    productBrand: {
      color: colors.primary,
      fontSize: 13,
      fontWeight: '600',
      marginTop: 2,
    },
    btnRescan: {
      paddingHorizontal: 12,
      paddingVertical: 7,
      backgroundColor: colors.surface,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    btnRescanText: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
    },
    macroGrid: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 16,
      padding: 12,
      marginBottom: 16,
    },
    macroItem: {
      alignItems: 'center',
      flex: 1,
    },
    macroLabel: {
      fontSize: 11,
      color: colors.textMuted,
      fontWeight: '600',
      marginBottom: 3,
    },
    macroVal: {
      fontSize: 14,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    inputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 16,
    },
    inputLabel: {
      color: colors.textMuted,
      fontSize: 14,
      fontWeight: '600',
    },
    gramInput: {
      backgroundColor: colors.surface,
      color: colors.text,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 9,
      width: 96,
      textAlign: 'center',
      fontWeight: '700',
      fontSize: 16,
      fontVariant: ['tabular-nums'],
    },
    mealTypeRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginBottom: 18,
      gap: 7,
    },
    mealBtn: {
      flex: 1,
      paddingVertical: 9,
      backgroundColor: colors.surface,
      borderRadius: 999,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    mealBtnActive: {
      borderColor: colors.primary,
      backgroundColor: colors.primarySoft,
    },
    mealBtnText: {
      fontSize: 12,
      color: colors.textMuted,
      fontWeight: '600',
    },
    mealBtnTextActive: {
      color: colors.primary,
      fontWeight: '700',
    },
    btnCommit: {
      backgroundColor: colors.primary,
      paddingVertical: 15,
      borderRadius: 16,
      alignItems: 'center',
    },
    btnCommitDisabled: {
      opacity: 0.6,
    },
    btnCommitText: {
      color: colors.onPrimary,
      fontSize: 15,
      fontWeight: '700',
    },
  });

