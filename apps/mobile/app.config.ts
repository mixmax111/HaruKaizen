import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Configurazione dinamica Expo per HaruKaizen v1.0.
 * - `production` (default): `usesCleartextTraffic: false` (solo HTTPS come richiesto da Play Store).
 * - `development` / `preview` (o `EXPO_ALLOW_CLEARTEXT=true`): abilita HTTP verso server LAN locale.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const profile = process.env.EAS_BUILD_PROFILE ?? '';
  const allowCleartext =
    profile === 'development' ||
    profile === 'preview' ||
    process.env.EXPO_ALLOW_CLEARTEXT === 'true';

  const plugins = (config.plugins ?? []).map((entry) => {
    if (Array.isArray(entry) && entry[0] === 'expo-build-properties') {
      const existing = (entry[1] ?? {}) as Record<string, unknown>;
      const existingAndroid = (existing.android ?? {}) as Record<string, unknown>;
      return [
        'expo-build-properties',
        {
          ...existing,
          android: {
            ...existingAndroid,
            usesCleartextTraffic: allowCleartext,
          },
        },
      ] as [string, Record<string, unknown>];
    }
    return entry;
  });

  return {
    ...config,
    name: config.name ?? 'HaruKaizen',
    slug: config.slug ?? 'harukaizen',
    plugins,
  };
};
