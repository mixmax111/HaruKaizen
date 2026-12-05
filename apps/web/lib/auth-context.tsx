'use client';

import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import type { ExperienceMode } from '@harukaizen/shared';
import { apiClient, refreshAccessToken, setAccessToken } from '../lib/api';
import { useRouter } from 'next/navigation';

export interface UserSettingsSummary {
  experienceMode?: ExperienceMode | string;
  isDarkMode?: boolean;
  calorieBalanceMode?: 'SIMPLE' | 'ACTIVE';
  targetMode?: 'AUTO' | 'MANUAL';
  goalType?: 'CUT' | 'MAINTENANCE' | 'BULK';
  preferredLlmProvider?: string | null;
  preferredLlmModel?: string | null;
  timezone?: string;
  locale?: string;
  targetWeightKg?: number | null;
}

export interface User {
  id: string;
  email: string;
  role: string;
  heightCm?: number;
  birthDate?: string;
  sex?: string;
  lifestyleMultiplier?: number;
  userSettings?: UserSettingsSummary | null;
}

interface AuthContextType {
  user: User | null;
  isLoading: boolean;
  login: (token: string, redirect?: boolean) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  isLoading: true,
  login: async () => {},
  logout: async () => {},
  refreshProfile: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const authEpochRef = useRef(0);
  const router = useRouter();

  const fetchProfile = async (options?: { signal?: AbortSignal; epoch?: number }) => {
    const targetEpoch = options?.epoch ?? authEpochRef.current;
    const signal = options?.signal;
    try {
      const res = await apiClient.get('/users/me', signal ? { signal } : undefined);
      if (signal?.aborted || targetEpoch !== authEpochRef.current) return;
      setUser(res.data?.data || res.data);
    } catch (err) {
      if (signal?.aborted || targetEpoch !== authEpochRef.current) return;
      setUser(null);
      throw err;
    } finally {
      if (!signal?.aborted && targetEpoch === authEpochRef.current) {
        setIsLoading(false);
      }
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    const startEpoch = authEpochRef.current;

    refreshAccessToken()
      .then(async (token) => {
        if (controller.signal.aborted || startEpoch !== authEpochRef.current) return;
        if (token) {
          try {
            await fetchProfile({ signal: controller.signal, epoch: startEpoch });
          } catch {
            if (!controller.signal.aborted && startEpoch === authEpochRef.current) {
              setAccessToken(null);
              setUser(null);
              setIsLoading(false);
            }
          }
        } else {
          setUser(null);
          setIsLoading(false);
        }
      })
      .catch(() => {
        // Normale quando l'utente è un visitatore anonimo o non ha una sessione attiva
        if (controller.signal.aborted || startEpoch !== authEpochRef.current) return;
        setAccessToken(null);
        setUser(null);
        setIsLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, []);

  const login = async (token: string, redirect: boolean = true) => {
    const loginEpoch = ++authEpochRef.current;
    setAccessToken(token);
    try {
      await fetchProfile({ epoch: loginEpoch });
    } catch (err) {
      if (authEpochRef.current === loginEpoch) {
        setAccessToken(null);
        setUser(null);
      }
      throw err;
    }
    if (redirect && authEpochRef.current === loginEpoch) {
      router.push('/dashboard');
    }
  };

  const logout = async () => {
    authEpochRef.current += 1;
    try {
      await apiClient.post('/auth/logout');
    } catch {
      // Ignora errori di rete su logout
    } finally {
      setAccessToken(null);
      setUser(null);
      setIsLoading(false);
      router.push('/login');
    }
  };

  return (
    <AuthContext.Provider
      value={{ user, isLoading, login, logout, refreshProfile: () => fetchProfile() }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
