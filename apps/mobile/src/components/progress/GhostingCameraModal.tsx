import React, { useState, useRef, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Image } from 'expo-image';
import * as FileSystem from 'expo-file-system/legacy';
import * as Haptics from 'expo-haptics';
import { apiClient, getAccessToken } from '../../services/api';
import { hapticFeedback } from '../../utils/haptics';
import { useSyncStore } from '../../stores/syncStore';
import { ThemeColors, useThemeColors } from '../../stores/themeStore';
import { RefreshIcon } from '../ZenIcons';

interface GhostingCameraModalProps {
  isOpen: boolean;
  onClose: () => void;
  previousPhotoUrl?: string | null;
  category?: 'FRONT' | 'SIDE' | 'BACK';
  onPhotoUploaded?: (photo: {
    id: string;
    uri: string;
    category: 'FRONT' | 'SIDE' | 'BACK';
    weightKg?: number;
    date: string;
  }) => void;
}

const OPACITY_STEPS = [0, 0.25, 0.5, 0.75];

const CATEGORY_LABELS: Record<'FRONT' | 'SIDE' | 'BACK', string> = {
  FRONT: 'Frontale',
  SIDE: 'Laterale',
  BACK: 'Posteriore',
};

export function GhostingCameraModal({
  isOpen,
  onClose,
  previousPhotoUrl,
  category = 'FRONT',
  onPhotoUploaded,
}: GhostingCameraModalProps) {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [permission, requestPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<'back' | 'front'>('back');
  const [opacityIndex, setOpacityIndex] = useState(2); // default 50%
  const [isCapturing, setIsCapturing] = useState(false);
  const cameraRef = useRef<CameraView>(null);

  if (!isOpen) return null;

  if (!permission) {
    return (
      <View style={styles.fullscreenCenter}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={styles.permissionBox}>
        <Text style={styles.permissionTitle}>Accesso alla fotocamera</Text>
        <Text style={styles.permissionDesc}>
          Consenti l&apos;accesso alla fotocamera per sovrapporre la guida visiva della foto precedente.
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

  const currentOpacity = OPACITY_STEPS[opacityIndex];

  const handleToggleFacing = async () => {
    await hapticFeedback.light();
    setFacing((prev) => (prev === 'back' ? 'front' : 'back'));
  };

  const handleStepOpacity = async () => {
    await hapticFeedback.light();
    setOpacityIndex((prev) => (prev + 1) % OPACITY_STEPS.length);
  };

  const handleCapture = async () => {
    if (!cameraRef.current || isCapturing) return;

    setIsCapturing(true);
    await hapticFeedback.medium();

    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.85,
        skipProcessing: false,
      });

      if (!photo?.uri) {
        throw new Error('Nessun file generato dalla fotocamera.');
      }

      // Copia in memoria permanente locale dell'app
      const filename = `ghost_${category.toLowerCase()}_${Date.now()}.jpg`;
      const permanentUri = `${FileSystem.documentDirectory}${filename}`;
      await FileSystem.copyAsync({ from: photo.uri, to: permanentUri });

      const clientSideId = `photo_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
      const nowIso = new Date().toISOString();

      let uploadedSuccessfully = false;
      let shouldFallbackOffline = false;
      const token = await getAccessToken();

      if (token) {
        try {
          const formData = new FormData();
          formData.append('file', {
            uri: permanentUri,
            name: filename,
            type: 'image/jpeg',
          } as any);
          formData.append('category', category);
          formData.append('clientSyncId', clientSideId);
          formData.append('clientCapturedAt', nowIso);

          await apiClient.post('/media/progress', formData, {
            headers: {
              'Content-Type': 'multipart/form-data',
            },
            timeout: 30000,
          });
          uploadedSuccessfully = true;
        } catch (uploadErr: any) {
          const status = uploadErr?.response?.status;
          // Non trattare errori 4xx (validazione/auth) come offline: segnalali ed evita onPhotoUploaded
          if (status && status >= 400 && status < 500 && status !== 408 && status !== 429) {
            const msg =
              uploadErr?.response?.data?.message ||
              uploadErr?.response?.data?.error?.message ||
              `Upload rifiutato dal server (HTTP ${status}).`;
            throw new Error(msg);
          }
          shouldFallbackOffline = true;
        }
      } else {
        shouldFallbackOffline = true;
      }

      if (!uploadedSuccessfully && shouldFallbackOffline) {
        await useSyncStore.getState().addPendingMediaUpload({
          clientSyncId: clientSideId,
          clientCapturedAt: nowIso,
          localFileUri: permanentUri,
          category,
        });
      }

      try {
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } catch {}

      if (onPhotoUploaded) {
        onPhotoUploaded({
          id: clientSideId,
          uri: permanentUri,
          category,
          date: uploadedSuccessfully ? 'Oggi · Sincronizzata' : 'Oggi · In coda sync',
        });
      }

      onClose();
    } catch (err: any) {
      Alert.alert('Errore scatto', err.message || 'Impossibile catturare la fotografia.');
    } finally {
      setIsCapturing(false);
    }
  };

  return (
    <View style={styles.container}>
      {/* 1. Live Camera Feed */}
      <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing={facing} />

      {/* 2. Previous Photo Overlay (Ghost Layer) with pointerEvents="none" */}
      {previousPhotoUrl && currentOpacity > 0 ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <Image
            source={{ uri: previousPhotoUrl }}
            style={[StyleSheet.absoluteFill, { opacity: currentOpacity }]}
            contentFit="cover"
          />
        </View>
      ) : null}

      {/* 3. Barra superiore e cambio fotocamera */}
      <View style={styles.topBar}>
        <View style={styles.categoryBadge}>
          <View style={styles.pulseDot} />
          <Text style={styles.categoryText}>Guida posa · {CATEGORY_LABELS[category]}</Text>
        </View>

        <View style={styles.topControls}>
          <TouchableOpacity style={styles.btnIcon} onPress={handleToggleFacing} activeOpacity={0.8}>
            <RefreshIcon color="#EEF2EF" size={14} />
            <Text style={styles.btnIconText}>Gira</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.btnIconClose} onPress={onClose} activeOpacity={0.8}>
            <Text style={styles.btnIconCloseText}>Chiudi</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* 4. Controlli inferiori e trasparenza */}
      <View style={styles.bottomBar}>
        <View style={styles.opacityRow}>
          <Text style={styles.opacityLabel}>Trasparenza guida</Text>
          <TouchableOpacity style={styles.opacityPill} onPress={handleStepOpacity} activeOpacity={0.8}>
            <Text style={styles.opacityPillText}>
              {Math.round(currentOpacity * 100)}% · Cambia
            </Text>
          </TouchableOpacity>
        </View>

        {/* Pulsante scatto */}
        <View style={styles.shutterRow}>
          <TouchableOpacity
            style={[styles.shutterBtn, isCapturing && styles.shutterBtnDisabled]}
            disabled={isCapturing}
            onPress={handleCapture}
            activeOpacity={0.85}
          >
            {isCapturing ? (
              <ActivityIndicator color={colors.primary} />
            ) : (
              <View style={styles.shutterInner} />
            )}
          </TouchableOpacity>
        </View>

        <View style={styles.alignmentHintWrap}>
          <Text style={styles.alignmentHint}>
            Allinea spalle, torace e fianchi alla guida prima dello scatto
          </Text>
        </View>
      </View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      ...StyleSheet.absoluteFill,
      backgroundColor: '#0F1211',
      zIndex: 9999,
    },
    fullscreenCenter: {
      ...StyleSheet.absoluteFill,
      backgroundColor: '#0F1211',
      justifyContent: 'center',
      alignItems: 'center',
      zIndex: 9999,
    },
    permissionBox: {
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
      lineHeight: 21,
      marginBottom: 24,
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
      fontWeight: '600',
      fontSize: 14,
    },
    topBar: {
      position: 'absolute',
      top: 52,
      left: 18,
      right: 18,
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      zIndex: 20,
    },
    categoryBadge: {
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
    categoryText: {
      color: '#EEF2EF',
      fontSize: 12,
      fontWeight: '600',
    },
    topControls: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    btnIcon: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: 'rgba(15, 18, 17, 0.75)',
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: 'rgba(238, 242, 239, 0.16)',
    },
    btnIconText: {
      color: '#EEF2EF',
      fontSize: 12,
      fontWeight: '600',
    },
    btnIconClose: {
      backgroundColor: 'rgba(15, 18, 17, 0.75)',
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: 'rgba(238, 242, 239, 0.16)',
    },
    btnIconCloseText: {
      color: '#EEF2EF',
      fontSize: 12,
      fontWeight: '600',
    },
    bottomBar: {
      position: 'absolute',
      bottom: 28,
      left: 16,
      right: 16,
      alignItems: 'center',
      zIndex: 20,
    },
    opacityRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: 'rgba(15, 18, 17, 0.78)',
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: 'rgba(238, 242, 239, 0.16)',
      marginBottom: 18,
      gap: 10,
    },
    opacityLabel: {
      color: '#EEF2EF',
      fontSize: 12,
      fontWeight: '500',
    },
    opacityPill: {
      backgroundColor: colors.primary,
      paddingHorizontal: 11,
      paddingVertical: 5,
      borderRadius: 999,
    },
    opacityPillText: {
      color: colors.onPrimary,
      fontSize: 12,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    shutterRow: {
      marginBottom: 12,
    },
    shutterBtn: {
      width: 74,
      height: 74,
      borderRadius: 37,
      borderWidth: 4,
      borderColor: '#EEF2EF',
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: 'rgba(15, 18, 17, 0.25)',
    },
    shutterBtnDisabled: {
      opacity: 0.5,
    },
    shutterInner: {
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: '#EEF2EF',
    },
    alignmentHintWrap: {
      backgroundColor: 'rgba(15, 18, 17, 0.72)',
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: 'rgba(238, 242, 239, 0.14)',
    },
    alignmentHint: {
      color: '#EEF2EF',
      fontSize: 12,
      fontWeight: '500',
      textAlign: 'center',
    },
  });

