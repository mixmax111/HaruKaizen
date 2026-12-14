import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  TextInput,
  Modal,
  Animated,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Image } from 'expo-image';
import Slider from '@react-native-community/slider';
import * as FileSystem from 'expo-file-system/legacy';
import Svg, { Path } from 'react-native-svg';
import { hapticFeedback } from '../utils/haptics';
import { BaselineSilhouetteGuide } from './BaselineSilhouetteGuide';
import { ThemeColors, useThemeColors } from '../stores/themeStore';
import { RefreshIcon, ScaleIcon } from './ZenIcons';
import { getAccessToken } from '../services/api';

// Cast per compatibilità typings React 18 e ReactNode in React Native
const GhostSlider: any = Slider;

export interface GhostingCameraProps {
  previousPhotoUri?: string | null;
  previousPhotoHeaders?: Record<string, string>;
  category: 'FRONT' | 'SIDE' | 'BACK';
  onPhotoCaptured: (persistentUri: string, weightKg?: number) => void;
  onClose: () => void;
}

const CATEGORY_LABELS: Record<'FRONT' | 'SIDE' | 'BACK', string> = {
  FRONT: 'Frontale',
  SIDE: 'Laterale',
  BACK: 'Posteriore',
};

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

export const GhostingCamera: React.FC<GhostingCameraProps> = ({
  previousPhotoUri,
  previousPhotoHeaders,
  category,
  onPhotoCaptured,
  onClose,
}) => {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [permission, requestPermission] = useCameraPermissions();
  const [ghostOpacity, setGhostOpacity] = useState<number>(0.35);
  const [facing, setFacing] = useState<'front' | 'back'>('back');
  const [isCapturing, setIsCapturing] = useState<boolean>(false);
  const [fetchedAuthHeaders, setFetchedAuthHeaders] = useState<Record<string, string> | undefined>(
    undefined,
  );
  const cameraRef = useRef<CameraView>(null);

  // Auto-Fade Slider: opacità dello slider che si riduce al 30% dopo 2s di inattività
  const [sliderFadeAnim] = useState(() => new Animated.Value(1));
  const fadeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Tooltip educativo temporaneo (scompare dopo 3.5 secondi)
  const [showGuideTooltip, setShowGuideTooltip] = useState<boolean>(!previousPhotoUri);

  // Modale inserimento peso corporeo opzionale post-scatto
  const [capturedTempUri, setCapturedTempUri] = useState<string | null>(null);
  const [weightInput, setWeightInput] = useState<string>('');
  const [isWeightModalVisible, setIsWeightModalVisible] = useState<boolean>(false);

  const authHeaders = useMemo(() => {
    if (previousPhotoHeaders) return previousPhotoHeaders;
    if (previousPhotoUri && /^https?:\/\//i.test(previousPhotoUri)) {
      return fetchedAuthHeaders;
    }
    return undefined;
  }, [previousPhotoHeaders, previousPhotoUri, fetchedAuthHeaders]);

  useEffect(() => {
    let active = true;
    if (previousPhotoHeaders || !previousPhotoUri || !/^https?:\/\//i.test(previousPhotoUri)) {
      return;
    }
    getAccessToken()
      .then((tok) => {
        if (active && tok) {
          setFetchedAuthHeaders({ Authorization: `Bearer ${tok}` });
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [previousPhotoUri, previousPhotoHeaders]);

  useEffect(() => {
    if (showGuideTooltip) {
      const t = setTimeout(() => setShowGuideTooltip(false), 3500);
      return () => clearTimeout(t);
    }
  }, [showGuideTooltip]);

  const resetSliderFadeTimer = useCallback(() => {
    Animated.timing(sliderFadeAnim, {
      toValue: 1,
      duration: 150,
      useNativeDriver: true,
    }).start();

    if (fadeTimeoutRef.current) {
      clearTimeout(fadeTimeoutRef.current);
    }

    // Dopo 2 secondi di inattività riduci l'opacità al 30% per non coprire piedi e gambe
    fadeTimeoutRef.current = setTimeout(() => {
      Animated.timing(sliderFadeAnim, {
        toValue: 0.3,
        duration: 400,
        useNativeDriver: true,
      }).start();
    }, 2000);
  }, [sliderFadeAnim]);

  useEffect(() => {
    resetSliderFadeTimer();
    return () => {
      if (fadeTimeoutRef.current) clearTimeout(fadeTimeoutRef.current);
    };
  }, [resetSliderFadeTimer]);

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
          Per scattare le foto comparative dei tuoi progressi è necessario consentire l&apos;accesso alla fotocamera.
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

  const handleCapture = async () => {
    if (!cameraRef.current || isCapturing) return;

    try {
      setIsCapturing(true);
      await hapticFeedback.medium();

      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.85,
        skipProcessing: false,
      });

      if (!photo || !photo.uri) {
        throw new Error('Nessun file immagine restituito dalla fotocamera');
      }

      // REGOLA: Salva fisicamente sul FileSystem nella cartella documentDirectory (progress_photos/)
      // Non usiamo MAI Base64 per evitare memory leak e crash
      const targetDir = `${FileSystem.documentDirectory}progress_photos/`;
      const dirInfo = await FileSystem.getInfoAsync(targetDir);
      if (!dirInfo.exists) {
        await FileSystem.makeDirectoryAsync(targetDir, { intermediates: true });
      }

      const fileName = `progress_${category.toLowerCase()}_${Date.now()}.jpg`;
      const persistentUri = `${targetDir}${fileName}`;

      await FileSystem.copyAsync({
        from: photo.uri,
        to: persistentUri,
      });

      await hapticFeedback.success();
      setCapturedTempUri(persistentUri);
      setIsWeightModalVisible(true);
    } catch (err) {
      console.error('Errore durante lo scatto:', err);
      Alert.alert('Errore scatto', 'Impossibile completare lo scatto della foto.');
    } finally {
      setIsCapturing(false);
    }
  };

  const handleConfirmPhotoWithWeight = (skipWeight = false) => {
    if (!capturedTempUri) return;
    let finalWeight: number | undefined;
    if (!skipWeight) {
      const parsedWeight = parseFloat(weightInput.replace(',', '.'));
      finalWeight = !isNaN(parsedWeight) && parsedWeight > 0 ? parsedWeight : undefined;
    }

    setIsWeightModalVisible(false);
    onPhotoCaptured(capturedTempUri, finalWeight);
  };

  const toggleFacing = () => {
    hapticFeedback.light();
    setFacing((prev) => (prev === 'back' ? 'front' : 'back'));
  };

  return (
    <View style={styles.container}>
      <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing={facing}>
        {/* Layer 1: Ghosting Overlay con la foto precedente in cache su disco */}
        {previousPhotoUri ? (
          <View style={[StyleSheet.absoluteFill, { opacity: ghostOpacity }]} pointerEvents="none">
            <Image
              source={authHeaders ? { uri: previousPhotoUri, headers: authHeaders } : { uri: previousPhotoUri }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              cachePolicy="disk"
              transition={150}
            />
          </View>
        ) : (
          /* Layer 2: Se non ci sono foto storiche, proietta la sagoma geometrica SVG */
          <BaselineSilhouetteGuide />
        )}

        {/* Tooltip Educativo Baseline */}
        {showGuideTooltip && (
          <View style={styles.tooltipBox}>
            <Text style={styles.tooltipText}>
              Allinea spalle e bacino alla sagoma per creare il tuo riferimento iniziale
            </Text>
          </View>
        )}

        {/* Header HUD */}
        <View style={styles.topHud}>
          <TouchableOpacity style={styles.hudButton} onPress={onClose} activeOpacity={0.8}>
            <CloseIcon color="#EEF2EF" size={18} />
          </TouchableOpacity>

          <View style={styles.badgeCategory}>
            <Text style={styles.badgeText}>Posa · {CATEGORY_LABELS[category]}</Text>
          </View>

          <TouchableOpacity style={styles.hudButton} onPress={toggleFacing} activeOpacity={0.8}>
            <RefreshIcon color="#EEF2EF" size={18} />
          </TouchableOpacity>
        </View>

        {/* Slider Trasparenza Ghosting Orizzontale in Basso con Auto-Fade a 2s */}
        {previousPhotoUri && (
          <Animated.View style={[styles.sliderContainer, { opacity: sliderFadeAnim }]}>
            <Text style={styles.sliderLabel}>
              Trasparenza guida: {Math.round(ghostOpacity * 100)}%
            </Text>
            <GhostSlider
              style={styles.slider}
              minimumValue={0}
              maximumValue={1}
              value={ghostOpacity}
              onValueChange={(val: number) => {
                resetSliderFadeTimer();
                setGhostOpacity(val);
              }}
              onSlidingStart={resetSliderFadeTimer}
              onSlidingComplete={resetSliderFadeTimer}
              minimumTrackTintColor={colors.primary}
              maximumTrackTintColor="rgba(238, 242, 239, 0.28)"
              thumbTintColor={colors.primary}
            />
          </Animated.View>
        )}

        {/* Footer con pulsante di scatto */}
        <View style={styles.bottomHud}>
          <TouchableOpacity
            style={[styles.captureButton, isCapturing && styles.captureButtonDisabled]}
            onPress={handleCapture}
            disabled={isCapturing}
            activeOpacity={0.85}
          >
            {isCapturing ? (
              <ActivityIndicator color={colors.primary} />
            ) : (
              <View style={styles.captureInnerCircle} />
            )}
          </TouchableOpacity>
        </View>
      </CameraView>

      {/* Modal Inserimento Peso Corporeo Post-Scatto */}
      <Modal visible={isWeightModalVisible} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.weightModalBox}>
            <View style={styles.modalTitleRow}>
              <ScaleIcon size={20} color={colors.primary} />
              <Text style={styles.modalTitle}>Peso corporeo (opzionale)</Text>
            </View>
            <Text style={styles.modalDesc}>
              Associa il peso di oggi a questo scatto per seguire l&apos;andamento nel tempo.
            </Text>

            <TextInput
              style={styles.weightInput}
              keyboardType="decimal-pad"
              value={weightInput}
              onChangeText={setWeightInput}
              placeholder="Es. 78.5 kg"
              placeholderTextColor={colors.textDim}
              autoFocus
            />

            <View style={styles.modalButtonsRow}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnSkip]}
                onPress={() => {
                  setWeightInput('');
                  handleConfirmPhotoWithWeight(true);
                }}
                activeOpacity={0.8}
              >
                <Text style={styles.modalBtnSkipText}>Salta peso</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnConfirm]}
                onPress={() => handleConfirmPhotoWithWeight(false)}
                activeOpacity={0.85}
              >
                <Text style={styles.modalBtnConfirmText}>Salva foto</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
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
    tooltipBox: {
      position: 'absolute',
      top: 112,
      left: 24,
      right: 24,
      backgroundColor: 'rgba(15, 18, 17, 0.78)',
      borderRadius: 16,
      paddingHorizontal: 14,
      paddingVertical: 10,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: 'rgba(115, 168, 142, 0.45)',
      zIndex: 10,
    },
    tooltipText: {
      color: '#EEF2EF',
      fontSize: 12,
      fontWeight: '600',
      textAlign: 'center',
      lineHeight: 17,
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
    badgeCategory: {
      backgroundColor: 'rgba(79, 122, 101, 0.88)',
      paddingHorizontal: 16,
      paddingVertical: 8,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: 'rgba(238, 242, 239, 0.2)',
    },
    badgeText: {
      color: '#FFFFFF',
      fontSize: 13,
      fontWeight: '700',
    },
    sliderContainer: {
      position: 'absolute',
      bottom: 118,
      left: 24,
      right: 24,
      backgroundColor: 'rgba(15, 18, 17, 0.78)',
      borderRadius: 18,
      paddingHorizontal: 14,
      paddingVertical: 10,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: 'rgba(238, 242, 239, 0.14)',
    },
    sliderLabel: {
      color: '#EEF2EF',
      fontSize: 12,
      fontWeight: '600',
      marginBottom: 2,
      fontVariant: ['tabular-nums'],
    },
    slider: {
      width: '100%',
      height: 30,
    },
    bottomHud: {
      position: 'absolute',
      bottom: 28,
      left: 0,
      right: 0,
      alignItems: 'center',
      justifyContent: 'center',
    },
    captureButton: {
      width: 76,
      height: 76,
      borderRadius: 38,
      borderWidth: 4,
      borderColor: '#EEF2EF',
      backgroundColor: 'rgba(15, 18, 17, 0.25)',
      justifyContent: 'center',
      alignItems: 'center',
    },
    captureButtonDisabled: {
      opacity: 0.5,
    },
    captureInnerCircle: {
      width: 60,
      height: 60,
      borderRadius: 30,
      backgroundColor: '#EEF2EF',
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
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(15, 20, 18, 0.55)',
      justifyContent: 'center',
      padding: 24,
    },
    weightModalBox: {
      backgroundColor: colors.card,
      borderRadius: 24,
      padding: 22,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: colors.isDark ? 0.35 : 0.9,
      shadowRadius: 16,
      elevation: 6,
    },
    modalTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 6,
    },
    modalTitle: {
      color: colors.text,
      fontSize: 18,
      fontWeight: '700',
    },
    modalDesc: {
      color: colors.textMuted,
      fontSize: 13,
      lineHeight: 19,
      marginBottom: 16,
    },
    weightInput: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      color: colors.text,
      fontSize: 22,
      fontWeight: '700',
      borderRadius: 14,
      paddingHorizontal: 16,
      paddingVertical: 12,
      marginBottom: 20,
      textAlign: 'center',
      fontVariant: ['tabular-nums'],
    },
    modalButtonsRow: {
      flexDirection: 'row',
      gap: 12,
    },
    modalBtn: {
      flex: 1,
      paddingVertical: 14,
      borderRadius: 16,
      alignItems: 'center',
    },
    modalBtnSkip: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    modalBtnSkipText: {
      color: colors.textMuted,
      fontWeight: '600',
      fontSize: 14,
    },
    modalBtnConfirm: {
      backgroundColor: colors.primary,
    },
    modalBtnConfirmText: {
      color: colors.onPrimary,
      fontWeight: '700',
      fontSize: 14,
    },
  });

