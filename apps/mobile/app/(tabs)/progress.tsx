import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Modal,
  Alert,
} from 'react-native';
import { Image } from 'expo-image';
import { GhostingCameraModal } from '../../src/components/progress/GhostingCameraModal';
import { useSyncStore } from '../../src/stores/syncStore';
import { hapticFeedback } from '../../src/utils/haptics';
import { ThemeColors, useThemeColors } from '../../src/stores/themeStore';
import { CameraIcon, ScaleIcon } from '../../src/components/ZenIcons';

interface ProgressPhotoItem {
  id: string;
  uri: string;
  date: string;
  category: 'FRONT' | 'SIDE' | 'BACK';
  weightKg?: number;
  isLocalOnly: boolean;
}

const CATEGORY_LABELS: Record<'FRONT' | 'SIDE' | 'BACK', string> = {
  FRONT: 'Frontale',
  SIDE: 'Laterale',
  BACK: 'Posteriore',
};

export default function ProgressScreen() {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const { addPendingMediaUpload } = useSyncStore();
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<'FRONT' | 'SIDE' | 'BACK'>('FRONT');

  // Foto storica di riferimento per la guida visiva (URL demo o ultima foto approvata dall'API)
  const [latestGhostPhotoUri, setLatestGhostPhotoUri] = useState<string | null>(
    'https://images.unsplash.com/photo-1534438327276-14e5300c3a48?w=800&q=80'
  );

  const [photosList, setPhotosList] = useState<ProgressPhotoItem[]>([
    {
      id: 'photo-ref-1',
      uri: 'https://images.unsplash.com/photo-1534438327276-14e5300c3a48?w=800&q=80',
      date: '1 Settembre 2026',
      category: 'FRONT',
      weightKg: 80.5,
      isLocalOnly: false,
    },
  ]);

  const handleOpenGhostCamera = (cat: 'FRONT' | 'SIDE' | 'BACK') => {
    setSelectedCategory(cat);
    // Trova l'ultima foto della stessa categoria per l'overlay di guida
    const lastMatching = photosList.find((p) => p.category === cat);
    if (lastMatching) {
      setLatestGhostPhotoUri(lastMatching.uri);
    } else {
      setLatestGhostPhotoUri(null);
    }
    setIsCameraOpen(true);
  };

  const handlePhotoCaptured = async (persistentLocalUri: string, weightKg?: number) => {
    setIsCameraOpen(false);

    const clientSyncId = `photo_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const clientCapturedAt = new Date().toISOString();

    // REGOLA FERREA: invia alla coda SOLO l'URI locale del file e il peso (Zero Base64!)
    await addPendingMediaUpload({
      clientSyncId,
      clientCapturedAt,
      localFileUri: persistentLocalUri,
      category: selectedCategory,
      weightKg,
      notes: `Foto progresso ${selectedCategory}`,
    });

    const newPhotoItem: ProgressPhotoItem = {
      id: clientSyncId,
      uri: persistentLocalUri,
      date: 'Oggi · In coda sync',
      category: selectedCategory,
      weightKg,
      isLocalOnly: true,
    };

    setPhotosList([newPhotoItem, ...photosList]);
    setLatestGhostPhotoUri(persistentLocalUri);

    Alert.alert(
      'Foto salvata',
      `Lo scatto ${CATEGORY_LABELS[selectedCategory]} ${weightKg ? `(${weightKg} kg)` : ''} è stato salvato sul dispositivo ed è pronto per la sincronizzazione.`,
    );
  };

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Header */}
        <View style={styles.header}>
          <Text style={styles.title}>Progressi visivi</Text>
          <Text style={styles.subtitle}>
            Confronta l&apos;evoluzione nel tempo mantenendo la stessa posa e luce grazie alla guida trasparente
          </Text>
        </View>

        {/* Pulsanti Rapidi Scatto per Categoria */}
        <View style={styles.actionsRow}>
          {(['FRONT', 'SIDE', 'BACK'] as const).map((cat) => (
            <TouchableOpacity
              key={cat}
              style={styles.btnSnap}
              onPress={() => {
                hapticFeedback.light();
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
        <Text style={styles.sectionHeader}>Cronologia scatti</Text>
        <View style={styles.galleryGrid}>
          {photosList.map((item) => (
            <View key={item.id} style={styles.photoCard}>
              <Image
                source={{ uri: item.uri }}
                style={styles.photoThumb}
                contentFit="cover"
                cachePolicy="disk"
                transition={200}
              />
              <View style={styles.photoInfo}>
                <View style={styles.badgeRow}>
                  <View style={styles.categoryPill}>
                    <Text style={styles.photoCategoryBadge}>
                      {CATEGORY_LABELS[item.category]}
                    </Text>
                  </View>
                  {item.isLocalOnly && (
                    <View style={styles.offlineBadge}>
                      <Text style={styles.offlineBadgeText}>In coda</Text>
                    </View>
                  )}
                </View>
                <Text style={styles.photoDate}>{item.date}</Text>
                {item.weightKg ? (
                  <View style={styles.weightRow}>
                    <ScaleIcon size={12} color={colors.primary} />
                    <Text style={styles.weightBadgeText}>{item.weightKg} kg</Text>
                  </View>
                ) : null}
              </View>
            </View>
          ))}
        </View>
      </ScrollView>

      {/* Modal Fotocamera Guida Visiva */}
      <Modal visible={isCameraOpen} animationType="slide">
        <GhostingCameraModal
          isOpen={isCameraOpen}
          previousPhotoUrl={latestGhostPhotoUri}
          category={selectedCategory}
          onPhotoUploaded={(newPhoto) => {
            setPhotosList((prev) => [
              {
                id: newPhoto.id,
                uri: newPhoto.uri,
                date: newPhoto.date,
                category: newPhoto.category,
                isLocalOnly: false,
              },
              ...prev,
            ]);
            setIsCameraOpen(false);
          }}
          onClose={() => setIsCameraOpen(false)}
        />
      </Modal>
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
      marginBottom: 20,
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
    actionsRow: {
      flexDirection: 'row',
      gap: 10,
      marginBottom: 24,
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

