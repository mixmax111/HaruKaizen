import React from 'react';
import { Modal } from 'react-native';
import { isDatabaseInitialized } from '../../db/client';
import { saveProgressMedia } from '../../db/repositories/progressMediaRepository';
import { uploadPendingProgressMedia } from '../../services/offlineSyncQueue';
import { useAuthStore } from '../../stores/authStore';
import { GhostingCamera } from '../GhostingCamera';

export interface GhostingCameraModalProps {
  isOpen: boolean;
  onClose: () => void;
  previousPhotoUrl?: string | null;
  previousPhotoHeaders?: Record<string, string>;
  category?: 'FRONT' | 'SIDE' | 'BACK';
  onPhotoUploaded?: (photo: {
    id: string;
    uri: string;
    category: 'FRONT' | 'SIDE' | 'BACK';
    weightKg?: number;
    date: string;
    syncStatus?: string;
  }) => void;
}

/**
 * Unified modal wrapper around GhostingCamera.
 * Persists captured photos locally in SQLite + DocumentDirectory,
 * and uploads to Docker backend only when CLOUD_PAIRED.
 */
export function GhostingCameraModal({
  isOpen,
  onClose,
  previousPhotoUrl,
  previousPhotoHeaders,
  category = 'FRONT',
  onPhotoUploaded,
}: GhostingCameraModalProps) {
  const appMode = useAuthStore((s) => s.appMode);
  const token = useAuthStore((s) => s.token);

  const handlePhotoCaptured = async (persistentLocalUri: string, weightKg?: number) => {
    const isStandalone = appMode === 'STANDALONE' || !token;
    const nowIso = new Date().toISOString();

    let savedId = `photo-${Date.now()}`;
    let savedUri = persistentLocalUri;
    let syncStatus: 'LOCAL_ONLY' | 'PENDING' | 'SYNCED' = isStandalone ? 'LOCAL_ONLY' : 'PENDING';

    if (isDatabaseInitialized()) {
      const saved = await saveProgressMedia({
        sourceUri: persistentLocalUri,
        category,
        weightKg: weightKg ?? null,
        recordedAt: nowIso,
        syncStatus,
      });
      savedId = saved.id;
      savedUri = saved.localUri || persistentLocalUri;
    }

    if (!isStandalone) {
      const uploadRes = await uploadPendingProgressMedia().catch(() => ({
        uploaded: 0,
        failed: 1,
      }));
      if (uploadRes.uploaded > 0 && uploadRes.failed === 0) {
        syncStatus = 'SYNCED';
      }
    }

    onPhotoUploaded?.({
      id: savedId,
      uri: savedUri,
      category,
      weightKg,
      date:
        syncStatus === 'SYNCED'
          ? 'Oggi · Sincronizzata'
          : isStandalone
            ? 'Oggi · Solo telefono'
            : 'Oggi · In coda sync',
      syncStatus,
    });

    onClose();
  };

  return (
    <Modal visible={isOpen} animationType="slide" onRequestClose={onClose}>
      <GhostingCamera
        previousPhotoUri={previousPhotoUrl}
        previousPhotoHeaders={previousPhotoHeaders}
        category={category}
        onPhotoCaptured={handlePhotoCaptured}
        onClose={onClose}
      />
    </Modal>
  );
}
