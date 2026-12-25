import { useState, useEffect, useCallback, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import type { RestTimerKind } from '@harukaizen/shared';
import { hapticFeedback } from '../utils/haptics';
import { scheduleRestTimerNotification, cancelRestTimerNotification } from '../services/notificationService';

export interface StartRestTimerOptions {
  restKind?: RestTimerKind;
  contextLabel?: string | null;
}

export interface UseRestTimerReturn {
  secondsRemaining: number;
  isRunning: boolean;
  progress: number;
  targetEndTime: number | null;
  totalDurationSeconds: number;
  formattedTime: string;
  restKind: RestTimerKind;
  contextLabel: string | null;
  startTimer: (durationSeconds?: number, exerciseName?: string, options?: StartRestTimerOptions) => void;
  addSeconds: (seconds: number) => void;
  subtractSeconds: (seconds: number) => void;
  cancelTimer: () => void;
}

export function useRestTimer(defaultDurationSeconds: number = 90): UseRestTimerReturn {
  const [targetEndTime, setTargetEndTime] = useState<number | null>(null);
  const [totalDurationSeconds, setTotalDurationSeconds] = useState<number>(defaultDurationSeconds);
  const [secondsRemaining, setSecondsRemaining] = useState<number>(0);
  const [restKind, setRestKind] = useState<RestTimerKind>('STANDARD');
  const [contextLabel, setContextLabel] = useState<string | null>(null);

  const targetEndTimeRef = useRef<number | null>(null);
  const hasTriggeredFinish = useRef<boolean>(false);
  const scheduledNotificationIdRef = useRef<string | null>(null);
  const notificationSeqRef = useRef<number>(0);

  const cancelScheduledNotification = useCallback(() => {
    notificationSeqRef.current += 1;
    const prevId = scheduledNotificationIdRef.current;
    if (prevId) {
      scheduledNotificationIdRef.current = null;
      cancelRestTimerNotification(prevId);
    }
  }, []);

  const rescheduleNotification = useCallback((seconds: number, exerciseName?: string) => {
    const seq = ++notificationSeqRef.current;
    const prevId = scheduledNotificationIdRef.current;
    if (prevId) {
      scheduledNotificationIdRef.current = null;
      cancelRestTimerNotification(prevId);
    }
    if (seconds > 0) {
      scheduleRestTimerNotification(seconds, exerciseName).then((id: string | null) => {
        if (notificationSeqRef.current === seq) {
          scheduledNotificationIdRef.current = id;
        } else if (id) {
          // Una modifica/cancellazione successiva è avvenuta prima della risposta: rimuovi la notifica orfana
          cancelRestTimerNotification(id);
        }
      });
    }
  }, []);

  const startTimer = useCallback(
    (durationSeconds?: number, exerciseName?: string, options?: StartRestTimerOptions) => {
      const duration = durationSeconds ?? defaultDurationSeconds;
      const now = Date.now();
      const end = now + duration * 1000;
      hasTriggeredFinish.current = false;
      targetEndTimeRef.current = end;
      setTotalDurationSeconds(duration);
      setTargetEndTime(end);
      setSecondsRemaining(duration);
      setRestKind(options?.restKind ?? 'STANDARD');
      setContextLabel(options?.contextLabel ?? null);
      rescheduleNotification(duration, options?.contextLabel ?? exerciseName);
    },
    [defaultDurationSeconds, rescheduleNotification],
  );

  const addSeconds = useCallback((extraSeconds: number) => {
    const prev = targetEndTimeRef.current;
    if (!prev) return;
    const next = prev + extraSeconds * 1000;
    const diff = Math.max(0, Math.ceil((next - Date.now()) / 1000));
    targetEndTimeRef.current = next;
    hasTriggeredFinish.current = diff === 0;
    setTargetEndTime(next);
    setTotalDurationSeconds((d) => d + extraSeconds);
    setSecondsRemaining(diff);
    rescheduleNotification(diff);
  }, [rescheduleNotification]);

  const subtractSeconds = useCallback((minusSeconds: number) => {
    const prev = targetEndTimeRef.current;
    if (!prev) return;
    const next = prev - minusSeconds * 1000;
    const diff = Math.max(0, Math.ceil((next - Date.now()) / 1000));
    targetEndTimeRef.current = next;
    setTargetEndTime(next);
    setTotalDurationSeconds((d) => Math.max(0, d - minusSeconds));
    setSecondsRemaining(diff);
    rescheduleNotification(diff);
  }, [rescheduleNotification]);

  const cancelTimer = useCallback(() => {
    cancelScheduledNotification();
    targetEndTimeRef.current = null;
    setTargetEndTime(null);
    setSecondsRemaining(0);
    setRestKind('STANDARD');
    setContextLabel(null);
    hasTriggeredFinish.current = false;
  }, [cancelScheduledNotification]);

  useEffect(() => {
    if (!targetEndTime) {
      return;
    }

    const checkTime = () => {
      const end = targetEndTimeRef.current ?? targetEndTime;
      const now = Date.now();
      const diff = Math.max(0, Math.ceil((end - now) / 1000));
      setSecondsRemaining(diff);

      if (diff === 0 && !hasTriggeredFinish.current) {
        hasTriggeredFinish.current = true;
        cancelScheduledNotification();
        setRestKind('STANDARD');
        setContextLabel(null);
        hapticFeedback.success();
      }
    };

    checkTime();
    const interval = setInterval(checkTime, 500);
    const appStateSub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        checkTime();
      }
    });

    return () => {
      clearInterval(interval);
      appStateSub.remove();
    };
  }, [targetEndTime, cancelScheduledNotification]);

  const activeSecondsRemaining = targetEndTime ? secondsRemaining : 0;
  const isRunning = Boolean(targetEndTime && activeSecondsRemaining > 0);
  const progress = totalDurationSeconds > 0
    ? Math.min(1, Math.max(0, (totalDurationSeconds - activeSecondsRemaining) / totalDurationSeconds))
    : 1;

  const minutes = Math.floor(activeSecondsRemaining / 60);
  const seconds = activeSecondsRemaining % 60;
  const formattedTime = `${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;

  return {
    secondsRemaining: activeSecondsRemaining,
    isRunning,
    progress,
    targetEndTime,
    totalDurationSeconds,
    formattedTime,
    restKind,
    contextLabel,
    startTimer,
    addSeconds,
    subtractSeconds,
    cancelTimer,
  };
}
