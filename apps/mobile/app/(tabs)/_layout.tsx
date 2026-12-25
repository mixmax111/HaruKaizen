import React from 'react';
import { Platform } from 'react-native';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeColors } from '../../src/stores/themeStore';
import {
  CameraIcon,
  DumbbellIcon,
  HomeIcon,
  LeafIcon,
  UserIcon,
} from '../../src/components/ZenIcons';

const TypedTabs: any = Tabs;

export default function TabsLayout() {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const bottomInset = Platform.OS === 'ios' ? Math.max(insets.bottom, 16) : Math.max(insets.bottom, 10);

  return (
    <TypedTabs
      screenOptions={{
        headerShown: true,
        headerShadowVisible: false,
        headerStyle: {
          backgroundColor: colors.card,
          borderBottomWidth: 1,
          borderBottomColor: colors.cardBorder,
        },
        headerTitleStyle: {
          color: colors.text,
          fontWeight: '700',
          fontSize: 17,
        },
        sceneStyle: {
          backgroundColor: colors.background,
        },
        tabBarStyle: {
          backgroundColor: colors.card,
          borderTopColor: colors.cardBorder,
          borderTopWidth: 1,
          height: 54 + bottomInset,
          paddingBottom: bottomInset,
          paddingTop: 8,
          elevation: 0,
          shadowColor: colors.shadow,
          shadowOffset: { width: 0, height: -2 },
          shadowOpacity: colors.isDark ? 0.25 : 0.6,
          shadowRadius: 8,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
          marginTop: 2,
        },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textDim,
      }}
    >
      <TypedTabs.Screen
        name="index"
        options={{
          title: 'Panoramica',
          headerTitle: 'HaruKaizen',
          tabBarButtonTestID: 'tab-home',
          tabBarIcon: ({ color, focused }: { color: string; focused: boolean }) => (
            <HomeIcon color={color} size={21} strokeWidth={focused ? 2.1 : 1.75} />
          ),
        }}
      />
      <TypedTabs.Screen
        name="workout"
        options={{
          title: 'Allenamenti',
          headerTitle: 'Allenamento',
          tabBarButtonTestID: 'tab-workout',
          tabBarIcon: ({ color, focused }: { color: string; focused: boolean }) => (
            <DumbbellIcon color={color} size={21} strokeWidth={focused ? 2.1 : 1.75} />
          ),
        }}
      />
      <TypedTabs.Screen
        name="nutrition"
        options={{
          title: 'Nutrizione',
          headerTitle: 'Diario Alimentare',
          tabBarButtonTestID: 'tab-nutrition',
          tabBarIcon: ({ color, focused }: { color: string; focused: boolean }) => (
            <LeafIcon color={color} size={21} strokeWidth={focused ? 2.1 : 1.75} />
          ),
        }}
      />
      <TypedTabs.Screen
        name="progress"
        options={{
          title: 'Progressi',
          headerTitle: 'Progressi Visivi',
          tabBarButtonTestID: 'tab-progress',
          tabBarIcon: ({ color, focused }: { color: string; focused: boolean }) => (
            <CameraIcon color={color} size={21} strokeWidth={focused ? 2.1 : 1.75} />
          ),
        }}
      />
      <TypedTabs.Screen
        name="profile"
        options={{
          title: 'Profilo',
          headerTitle: 'Profilo e Preferenze',
          tabBarButtonTestID: 'tab-profile',
          tabBarIcon: ({ color, focused }: { color: string; focused: boolean }) => (
            <UserIcon color={color} size={21} strokeWidth={focused ? 2.1 : 1.75} />
          ),
        }}
      />
    </TypedTabs>
  );
}
