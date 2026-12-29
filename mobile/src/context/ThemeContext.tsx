import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import {
  AppearancePreference,
  readThemePreference,
  writeThemePreference,
} from '@/lib/themeStorage';

export type ResolvedTheme = 'light' | 'dark';

export interface ThemeContextValue {
  preference: AppearancePreference;
  resolvedTheme: ResolvedTheme;
  isThemeReady: boolean;
  setPreference: (preference: AppearancePreference) => Promise<void>;
}

export const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [preference, setPreferenceState] =
    useState<AppearancePreference>('system');
  const [isThemeReady, setIsThemeReady] = useState(false);

  useEffect(() => {
    let mounted = true;

    readThemePreference()
      .then((storedPreference) => {
        if (mounted) {
          setPreferenceState(storedPreference);
        }
      })
      .catch(() => {
        if (mounted) {
          setPreferenceState('system');
        }
      })
      .finally(() => {
        if (mounted) {
          setIsThemeReady(true);
        }
      });

    return () => {
      mounted = false;
    };
  }, []);

  const resolvedTheme: ResolvedTheme =
    preference === 'system'
      ? systemScheme === 'dark'
        ? 'dark'
        : 'light'
      : preference;

  const setPreference = useCallback(
    async (nextPreference: AppearancePreference) => {
      setPreferenceState(nextPreference);
      try {
        await writeThemePreference(nextPreference);
      } catch {
        // Keep the selected preference in memory if storage fails.
      }
    },
    []
  );

  const value = useMemo<ThemeContextValue>(
    () => ({
      preference,
      resolvedTheme,
      isThemeReady,
      setPreference,
    }),
    [isThemeReady, preference, resolvedTheme, setPreference]
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useThemeContext(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useThemeContext must be used inside a ThemeProvider');
  }
  return context;
}

export function useThemeColors() {
  const { resolvedTheme } = useThemeContext();
  return Colors[resolvedTheme];
}