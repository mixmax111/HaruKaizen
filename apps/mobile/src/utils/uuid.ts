import { randomUUID } from 'expo-crypto';

/**
 * Generates an RFC-4122 UUID v4 using expo-crypto's CSPRNG.
 */
export function generateUuid(): string {
  return randomUUID();
}
