import { vi } from 'vitest';

const secureStoreMemory = new Map<string, string>();
const asyncStorageMemory = new Map<string, string>();

function ensureValidSecureStoreKey(key: string): void {
  if (typeof key !== 'string' || !/^[\w.-]+$/.test(key)) {
    throw new Error(
      'Invalid key provided to SecureStore. Keys must not be empty and contain only alphanumeric characters, ".", "-", and "_".',
    );
  }
}

export function resetTestStorage(): void {
  secureStoreMemory.clear();
  asyncStorageMemory.clear();
}

export function getTestAsyncStorageMap(): Map<string, string> {
  return asyncStorageMemory;
}

export function getTestSecureStoreMap(): Map<string, string> {
  return secureStoreMemory;
}

vi.mock('react-native', () => ({
  Platform: { OS: 'ios' },
}));

vi.mock('expo-constants', () => ({
  default: {
    expoConfig: { hostUri: 'localhost:8081' },
  },
}));

vi.mock('expo-crypto', () => ({
  randomUUID: vi.fn(() => globalThis.crypto.randomUUID()),
}));

vi.mock('expo-sqlite', () => ({
  openDatabaseSync: vi.fn(() => {
    throw new Error('expo-sqlite native openDatabaseSync called in Node test without adapter');
  }),
}));

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async (key: string) => {
    ensureValidSecureStoreKey(key);
    return secureStoreMemory.get(key) ?? null;
  }),
  setItemAsync: vi.fn(async (key: string, value: string) => {
    ensureValidSecureStoreKey(key);
    secureStoreMemory.set(key, value);
  }),
  deleteItemAsync: vi.fn(async (key: string) => {
    ensureValidSecureStoreKey(key);
    secureStoreMemory.delete(key);
  }),
  isAvailableAsync: vi.fn(async () => true),
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (key: string) => asyncStorageMemory.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => {
      asyncStorageMemory.set(key, value);
    }),
    removeItem: vi.fn(async (key: string) => {
      asyncStorageMemory.delete(key);
    }),
    multiRemove: vi.fn(async (keys: string[]) => {
      for (const k of keys) {
        asyncStorageMemory.delete(k);
      }
    }),
  },
}));
