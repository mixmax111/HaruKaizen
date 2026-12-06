import React, { useCallback, useMemo, useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Image } from 'expo-image';
import { API_BASE_URL } from '../../src/config';
import { isDatabaseInitialized } from '../../src/db/client';
import {
  addMeasurement,
  getLatestMeasurement,
  listMeasurements,
  softDeleteMeasurement,
  type LocalMeasurementRecord,
} from '../../src/db/repositories/measurementRepository';
import {
  getLatestProgressMediaByCategory,
  listProgressMedia,
  softDeleteProgressMedia,
  type LocalProgressMediaRecord,
} from '../../src/db/repositories/progressMediaRepository';
import { GhostingCameraModal } from '../../src/components/progress/GhostingCameraModal';
import { CameraIcon, ScaleIcon } from '../../src/components/ZenIcons';
import { useAuthStore } from '../../src/stores/authStore';
import { apiClient } from '../../src/services/api';
import { useOfflineSyncStore } from '../../src/services/offlineSyncQueue';
import { ThemeColors, useThemeColors } from '../../src/stores/themeStore';
import { hapticFeedback } from '../../src/utils/haptics';

type PhotoCategory = 'FRONT' | 'SIDE' | 'BACK';

const CATEGORY_LABELS: Record<PhotoCategory, string> = {
  FRONT: 'Frontale',
  SIDE: 'Laterale',
  BACK: 'Posteriore',
};

function normalizeCategory(raw?: string | null): PhotoCategory {
  const upper = (raw || '').trim().toUpperCase();
  if (upper === 'SIDE') return 'SIDE';
  if (upper === 'BACK') return 'BACK';
  return 'FRONT';
}

function formatItalianDate(iso: string): string {
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('it-IT', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

function resolveMediaSource(
  item: LocalProgressMediaRecord,
  token: string | null,
): { uri: string; headers?: Record<string, string> } | null {
  if (item.localUri) {
    return { uri: item.localUri };
  }
  const serverId = item.serverMediaId || item.serverId;
  if (serverId) {
    return {
      uri: `${API_BASE_URL}/media/file/${serverId}`,
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    };
  }
  if (item.remoteMediaUrl) {
    const fullUri = item.remoteMediaUrl.startsWith('http')
      ? item.remoteMediaUrl
      : `${API_BASE_URL}${item.remoteMediaUrl.startsWith('/') ? '' : '/'}${item.remoteMediaUrl}`;
    return {
      uri: fullUri,
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    };
  }
  return null;
}

export default function ProgressScreen() {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const appMode = useAuthStore((s) => s.appMode);
  const token = useAuthStore((s) => s.token);
  const isStandalone = appMode === 'STANDALONE' || !token;

  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<PhotoCategory>('FRONT');
  const [latestGhostSource, setLatestGhostSource] = useState<{
    uri: string;
    headers?: Record<string, string>;
  } | null>(null);

  const [photosList, setPhotosList] = useState<LocalProgressMediaRecord[]>([]);
  const [measurements, setMeasurements] = useState<LocalMeasurementRecord[]>([]);
  const [weightInput, setWeightInput] = useState('');
  const [isSavingWeight, setIsSavingWeight] = useState(false);

  const loadLocalProgress = useCallback(() => {
    if (!isDatabaseInitialized()) return;
    setPhotosList(listProgressMedia(200));
    setMeasurements(listMeasurements(30));
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadLocalProgress();
    }, [loadLocalProgress]),
  );

  const handleOpenGhostCamera = (cat: PhotoCategory) => {
    setSelectedCategory(cat);
    if (isDatabaseInitialized()) {
      const latest = getLatestProgressMediaByCategory(cat);
      const src = latest ? resolveMediaSource(latest, token) : null;
      setLatestGhostSource(src);
    } else {
      setLatestGhostSource(null);
    }
    setIsCameraOpen(true);
  };

  const handleAddWeight = async () => {
    const parsed = Number(weightInput.trim().replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed < 25 || parsed > 350) {
      Alert.alert('Peso non valido', 'Inserisci un peso valido in kg (es. 74.2).');
      return;
    }

    if (!isDatabaseInitialized()) return;
    setIsSavingWeight(true);
    try {
      await hapticFeedback.medium();
      const created = addMeasurement({
        weightKg: parsed,
        recordedAt: new Date().toISOString(),
        syncStatus: isStandalone ? 'LOCAL_ONLY' : 'PENDING',
      });

      if (!isStandalone) {
        const cid = created.clientSideId || created.id;
        const payload = {
          clientSideId: cid,
          weightKg: created.weightKg,
          recordedAt: created.recordedAt,
          clientUpdatedAt: created.clientUpdatedAt || created.updatedAt,
        };
        try {
          await apiClient.post('/measurements', payload);
        } catch {
          await useOfflineSyncStore
            .getState()
            .enqueueMutation('CREATE_MEASUREMENT', payload, cid);
        }
      }

      setWeightInput('');
      await hapticFeedback.success();
      loadLocalProgress();
    } finally {
      setIsSavingWeight(false);
    }
  };

  const handleDeletePhoto = (item: LocalProgressMediaRecord) => {
    Alert.alert(
      'Elimina foto',
      'Vuoi rimuovere questo scatto dai tuoi progressi?',
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Elimina',
          style: 'destructive',
          onPress: async () => {
            softDeleteProgressMedia(item.id);
            if (!isStandalone && item.serverId) {
              try {
                await apiClient.delete(`/media/${item.serverId}`);
              } catch {
                await useOfflineSyncStore.getState().enqueueMutation(
                  'DELETE_RECORD',
                  {
                    entityType: 'PROGRESS_MEDIA',
                    serverId: item.serverId,
                    clientSideId: item.clientSideId || item.id,
                  },
                  `del-media-${item.id}`,
                );
              }
            }
            loadLocalProgress();
          },
        },
      ],
    );
  };

  const handleDeleteMeasurement = (m: LocalMeasurementRecord) => {
    Alert.alert(
      'Elimina pesata',
      `Rimuovere la pesata di ${m.weightKg} kg (${formatItalianDate(m.recordedAt)})?`,
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Elimina',
          style: 'destructive',
          onPress: async () => {
            softDeleteMeasurement(m.id);
            if (!isStandalone && m.serverId) {
              await useOfflineSyncStore.getState().enqueueMutation(
                'DELETE_RECORD',
                {
                  entityType: 'MEASUREMENT',
                  serverId: m.serverId,
                  clientSideId: m.clientSideId || m.id,
                },
                `del-meas-${m.id}`,
              );
            }
            loadLocalProgress();
          },
        },
      ],
    );
  };

  const latestWeight = measurements[0] ?? (isDatabaseInitialized() ? getLatestMeasurement() : null);

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {/* Header */}
        <View style={styles.header}>
          <Text style={styles.title}>Progressi visivi &amp; Peso</Text>
          <Text style={styles.subtitle}>
            Confronta l&apos;evoluzione nel tempo mantenendo la stessa posa con la guida trasparente
          </Text>
        </View>

        {/* Pesata rapida SQLite */}
        <View style={styles.weightCard}>
          <View style={styles.weightCardTop}>
            <View style={styles.weightTitleRow}>
              <ScaleIcon size={18} color={colors.primary} />
              <Text style={styles.weightCardTitle}>Peso corporeo</Text>
            </View>
            <Text style={styles.latestWeightPill}>
              {latestWeight ? `${latestWeight.weightKg} kg` : 'Nessun peso'}
            </Text>
          </View>

          <View style={styles.weightInputRow}>
            <TextInput
              value={weightInput}
              onChangeText={setWeightInput}
              placeholder="Es. 74.2"
              placeholderTextColor={colors.textDim}
              keyboardType="decimal-pad"
              style={styles.weightInput}
            />
            <TouchableOpacity
              style={[styles.weightSaveBtn, isSavingWeight && { opacity: 0.7 }]}
              onPress={handleAddWeight}
              disabled={isSavingWeight}
            >
              <Text style={styles.weightSaveBtnText}>Salva kg</Text>
            </TouchableOpacity>
          </View>

          {measurements.length > 0 && (
            <View style={styles.recentWeightsRow}>
              {measurements.slice(0, 4).map((m) => (
                <TouchableOpacity
                  key={m.id}
                  style={styles.weightHistoryChip}
                  onLongPress={() => handleDeleteMeasurement(m)}
                >
                  <Text style={styles.weightHistoryKg}>{m.weightKg} kg</Text>
                  <Text style={styles.weightHistoryDate}>{formatItalianDate(m.recordedAt)}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>

        {/* Pulsanti Rapidi Scatto per Categoria */}
        <View style={styles.actionsRow}>
          {(['FRONT', 'SIDE', 'BACK'] as const).map((cat) => (
            <TouchableOpacity
              key={cat}
              style={styles.btnSnap}
              onPress={() => {
                void hapticFeedback.light();
                handleOpenGhostCamera(cat);
              }}
              activeOpacity={0.82}
            >
              <View style={styles.snapIconBadge}>
                <CameraIcon size={20} color={colors.primary} />
              </View>
              <Text style={styles.btnSnapLabel}>{CATEGORY_LABELS[cat]}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Galleria Scatti */}
        <Text style={styles.sectionHeader}>Cronologia scatti ({photosList.length})</Text>
        {photosList.length === 0 ? (
          <View style={styles.emptyCard}>
            <CameraIcon size={28} color={colors.textDim} />
            <Text style={styles.emptyTitle}>Nessuna foto progresso salvata</Text>
            <Text style={styles.emptyBody}>
              Tocca Frontale, Laterale o Posteriore qui sopra per scattare la tua prima foto guidata sul telefono.
            </Text>
          </View>
        ) : (
          <View style={styles.galleryGrid}>
            {photosList.map((item) => {
              const cat = normalizeCategory(item.category);
              const imgSource = resolveMediaSource(item, token);
              const showSyncBadge = item.syncStatus !== 'SYNCED';

              return (
                <TouchableOpacity
                  key={item.id}
                  style={styles.photoCard}
                  activeOpacity={0.9}
                  onLongPress={() => handleDeletePhoto(item)}
                >
                  {imgSource ? (
                    <Image
                      source={imgSource}
                      style={styles.photoThumb}
                      contentFit="cover"
                      cachePolicy="disk"
                      transition={200}
                    />
                  ) : (
                    <View style={[styles.photoThumb, styles.emptyThumb]}>
                      <CameraIcon size={24} color={colors.textDim} />
                    </View>
                  )}
                  <View style={styles.photoInfo}>
                    <View style={styles.badgeRow}>
                      <View style={styles.categoryPill}>
                        <Text style={styles.photoCategoryBadge}>
                          {CATEGORY_LABELS[cat]}
                        </Text>
                      </View>
                      {showSyncBadge && (
                        <View style={styles.offlineBadge}>
                          <Text style={styles.offlineBadgeText}>
                            {isStandalone || item.syncStatus === 'LOCAL_ONLY' ? 'Locale' : 'In coda'}
                          </Text>
                        </View>
                      )}
                    </View>
                    <Text style={styles.photoDate}>{formatItalianDate(item.capturedAt)}</Text>
                    {item.weightKg ? (
                      <View style={styles.weightRow}>
                        <ScaleIcon size={12} color={colors.primary} />
                        <Text style={styles.weightBadgeText}>{item.weightKg} kg</Text>
                      </View>
                    ) : null}
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>

      <GhostingCameraModal
        isOpen={isCameraOpen}
        previousPhotoUrl={latestGhostSource?.uri ?? null}
        previousPhotoHeaders={latestGhostSource?.headers}
        category={selectedCategory}
        onPhotoUploaded={() => {
          loadLocalProgress();
          setIsCameraOpen(false);
        }}
        onClose={() => setIsCameraOpen(false)}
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
    header: {
      marginBottom: 16,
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
      marginTop: 4,
      lineHeight: 19,
    },
    weightCard: {
      backgroundColor: colors.card,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 14,
      marginBottom: 16,
      gap: 10,
    },
    weightCardTop: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    weightTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
    },
    weightCardTitle: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '700',
    },
    latestWeightPill: {
      color: colors.primary,
      fontSize: 14,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    weightInputRow: {
      flexDirection: 'row',
      gap: 8,
    },
    weightInput: {
      flex: 1,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 9,
      color: colors.text,
      fontSize: 14,
    },
    weightSaveBtn: {
      backgroundColor: colors.primary,
      borderRadius: 12,
      paddingHorizontal: 14,
      justifyContent: 'center',
    },
    weightSaveBtnText: {
      color: colors.onPrimary,
      fontSize: 13,
      fontWeight: '700',
    },
    recentWeightsRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
    },
    weightHistoryChip: {
      backgroundColor: colors.cardContainer,
      borderRadius: 10,
      paddingHorizontal: 9,
      paddingVertical: 5,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    weightHistoryKg: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '700',
    },
    weightHistoryDate: {
      color: colors.textDim,
      fontSize: 10,
    },
    actionsRow: {
      flexDirection: 'row',
      gap: 10,
      marginBottom: 20,
    },
    btnSnap: {
      flex: 1,
      backgroundColor: colors.card,
      borderRadius: 18,
      paddingVertical: 14,
      paddingHorizontal: 8,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: colors.cardBorder,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: colors.isDark ? 0.25 : 0.8,
      shadowRadius: 8,
      elevation: 1,
    },
    snapIconBadge: {
      width: 40,
      height: 40,
      borderRadius: 14,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 8,
    },
    btnSnapLabel: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '600',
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
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 24,
      alignItems: 'center',
      gap: 8,
    },
    emptyTitle: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '700',
    },
    emptyBody: {
      color: colors.textMuted,
      fontSize: 13,
      textAlign: 'center',
      lineHeight: 19,
    },
    galleryGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      rowGap: 12,
    },
    photoCard: {
      width: '48.3%',
      backgroundColor: colors.card,
      borderRadius: 18,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: colors.cardBorder,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: colors.isDark ? 0.25 : 0.8,
      shadowRadius: 8,
      elevation: 1,
    },
    photoThumb: {
      width: '100%',
      height: 182,
      backgroundColor: colors.surface,
    },
    emptyThumb: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    photoInfo: {
      padding: 12,
    },
    badgeRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 6,
      gap: 6,
    },
    categoryPill: {
      backgroundColor: colors.primarySoft,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 999,
    },
    photoCategoryBadge: {
      color: colors.primary,
      fontSize: 11,
      fontWeight: '700',
    },
    offlineBadge: {
      backgroundColor: colors.secondaryContainer,
      paddingHorizontal: 7,
      paddingVertical: 3,
      borderRadius: 999,
    },
    offlineBadgeText: {
      color: colors.secondary,
      fontSize: 10,
      fontWeight: '700',
    },
    photoDate: {
      color: colors.textMuted,
      fontSize: 12,
    },
    weightRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      marginTop: 5,
    },
    weightBadgeText: {
      color: colors.primary,
      fontSize: 12,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
  });
