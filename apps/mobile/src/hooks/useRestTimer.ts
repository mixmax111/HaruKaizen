import { useState, useEffect, useCallback, useRef } from 'react';
import { hapticFeedback } from '../utils/haptics';
import { scheduleRestTimerNotification, cancelRestTimerNotification } from '../services/notificationService';

export interface UseRestTimerReturn {
  secondsRemaining: number;
  isRunning: boolean;
  progress: number;
  targetEndTime: number | null;
  totalDurationSeconds: number;
  formattedTime: string;
  startTimer: (durationSeconds?: number, exerciseName?: string) => void;
  addSeconds: (seconds: number) => void;
  subtractSeconds: (seconds: number) => void;
  cancelTimer: () => void;
}

export function useRestTimer(defaultDurationSeconds: number = 90): UseRestTimerReturn {
  const [targetEndTime, setTargetEndTime] = useState<number | null>(null);
  const [totalDurationSeconds, setTotalDurationSeconds] = useState<number>(defaultDurationSeconds);
  const [secondsRemaining, setSecondsRemaining] = useState<number>(0);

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

  const startTimer = useCallback((durationSeconds?: number, exerciseName?: string) => {
    const duration = durationSeconds ?? defaultDurationSeconds;
    const now = Date.now();
    const end = now + duration * 1000;
    hasTriggeredFinish.current = false;
    targetEndTimeRef.current = end;
    setTotalDurationSeconds(duration);
    setTargetEndTime(end);
    setSecondsRemaining(duration);
    rescheduleNotification(duration, exerciseName);
  }, [defaultDurationSeconds, rescheduleNotification]);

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
    hasTriggeredFinish.current = false;
  }, [cancelScheduledNotification]);

  useEffect(() => {
    if (!targetEndTime) {
      return;
    }

    const checkTime = () => {
      const now = Date.now();
      const diff = Math.max(0, Math.ceil((targetEndTime - now) / 1000));
      setSecondsRemaining(diff);

      if (diff === 0 && !hasTriggeredFinish.current) {
        hasTriggeredFinish.current = true;
        cancelScheduledNotification();
        hapticFeedback.success();
      }
    };

    checkTime();
    const interval = setInterval(checkTime, 500);

    return () => clearInterval(interval);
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
    startTimer,
    addSeconds,
    subtractSeconds,
    cancelTimer,
  };
}
