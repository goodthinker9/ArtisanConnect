import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';

import { useAuth } from '@/context/AuthContext';
import { useThemeContext } from '@/context/ThemeContext';

interface SplashScreenControllerProps {
  fontsReady: boolean;
}

/**
 * Keeps the splash screen visible until fonts, theme preference, onboarding
 * state, and the restored session have been resolved. Verification failures
 * resolve to a visible app state, so the splash screen never waits on the
 * network forever.
 */
export function SplashScreenController({ fontsReady }: SplashScreenControllerProps) {
  const { isBootstrapping } = useAuth();
  const { isThemeReady } = useThemeContext();

  useEffect(() => {
    if (fontsReady && isThemeReady && !isBootstrapping) {
      SplashScreen.hideAsync().catch(() => {
        // The splash screen may already be hidden.
      });
    }
  }, [fontsReady, isBootstrapping, isThemeReady]);

  return null;
}
