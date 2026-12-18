import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';

import { useAuth } from '@/context/AuthContext';

interface SplashScreenControllerProps {
  fontsReady: boolean;
}

/**
 * Keeps the splash screen visible until fonts, onboarding state, and the
 * restored session have been resolved. Verification failures resolve to a
 * visible app state, so the splash screen never waits on the network forever.
 */
export function SplashScreenController({ fontsReady }: SplashScreenControllerProps) {
  const { isBootstrapping } = useAuth();

  useEffect(() => {
    if (fontsReady && !isBootstrapping) {
      SplashScreen.hideAsync().catch(() => {
        // The splash screen may already be hidden.
      });
    }
  }, [fontsReady, isBootstrapping]);

  return null;
}
