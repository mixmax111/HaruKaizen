import React, { useEffect, useRef } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import {
  addNotificationTapListener,
  registerForPushNotificationsAsync,
  syncPushTokenWithBackend,
} from '../src/services/notificationService';
import { COLORS, initApiBaseUrl } from '../src/config';
import { useAuthStore } from '../src/stores/authStore';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TypedStack: any = Stack;

export default function RootLayout() {
  const router = useRouter();
  const segments = useSegments();
  const { isAuthenticated, isReady, initializeAuth } = useAuthStore();
  const notificationResponseListener = useRef<{ remove: () => void } | null>(null);

  useEffect(() => {
    let mounted = true;

    // 1. Inizializza endpoint API salvato e stato autenticazione prima di sbloccare la UI
    (async () => {
      await initApiBaseUrl();
      const hasToken = await initializeAuth();
      const activeToken = useAuthStore.getState().token;
      if (mounted && hasToken && activeToken) {
        try {
          const pushToken = await registerForPushNotificationsAsync();
          if (pushToken) {
            await syncPushTokenWithBackend(pushToken, activeToken);
          }
        } catch (err) {
          console.warn('[Push] Registrazione token ignorata:', err);
        }
      }
    })();

    // 2. Listener tap su notifiche (Deep Linking alle tab su dev/prod build)
    addNotificationTapListener((screen) => {
      if (screen === 'workout') {
        router.push('/(tabs)/workout');
      } else if (screen === 'nutrition') {
        router.push('/(tabs)/nutrition');
      } else if (screen === 'progress') {
        router.push('/(tabs)/progress');
      }
    })
      .then((sub) => {
        if (mounted) {
          notificationResponseListener.current = sub;
        } else if (sub) {
          sub.remove();
        }
      })
      .catch((err) => {
        console.warn('[Notifications] Listener non supportato in questo ambiente:', err);
      });

    return () => {
      mounted = false;
      if (notificationResponseListener.current) {
        notificationResponseListener.current.remove();
      }
    };
  }, [router, initializeAuth]);

  // 3. Auth Guard reattivo: se l'operatore non ha un token, reindirizza al login
  useEffect(() => {
    if (!isReady) return;

    const inAuthGroup = segments[0] === '(auth)';

    if (!isAuthenticated && !inAuthGroup) {
      // Non autenticato -> reindirizza alla schermata di login
      router.replace('/(auth)/login');
    } else if (isAuthenticated && inAuthGroup) {
      // Autenticato -> reindirizza alla dashboard principale
      router.replace('/(tabs)');
    }
  }, [isReady, isAuthenticated, segments, router]);

  if (!isReady) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  return (
    <TypedStack screenOptions={{ headerShown: false }}>
      <TypedStack.Screen name="(auth)" options={{ headerShown: false }} />
      <TypedStack.Screen name="(tabs)" options={{ headerShown: false }} />
    </TypedStack>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    backgroundColor: COLORS.background,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
