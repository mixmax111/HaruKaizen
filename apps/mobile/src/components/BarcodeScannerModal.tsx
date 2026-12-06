import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { CameraView, useCameraPermissions, BarcodeScanningResult } from 'expo-camera';
import Svg, { Path } from 'react-native-svg';
import { apiClient } from '../services/api';
import { isDatabaseInitialized } from '../db/client';
import { findFoodByBarcode, upsertFoodItem } from '../db/repositories/foodRepository';
import { useAuthStore } from '../stores/authStore';
import { hapticFeedback } from '../utils/haptics';
import { ThemeColors, useThemeColors } from '../stores/themeStore';
import { fetchProductByBarcodeDirect } from '../services/openFoodFactsDirect';

export interface ScannedFoodResult {
  id?: string;
  code: string;
  name: string;
  brand?: string;
  calories: number;
  proteins: number;
  carbs: number;
  fats: number;
  fiberPer100g?: number;
  source?: string;
  externalId?: string;
}

interface BarcodeScannerProps {
  onFoodFound: (food: ScannedFoodResult) => void;
  onClose: () => void;
}

function CloseIcon({ color, size = 18 }: { color: string; size?: number }) {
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

export const BarcodeScannerModal: React.FC<BarcodeScannerProps> = ({
  onFoodFound,
  onClose,
}) => {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [permission, requestPermission] = useCameraPermissions();
  // LOCK sincrono anti "machine-gun": impedisce chiamate multiple simultanee finché il codice non è processato
  const scanLockRef = useRef<boolean>(false);
  const isMountedRef = useRef<boolean>(true);
  const [isScanning, setIsScanning] = useState<boolean>(true);
  const [isLoadingFood, setIsLoadingFood] = useState<boolean>(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  if (!permission) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={styles.centerContainer}>
        <Text style={styles.permissionTitle}>Accesso alla fotocamera</Text>
        <Text style={styles.permissionDesc}>
          Per scansionare i codici a barre alimentari (EAN-13) è necessario consentire l&apos;accesso alla fotocamera.
        </Text>
        <TouchableOpacity style={styles.btnAction} onPress={requestPermission} activeOpacity={0.85}>
          <Text style={styles.btnActionText}>Consenti fotocamera</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.btnAction, styles.btnCancel]} onPress={onClose} activeOpacity={0.8}>
          <Text style={styles.btnCancelText}>Chiudi</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const handleBarcodeScanned = async (result: BarcodeScanningResult) => {
    // Se lo scanner è bloccato (lock attivo) o sta già effettuando una richiesta di rete, ignora l'evento
    if (scanLockRef.current || !isScanning || isLoadingFood) return;

    // 1. Lock sincrono immediato dello scanner
    scanLockRef.current = true;
    setIsScanning(false);
    setIsLoadingFood(true);

    // 2. Feedback aptico di successo scansione
    await hapticFeedback.success();
    if (!isMountedRef.current) return;

    const rawBarcode = result.data;

    try {
      // 2b. Ricerca immediata nel catalogo locale SQLite (funziona 100% offline/standalone)
      if (isDatabaseInitialized()) {
        const cached = findFoodByBarcode(rawBarcode);
        if (cached) {
          onFoodFound({
            id: cached.id,
            code: cached.barcode || rawBarcode,
            name: cached.name,
            brand: cached.brand || '',
            calories: cached.calories100g,
            proteins: cached.protein100g,
            carbs: cached.carbs100g,
            fats: cached.fat100g,
            fiberPer100g: cached.fiber100g ?? undefined,
            source: cached.source,
            externalId: cached.externalId || rawBarcode,
          });
          return;
        }
      }

      // 3. Query diretta a Open Food Facts dal dispositivo mobile (zero traffico proxy sul backend)
      const directFood = await fetchProductByBarcodeDirect(rawBarcode);
      if (!isMountedRef.current) return;

      if (directFood) {
        let localId: string | undefined;
        if (isDatabaseInitialized()) {
          try {
            const cid = `off_${directFood.externalId || directFood.barcode || rawBarcode}`;
            const savedLocal = upsertFoodItem({
              id: cid,
              clientSideId: cid,
              name: directFood.name,
              brand: directFood.brand ?? null,
              barcode: directFood.barcode || rawBarcode,
              calories100g: directFood.kcalPer100g,
              protein100g: directFood.proteinPer100g,
              carbs100g: directFood.carbsPer100g,
              fat100g: directFood.fatPer100g,
              fiber100g: directFood.fiberPer100g ?? null,
              source: directFood.source || 'OPEN_FOOD_FACTS',
              externalId: directFood.externalId || rawBarcode,
              syncStatus:
                useAuthStore.getState().appMode === 'STANDALONE' ? 'LOCAL_ONLY' : 'PENDING',
            });
            localId = savedLocal.id;
          } catch {
            // Non-fatal
          }
        }
        onFoodFound({
          id: localId,
          code: directFood.barcode || rawBarcode,
          name: directFood.name,
          brand: directFood.brand || '',
          calories: directFood.kcalPer100g,
          proteins: directFood.proteinPer100g,
          carbs: directFood.carbsPer100g,
          fats: directFood.fatPer100g,
          fiberPer100g: directFood.fiberPer100g,
          source: directFood.source,
          externalId: directFood.externalId || rawBarcode,
        });
        return;
      }

      // 4. Fallback all'endpoint HaruKaizen backend solo se collegato a un server Docker
      if (useAuthStore.getState().appMode !== 'CLOUD_PAIRED') {
        throw new Error('Prodotto non presente nel catalogo locale o su Open Food Facts.');
      }

      const res = await apiClient.get(`/nutrition/food/barcode/${encodeURIComponent(rawBarcode)}`);
      if (!isMountedRef.current) return;
      const data = res.data?.data || res.data;

      const parsedFood: ScannedFoodResult = {
        id: data.id,
        code: rawBarcode,
        name: data.name || data.product_name || 'Alimento scansionato',
        brand: data.brand || data.brands || '',
        calories: Number(data.kcalPer100g ?? data.calories100g ?? data.calories ?? data.nutriments?.energy_kcal ?? 0),
        proteins: Number(data.proteinPer100g ?? data.protein100g ?? data.proteins ?? data.nutriments?.proteins ?? 0),
        carbs: Number(data.carbsPer100g ?? data.carbs100g ?? data.carbs ?? data.nutriments?.carbohydrates ?? 0),
        fats: Number(data.fatPer100g ?? data.fat100g ?? data.fats ?? data.nutriments?.fat ?? 0),
        fiberPer100g:
          data.fiberPer100g !== undefined || data.fiber100g !== undefined
            ? Number(data.fiberPer100g ?? data.fiber100g)
            : undefined,
        source: data.source,
        externalId: data.externalId || data.barcode || rawBarcode,
      };

      onFoodFound(parsedFood);
    } catch (err: unknown) {
      if (!isMountedRef.current) return;
      const errorMsg = err instanceof Error ? err.message : 'Impossibile recuperare il prodotto';
      Alert.alert(
        'Prodotto non trovato',
        errorMsg,
        [
          {
            text: 'Riprova',
            onPress: () => {
              // Riapre il lock per una nuova scansione
              scanLockRef.current = false;
              setIsScanning(true);
              setIsLoadingFood(false);
            },
          },
          {
            text: 'Annulla',
            style: 'cancel',
            onPress: onClose,
          },
        ]
      );
    } finally {
      if (isMountedRef.current) {
        setIsLoadingFood(false);
      }
    }
  };

  return (
    <View style={styles.container}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{
          barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e'],
        }}
        onBarcodeScanned={isScanning && !isLoadingFood ? handleBarcodeScanned : undefined}
      >
        {/* Top Bar */}
        <View style={styles.topHud}>
          <TouchableOpacity style={styles.hudButton} onPress={onClose} activeOpacity={0.8}>
            <CloseIcon color="#EEF2EF" size={18} />
          </TouchableOpacity>
          <View style={styles.titlePill}>
            <Text style={styles.title}>Scansiona codice a barre</Text>
          </View>
          <View style={{ width: 44 }} />
        </View>

        {/* Mirino Scanner */}
        <View style={styles.scannerOverlay}>
          <View style={styles.scannerReticle}>
            <View style={[styles.corner, styles.cornerTopLeft]} />
            <View style={[styles.corner, styles.cornerTopRight]} />
            <View style={[styles.corner, styles.cornerBottomLeft]} />
            <View style={[styles.corner, styles.cornerBottomRight]} />

            {isLoadingFood && (
              <View style={styles.loadingBox}>
                <ActivityIndicator size="large" color={colors.primary} />
                <Text style={styles.loadingText}>Ricerca alimento…</Text>
              </View>
            )}
          </View>
          <View style={styles.hintPill}>
            <Text style={styles.hintText}>Inquadra il codice EAN-13 sulla confezione</Text>
          </View>
        </View>
      </CameraView>
    </View>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: '#0F1211',
    },
    centerContainer: {
      flex: 1,
      backgroundColor: colors.background,
      justifyContent: 'center',
      alignItems: 'center',
      padding: 24,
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
      lineHeight: 21,
      marginBottom: 24,
    },
    topHud: {
      position: 'absolute',
      top: 52,
      left: 20,
      right: 20,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      zIndex: 10,
    },
    hudButton: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: 'rgba(15, 18, 17, 0.72)',
      borderWidth: 1,
      borderColor: 'rgba(238, 242, 239, 0.16)',
      justifyContent: 'center',
      alignItems: 'center',
    },
    titlePill: {
      backgroundColor: 'rgba(15, 18, 17, 0.72)',
      borderWidth: 1,
      borderColor: 'rgba(238, 242, 239, 0.16)',
      paddingHorizontal: 16,
      paddingVertical: 9,
      borderRadius: 999,
    },
    title: {
      color: '#EEF2EF',
      fontSize: 14,
      fontWeight: '600',
    },
    scannerOverlay: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
    },
    scannerReticle: {
      width: 280,
      height: 200,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: 'rgba(238, 242, 239, 0.2)',
      justifyContent: 'center',
      alignItems: 'center',
      position: 'relative',
      backgroundColor: 'rgba(15, 18, 17, 0.18)',
    },
    corner: {
      position: 'absolute',
      width: 26,
      height: 26,
      borderColor: colors.primary,
    },
    cornerTopLeft: {
      top: -2,
      left: -2,
      borderTopWidth: 3.5,
      borderLeftWidth: 3.5,
      borderTopLeftRadius: 12,
    },
    cornerTopRight: {
      top: -2,
      right: -2,
      borderTopWidth: 3.5,
      borderRightWidth: 3.5,
      borderTopRightRadius: 12,
    },
    cornerBottomLeft: {
      bottom: -2,
      left: -2,
      borderBottomWidth: 3.5,
      borderLeftWidth: 3.5,
      borderBottomLeftRadius: 12,
    },
    cornerBottomRight: {
      bottom: -2,
      right: -2,
      borderBottomWidth: 3.5,
      borderRightWidth: 3.5,
      borderBottomRightRadius: 12,
    },
    loadingBox: {
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 20,
      paddingVertical: 16,
      borderRadius: 18,
      alignItems: 'center',
      gap: 10,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.35,
      shadowRadius: 12,
      elevation: 6,
    },
    loadingText: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '600',
    },
    hintPill: {
      backgroundColor: 'rgba(15, 18, 17, 0.72)',
      borderWidth: 1,
      borderColor: 'rgba(238, 242, 239, 0.14)',
      paddingHorizontal: 16,
      paddingVertical: 8,
      borderRadius: 999,
      marginTop: 22,
    },
    hintText: {
      color: '#EEF2EF',
      fontSize: 13,
      fontWeight: '500',
    },
    btnAction: {
      backgroundColor: colors.primary,
      paddingVertical: 14,
      paddingHorizontal: 24,
      borderRadius: 16,
      marginBottom: 12,
      width: '100%',
      alignItems: 'center',
    },
    btnActionText: {
      color: colors.onPrimary,
      fontWeight: '700',
      fontSize: 15,
    },
    btnCancel: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    btnCancelText: {
      color: colors.textMuted,
      fontWeight: '600',
      fontSize: 15,
    },
  });

