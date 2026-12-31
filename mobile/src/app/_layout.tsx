import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
} from '@expo-google-fonts/inter';
import {
  PlayfairDisplay_600SemiBold,
  PlayfairDisplay_700Bold,
} from '@expo-google-fonts/playfair-display';
import {
  DarkTheme,
  DefaultTheme,
  Href,
  router,
  Stack,
  ThemeProvider,
  useGlobalSearchParams,
  usePathname,
} from 'expo-router';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { SplashScreenController } from '@/components/SplashScreenController';
import { FirstLaunchIntroOverlay } from '@/components/FirstLaunchIntroOverlay';
import { SessionResetBridge } from '@/components/SessionResetBridge';
import { IdentityUnavailableScreen } from '@/components/auth/IdentityUnavailableScreen';
import { Colors } from '@/constants/theme';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { ThemeProvider as AppThemeProvider, useThemeContext } from '@/context/ThemeContext';
import { CartProvider } from '@/context/CartContext';
import { FavoritesProvider } from '@/context/FavoritesContext';
import { NotificationsProvider } from '@/context/NotificationsContext';
import { PushNotificationProvider } from '@/context/PushNotificationProvider';
import { isEligibleArtisanShopUser } from '@/services/artisanProductsApi';

SplashScreen.preventAutoHideAsync();

export const unstable_settings = {
  anchor: '(tabs)',
};

const LightNavTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    primary: Colors.light.accent,
    background: Colors.light.background,
    card: Colors.light.backgroundElement,
    text: Colors.light.text,
    border: Colors.light.border,
  },
};

const DarkNavTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: Colors.dark.accent,
    background: Colors.dark.background,
    card: Colors.dark.backgroundElement,
    text: Colors.dark.text,
    border: Colors.dark.border,
  },
};

function NavigationThemeShell({ fontsReady }: { fontsReady: boolean }) {
  const { resolvedTheme, isThemeReady } = useThemeContext();
  const { isBootstrapping } = useAuth();
  const isDark = resolvedTheme === 'dark';

  return (
    <ThemeProvider value={isDark ? DarkNavTheme : LightNavTheme}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <SplashScreenController fontsReady={fontsReady} />
      <SessionResetBridge />
      <RootNavigator />
      <FirstLaunchIntroOverlay ready={fontsReady && isThemeReady && !isBootstrapping} />
    </ThemeProvider>
  );
}

// Only safe internal routes can be used as a post-sign-in return target.
const ORDER_DETAIL_PATH_REGEX =
  /^\/order\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

function resolveSafeAuthReturnTarget(rawRedirect: string | undefined): Href | null {
  if (!rawRedirect) return null;
  if (rawRedirect === '/checkout') return '/checkout';
  if (rawRedirect === '/orders') return '/orders';
  if (rawRedirect === '/addresses') return '/addresses';
  const orderMatch = ORDER_DETAIL_PATH_REGEX.exec(rawRedirect);
  if (orderMatch) {
    return { pathname: '/order/[id]', params: { id: orderMatch[1] } };
  }
  return null;
}

function RootNavigator() {
  const {
    isBootstrapping,
    phase,
    hasCompletedOnboarding,
    isAuthenticated,
    user,
    artisanProfile,
  } = useAuth();
  const pathname = usePathname();
  const params = useGlobalSearchParams<{ redirect?: string | string[] }>();
  const redirectParam = Array.isArray(params.redirect) ? params.redirect[0] : params.redirect;
  const pendingReturnRef = useRef<Href | null>(null);

  // Remember a safe return target while on the auth screens, and use it after
  // the user is verified. The target is cleared when the user leaves auth.
  useEffect(() => {
    if (!isAuthenticated) {
      const safeTarget = resolveSafeAuthReturnTarget(redirectParam);
      if (safeTarget) {
        pendingReturnRef.current = safeTarget;
      } else if (!pathname.startsWith('/login') && !pathname.startsWith('/sign-up')) {
        pendingReturnRef.current = null;
      }
      return;
    }

    const target = pendingReturnRef.current;
    if (!target || isBootstrapping || !hasCompletedOnboarding || phase === 'suspended') {
      return;
    }
    pendingReturnRef.current = null;
    router.replace(target);
  }, [isAuthenticated, redirectParam, pathname, isBootstrapping, hasCompletedOnboarding, phase]);

  // The splash screen stays visible while the session is restored.
  if (isBootstrapping) {
    return null;
  }

  if (phase === 'identity_unavailable') {
    return <IdentityUnavailableScreen />;
  }

  const isSuspended = phase === 'suspended';
  const mainRoutesAvailable = hasCompletedOnboarding && !isSuspended;
  const authRoutesAvailable = hasCompletedOnboarding && phase === 'unauthenticated';
  const isShopEligible = isAuthenticated && isEligibleArtisanShopUser(user, artisanProfile);

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!hasCompletedOnboarding}>
        <Stack.Screen name="onboarding" />
      </Stack.Protected>

      <Stack.Protected guard={mainRoutesAvailable}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="product/[id]" />
        <Stack.Screen name="artisan-shop/[id]" />
        <Stack.Screen name="cart" />
        <Stack.Screen name="notifications" />
        <Stack.Screen name="artisan/apply" />
        <Stack.Screen name="artisan/profile" />
        <Stack.Screen name="artisan/documents" />
        <Stack.Screen name="artisan/document-upload" />
        <Stack.Screen name="artisan/verification" />

        <Stack.Protected
          guard={isAuthenticated}
          redirectTo={{ name: '(auth)', params: { redirect: '/checkout' } }}>
          <Stack.Screen name="checkout" />
          <Stack.Screen name="payment" />
        </Stack.Protected>

        <Stack.Protected
          guard={isAuthenticated}
          redirectTo={{ name: '(auth)', params: { redirect: '/orders' } }}>
          <Stack.Screen name="order/[id]" />
        </Stack.Protected>

        <Stack.Protected
          guard={isAuthenticated}
          redirectTo={{ name: '(auth)', params: { redirect: '/addresses' } }}>
          <Stack.Screen name="addresses" />
        </Stack.Protected>

        <Stack.Protected guard={isAuthenticated} redirectTo="/login">
          <Stack.Protected guard={isShopEligible} redirectTo="/profile">
            <Stack.Screen name="artisan/products/index" />
            <Stack.Screen name="artisan/products/new" />
            <Stack.Screen name="artisan/products/[id]" />
            <Stack.Screen name="artisan/products/[id]/edit" />
            <Stack.Screen name="artisan/orders/index" />
            <Stack.Screen name="artisan/orders/[id]" />
          </Stack.Protected>
        </Stack.Protected>
      </Stack.Protected>

      <Stack.Protected guard={authRoutesAvailable}>
        <Stack.Screen name="(auth)" />
      </Stack.Protected>

      <Stack.Protected guard={hasCompletedOnboarding && isSuspended}>
        <Stack.Screen name="account-suspended" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    PlayfairDisplay_600SemiBold,
    PlayfairDisplay_700Bold,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  const fontsReady = fontsLoaded || Boolean(fontError);

  if (!fontsReady) {
    return null;
  }

  return (
    <AppThemeProvider>
      <SafeAreaProvider>
      <AuthProvider>
        <NotificationsProvider>
          <PushNotificationProvider>
            <FavoritesProvider>
              <CartProvider>
                <NavigationThemeShell fontsReady={fontsReady} />
              </CartProvider>
            </FavoritesProvider>
          </PushNotificationProvider>
        </NotificationsProvider>
      </AuthProvider>
      </SafeAreaProvider>
    </AppThemeProvider>
  );
}
