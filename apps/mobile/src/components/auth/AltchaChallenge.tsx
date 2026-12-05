import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { API_BASE_URL } from '../../config';
import { apiClient } from '../../services/api';
import { solveAltcha, AltchaChallenge as IAltchaChallenge } from '../../utils/altchaSolver';
import { hapticFeedback } from '../../utils/haptics';
import { ThemeColors, useThemeColors } from '../../stores/themeStore';
import { RefreshIcon, ShieldCheckIcon } from '../ZenIcons';

interface AltchaChallengeProps {
  onVerified: (base64Payload: string) => void;
  onReset?: () => void;
  isVerified?: boolean;
  autoCompute?: boolean;
  resetKey?: number;
}

export function AltchaChallenge({
  onVerified,
  onReset,
  isVerified = false,
  autoCompute = true,
  resetKey = 0,
}: AltchaChallengeProps) {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [status, setStatus] = useState<'idle' | 'computing' | 'verified' | 'expired' | 'error'>(
    isVerified ? 'verified' : 'idle'
  );
  const [progress, setProgress] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const expiryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isComputingRef = useRef(false);
  const isMountedRef = useRef(true);
  const runGenRef = useRef(0);
  const statusRef = useRef(status);
  const onResetRef = useRef(onReset);
  const onVerifiedRef = useRef(onVerified);
  const lastResetKeyRef = useRef(resetKey);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    onResetRef.current = onReset;
  }, [onReset]);

  useEffect(() => {
    onVerifiedRef.current = onVerified;
  }, [onVerified]);

  const clearExpiryTimer = useCallback(() => {
    if (expiryTimerRef.current) {
      clearTimeout(expiryTimerRef.current);
      expiryTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      runGenRef.current += 1;
      clearExpiryTimer();
    };
  }, [clearExpiryTimer]);

  const startComputation = useCallback(async (force = false) => {
    if (!force && isComputingRef.current) return;
    if (!force && statusRef.current === 'verified') return;

    const gen = ++runGenRef.current;
    const isStale = () => !isMountedRef.current || runGenRef.current !== gen;

    clearExpiryTimer();
    isComputingRef.current = true;
    if (force && onResetRef.current) {
      onResetRef.current();
    }

    setStatus('computing');
    setProgress(5);
    setErrorMessage('');
    await hapticFeedback.light();
    if (isStale()) return;

    try {
      // 1. Richiesta sfida anti-bot al server tramite apiClient
      const res = await apiClient.get('/auth/altcha-challenge', { timeout: 10000 });
      if (isStale()) return;

      const challengeData: IAltchaChallenge = res.data?.data || res.data;

      if (!challengeData || !challengeData.challenge) {
        throw new Error('Sfida di verifica non ricevuta dal server.');
      }

      // 2. Risoluzione PoW in batch non bloccanti su Hermes
      const { base64Payload } = await solveAltcha(
        challengeData,
        (pct) => {
          if (isStale()) return;
          setProgress(Math.max(5, pct));
        },
        isStale
      );

      if (isStale()) return;

      // 3. Pianifica scadenza locale leggermente prima del TTL server (~4m45s)
      const expiresMatch = challengeData.salt?.match(/\?expires=(\d+)/);
      if (expiresMatch) {
        const expiresAt = parseInt(expiresMatch[1], 10);
        const msLeft = Math.max(5000, expiresAt - Date.now() - 15000);
        expiryTimerRef.current = setTimeout(() => {
          if (isStale()) return;
          setStatus('expired');
          if (onResetRef.current) onResetRef.current();
        }, msLeft);
      }

      // 4. Segna verificato e trasmetti payload al modulo parent
      setStatus('verified');
      await hapticFeedback.success();
      if (isStale()) return;
      onVerifiedRef.current(base64Payload);
    } catch (err: any) {
      if (isStale() || err?.message === 'ALTCHA_ABORTED') {
        return;
      }
      console.warn('[AltchaChallenge] Errore risoluzione verifica anti-bot:', err);
      setStatus('error');
      const rawMsg =
        err.response?.data?.message ||
        err.message ||
        'Impossibile contattare il server.';
      const isNetworkErr =
        String(rawMsg).toLowerCase().includes('network error') || !err.response;
      setErrorMessage(
        isNetworkErr
          ? `${rawMsg} (${API_BASE_URL}) — verifica la connessione o le impostazioni server.`
          : rawMsg
      );
      await hapticFeedback.warning();
      if (!isStale() && onResetRef.current) onResetRef.current();
    } finally {
      if (runGenRef.current === gen) {
        isComputingRef.current = false;
      }
    }
  }, [clearExpiryTimer]);

  // Avvio automatico in background all'apertura della schermata
  useEffect(() => {
    if (autoCompute && status === 'idle' && !isVerified) {
      const timer = setTimeout(() => {
        startComputation(false);
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [autoCompute, isVerified, startComputation, status]);

  // Rigenerazione automatica quando il form parent incrementa resetKey
  useEffect(() => {
    if (resetKey > 0 && resetKey !== lastResetKeyRef.current) {
      lastResetKeyRef.current = resetKey;
      const timer = setTimeout(() => {
        startComputation(true);
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [resetKey, startComputation]);

  const handleRetry = () => {
    startComputation(true);
  };

  const statusLabel =
    status === 'verified'
      ? 'Verificata'
      : status === 'computing'
      ? 'In corso'
      : status === 'expired'
      ? 'Scaduta'
      : status === 'error'
      ? 'Errore'
      : 'In attesa';

  return (
    <View
      style={[
        styles.container,
        status === 'verified' && styles.containerVerified,
        (status === 'error' || status === 'expired') && styles.containerError,
      ]}
    >
      {/* Header bar */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <ShieldCheckIcon
            size={17}
            color={
              status === 'verified'
                ? colors.primary
                : status === 'error' || status === 'expired'
                ? colors.danger
                : status === 'computing'
                ? colors.secondary
                : colors.textDim
            }
          />
          <Text style={styles.title}>Protezione Anti-Bot</Text>
        </View>
        <View
          style={[
            styles.statusPill,
            status === 'verified' && styles.statusPillVerified,
            status === 'computing' && styles.statusPillComputing,
            (status === 'error' || status === 'expired') && styles.statusPillError,
          ]}
        >
          <Text
            style={[
              styles.statusBadge,
              status === 'verified' && styles.statusBadgeVerified,
              status === 'computing' && styles.statusBadgeComputing,
              (status === 'error' || status === 'expired') && styles.statusBadgeError,
            ]}
          >
            {statusLabel}
          </Text>
        </View>
      </View>

      {/* Body States */}
      {status === 'idle' && (
        <View style={styles.actionRow}>
          <Text style={styles.hintText}>Pronta per la verifica automatica</Text>
          <TouchableOpacity
            style={styles.computeButton}
            onPress={() => startComputation(true)}
            activeOpacity={0.8}
          >
            <Text style={styles.computeButtonText}>Avvia</Text>
          </TouchableOpacity>
        </View>
      )}

      {status === 'computing' && (
        <View style={styles.computingContainer}>
          <View style={styles.progressBarBackground}>
            <View style={[styles.progressBarFill, { width: `${progress}%` }]} />
          </View>
          <View style={styles.computingFooter}>
            <View style={styles.computingLeft}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={styles.computingText}>Verifica locale di sicurezza…</Text>
            </View>
            <Text style={styles.progressText}>{progress}%</Text>
          </View>
        </View>
      )}

      {status === 'verified' && (
        <View style={styles.verifiedContainer}>
          <View style={styles.verifiedTopRow}>
            <Text style={styles.verifiedDetails}>
              Controllo superato, puoi procedere serenamente.
            </Text>
            <TouchableOpacity
              style={styles.reloadButton}
              onPress={() => startComputation(true)}
              activeOpacity={0.75}
            >
              <RefreshIcon size={13} color={colors.primary} />
              <Text style={styles.reloadButtonText}>Ricarica</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {status === 'expired' && (
        <View style={styles.errorContainer}>
          <Text style={styles.errorText}>
            La verifica è scaduta. Ricarica per ottenere un nuovo controllo valido.
          </Text>
          <TouchableOpacity
            style={styles.retryButton}
            onPress={() => startComputation(true)}
            activeOpacity={0.8}
          >
            <RefreshIcon size={13} color={colors.danger} />
            <Text style={styles.retryButtonText}>Ricarica verifica</Text>
          </TouchableOpacity>
        </View>
      )}

      {status === 'error' && (
        <View style={styles.errorContainer}>
          <Text style={styles.errorText}>{errorMessage}</Text>
          <TouchableOpacity
            style={styles.retryButton}
            onPress={handleRetry}
            activeOpacity={0.8}
          >
            <RefreshIcon size={13} color={colors.danger} />
            <Text style={styles.retryButtonText}>Riprova</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      backgroundColor: colors.surface,
      borderColor: colors.cardBorder,
      borderWidth: 1,
      borderRadius: 16,
      padding: 14,
      marginVertical: 10,
    },
    containerVerified: {
      borderColor: colors.cardBorderGlow,
    },
    containerError: {
      borderColor: colors.danger,
    },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 8,
    },
    headerLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    title: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.text,
    },
    statusPill: {
      backgroundColor: colors.cardContainer,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
    },
    statusPillVerified: {
      backgroundColor: colors.primarySoft,
    },
    statusPillComputing: {
      backgroundColor: colors.secondaryContainer,
    },
    statusPillError: {
      backgroundColor: colors.dangerSoft,
    },
    statusBadge: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.textMuted,
    },
    statusBadgeVerified: {
      color: colors.primary,
    },
    statusBadgeComputing: {
      color: colors.secondary,
    },
    statusBadgeError: {
      color: colors.danger,
    },
    actionRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingTop: 2,
    },
    hintText: {
      fontSize: 12,
      color: colors.textMuted,
      flexShrink: 1,
    },
    computeButton: {
      backgroundColor: colors.primarySoft,
      paddingVertical: 7,
      paddingHorizontal: 14,
      borderRadius: 999,
    },
    computeButtonText: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.primary,
    },
    computingContainer: {
      gap: 10,
      paddingTop: 4,
    },
    progressBarBackground: {
      height: 6,
      backgroundColor: colors.cardContainer,
      borderRadius: 999,
      overflow: 'hidden',
    },
    progressBarFill: {
      height: '100%',
      backgroundColor: colors.primary,
      borderRadius: 999,
    },
    computingFooter: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    computingLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    computingText: {
      fontSize: 12,
      color: colors.textMuted,
    },
    progressText: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.primary,
    },
    verifiedContainer: {
      paddingTop: 2,
    },
    verifiedTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    },
    verifiedDetails: {
      fontSize: 12,
      color: colors.textMuted,
      flex: 1,
      lineHeight: 17,
    },
    reloadButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: colors.card,
      borderColor: colors.cardBorder,
      borderWidth: 1,
      paddingVertical: 6,
      paddingHorizontal: 11,
      borderRadius: 999,
    },
    reloadButtonText: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.primary,
    },
    errorContainer: {
      paddingTop: 2,
      gap: 10,
    },
    errorText: {
      fontSize: 12,
      color: colors.danger,
      lineHeight: 17,
    },
    retryButton: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: colors.dangerSoft,
      paddingVertical: 7,
      paddingHorizontal: 12,
      borderRadius: 999,
    },
    retryButtonText: {
      fontSize: 12,
      fontWeight: '600',
      color: colors.danger,
    },
  });
