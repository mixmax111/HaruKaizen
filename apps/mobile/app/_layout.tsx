import React, { useEffect, useMemo, useRef } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import {
  addNotificationTapListener,
  registerForPushNotificationsAsync,
  syncPushTokenWithBackend,
} from '../src/services/notificationService';
import { initApiBaseUrl } from '../src/config';
import { initializeDatabase } from '../src/db';
import { useAuthStore } from '../src/stores/authStore';
import { useExperienceModeStore } from '../src/stores/experienceModeStore';
import { ThemeColors, useThemeColors, useThemeStore } from '../src/stores/themeStore';

const TypedStack: any = Stack;

export default function RootLayout() {
  const router = useRouter();
  const segments = useSegments();
  const { isAuthenticated, isReady, initializeAuth } = useAuthStore();
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const notificationResponseListener = useRef<{ remove: () => void } | null>(null);

  useEffect(() => {
    let mounted = true;

    // 1. Inizializza database locale, modalità esperienza, tema, endpoint API e stato autenticazione
    (async () => {
      try {
        await initializeDatabase();
      } catch (err) {
        console.warn('[DB] Inizializzazione SQLite non riuscita al boot:', err);
      }
      await Promise.all([
        useThemeStore.getState().initTheme(),
        useExperienceModeStore.getState().initExperienceMode(),
        initApiBaseUrl(),
      ]);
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

  // 3. Auth Guard reattivo: se l'utente non ha un token, reindirizza al login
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
        <StatusBar style={colors.isDark ? 'light' : 'dark'} />
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={styles.rootContainer}>
      <StatusBar style={colors.isDark ? 'light' : 'dark'} />
      <TypedStack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <TypedStack.Screen name="(auth)" options={{ headerShown: false }} />
        <TypedStack.Screen name="(tabs)" options={{ headerShown: false }} />
        <TypedStack.Screen
          name="insights"
          options={{
            headerShown: true,
            title: 'Coach AI',
            headerBackTitle: 'Indietro',
            headerShadowVisible: false,
            headerStyle: {
              backgroundColor: colors.card,
            },
            headerTintColor: colors.text,
            headerTitleStyle: {
              color: colors.text,
              fontWeight: '700',
              fontSize: 17,
            },
          }}
        />
      </TypedStack>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    rootContainer: {
      flex: 1,
      backgroundColor: colors.background,
    },
    loadingContainer: {
      flex: 1,
      backgroundColor: colors.background,
      justifyContent: 'center',
      alignItems: 'center',
    },
  });
