import { Ionicons } from '@expo/vector-icons';
import { Href, router } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  ArtisanProductForm,
  fetchAllPublicCategories,
  ProductFormInitialValues,
  ValidatedProductFormPayload,
} from '@/components/artisan/ArtisanProductForm';
import { AuthButton } from '@/components/auth/AuthButton';
import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';
import {
  CardShadow,
  FontFamilies,
  MaxContentWidth,
  Palette,
  Radius,
  Spacing,
} from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';
import { useThemeColors } from '@/context/ThemeContext';
import { ApiError, ApiNetworkError } from '@/lib/api';
import { getArtisanProfile } from '@/services/artisanApi';
import {
  createArtisanProduct,
  isEligibleArtisanShopUser,
} from '@/services/artisanProductsApi';
import { ProductCategory } from '@/types/product';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function formatCreateError(error: unknown, fallback: string): string {
  if (error instanceof ApiNetworkError) {
    return 'Could not reach the ArtisanConnect server. Your product was not created.';
  }
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return 'Your session has expired. Sign in again and retry.';
    }
    if (error.status === 403) {
      return error.message || 'An active approved artisan account is required to create products.';
    }
    return error.message || fallback;
  }
  return fallback;
}

export default function CreateArtisanProductScreen() {
  const { isAuthenticated, user, artisanProfile, accessToken } = useAuth();
  const colors = useThemeColors();
  const errorColor = (colors as { error?: string }).error ?? Palette.error;
  const isShopEligible = isEligibleArtisanShopUser(user, artisanProfile);

  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const hasInitializedRef = useRef(false);
  const submittingRef = useRef(false);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [categories, setCategories] = useState<ProductCategory[]>([]);
  const [initialValues, setInitialValues] = useState<ProductFormInitialValues>({
    categoryId: '',
    name: '',
    description: '',
    basePriceEtb: '',
    stockQuantity: '0',
    originRegion: '',
    craftsmanship: '',
    materialsText: '',
    specificationsText: '',
    isHandmade: true,
  });

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      router.replace('/login');
    }
  }, [isAuthenticated]);

  const loadFormSetup = useCallback(async () => {
    if (!isAuthenticated || !isShopEligible) {
      if (mountedRef.current) {
        setLoading(false);
      }
      return;
    }

    if (!accessToken) {
      if (mountedRef.current) {
        setLoading(false);
        setLoadError('Your session is not available. Sign in again and retry.');
      }
      return;
    }

    const seq = ++loadSeqRef.current;
    setLoading(true);
    setLoadError(null);

    try {
      const [categoriesResult, profileResult] = await Promise.allSettled([
        fetchAllPublicCategories(),
        getArtisanProfile(accessToken),
      ]);

      if (!mountedRef.current || seq !== loadSeqRef.current) {
        return;
      }

      if (categoriesResult.status === 'rejected') {
        setLoadError(
          formatCreateError(
            categoriesResult.reason,
            'Could not load product categories. Retry.'
          )
        );
        return;
      }

      if (categoriesResult.value.length === 0) {
        setLoadError('No active categories are available yet. Please try again later.');
        return;
      }

      const defaultRegion =
        profileResult.status === 'fulfilled' ? profileResult.value.region.trim() : '';

      hasInitializedRef.current = true;
      setCategories(categoriesResult.value);
      setInitialValues({
        categoryId: '',
        name: '',
        description: '',
        basePriceEtb: '',
        stockQuantity: '0',
        originRegion: defaultRegion,
        craftsmanship: '',
        materialsText: '',
        specificationsText: '',
        isHandmade: true,
      });
    } finally {
      if (mountedRef.current && seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [accessToken, isAuthenticated, isShopEligible]);

  useEffect(() => {
    if (hasInitializedRef.current) return;
    void loadFormSetup();
  }, [loadFormSetup]);

  const handleGoBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/artisan/products' as Href);
    }
  };

  const handleCreate = async (payload: ValidatedProductFormPayload) => {
    if (submittingRef.current || submitting) return;
    if (!accessToken) {
      setSubmitError('Your session is not available. Sign in again and retry.');
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError(null);

    try {
      const created = await createArtisanProduct(accessToken, {
        category_id: payload.category_id,
        name: payload.name,
        description: payload.description,
        base_price_etb: payload.base_price_etb,
        stock_quantity: payload.stock_quantity,
        origin_region: payload.origin_region,
        craftsmanship: payload.craftsmanship,
        materials: payload.materials,
        specifications: payload.specifications,
        is_handmade: payload.is_handmade,
      });

      if (!mountedRef.current) return;

      const createdId = typeof created?.id === 'string' ? created.id.trim() : '';
      if (UUID_REGEX.test(createdId)) {
        router.replace({
          pathname: '/artisan/products/[id]',
          params: { id: createdId, created: '1' },
        } as Href);
        return;
      }

      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/artisan/products' as Href);
      }
    } catch (error) {
      if (!mountedRef.current) return;
      setSubmitError(formatCreateError(error, 'Could not create product. Try again.'));
    } finally {
      submittingRef.current = false;
      if (mountedRef.current) {
        setSubmitting(false);
      }
    }
  };

  if (!isAuthenticated) {
    return null;
  }

  if (!isShopEligible) {
    return (
      <SafeAreaView
        testID="artisan-product-new-screen"
        style={[styles.safeArea, { backgroundColor: colors.background }]}
        edges={['top']}>
        <View style={[styles.topBar, { backgroundColor: colors.background }]}>
          <Pressable
            onPress={handleGoBack}
            style={({ pressed }) => [
              styles.iconButton,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Go back">
            <Ionicons name="chevron-back" size={22} color={colors.text} />
          </Pressable>
          <Text style={[styles.topBarTitle, { color: colors.text }]}>New Product</Text>
          <View style={styles.iconSpacer} />
        </View>
        <View style={styles.centeredWrapper}>
          <View
            style={[
              styles.stateCard,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            ]}>
            <Ionicons name="shield-outline" size={32} color={colors.accent} />
            <Text style={[styles.stateTitle, { color: colors.text }]}>Approved Artisan Access Required</Text>
            <Text style={[styles.stateBody, { color: colors.textSecondary }]}>
              Only active accounts with an approved artisan profile can create shop products.
            </Text>
            <AuthButton
              label="Return to Profile"
              onPress={() => router.replace('/profile')}
              accessibilityLabel="Return to profile"
            />
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      testID="artisan-product-new-screen"
      style={[styles.safeArea, { backgroundColor: colors.background }]}
      edges={['top']}>
      <View style={[styles.topBar, { backgroundColor: colors.background }]}>
        <Pressable
          onPress={handleGoBack}
          disabled={submitting}
          style={({ pressed }) => [
            styles.iconButton,
            { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            submitting && styles.disabled,
            pressed && !submitting && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Back to shop management">
          <Ionicons name="chevron-back" size={22} color={colors.text} />
        </Pressable>
        <Text style={[styles.topBarTitle, { color: colors.text }]}>New Product</Text>
        <View style={styles.iconSpacer} />
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <View style={styles.innerColumn}>
            <View style={styles.headerBlock}>
              <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                New products are saved as drafts first. After saving, you will go to the
                product screen to upload at least one product photo before submitting for
                admin review.
              </Text>
            </View>
            <TibebAccentStrip />

            {loading ? (
              <View
            style={[
              styles.stateCard,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            ]}>
                <ActivityIndicator size="small" color={colors.secondaryAccent} />
                <Text style={[styles.stateBody, { color: colors.textSecondary }]}>Loading categories and shop defaults...</Text>
              </View>
            ) : loadError ? (
              <View
            style={[
              styles.stateCard,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            ]}>
                <Ionicons name="alert-circle-outline" size={30} color={errorColor} />
                <Text style={[styles.stateTitle, { color: colors.text }]}>Unable to Prepare Form</Text>
                <Text style={[styles.errorText, { color: errorColor }]}>{loadError}</Text>
                <AuthButton
                  label="Retry"
                  variant="secondary"
                  onPress={() => void loadFormSetup()}
                  accessibilityLabel="Retry loading categories"
                />
              </View>
            ) : (
              <ArtisanProductForm
                mode="create"
                categories={categories}
                initialValues={initialValues}
                submitLabel="Create Draft Product"
                onSubmit={handleCreate}
                submitting={submitting}
                submitAction={submitting ? 'save' : null}
                submitError={submitError}
              />
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Palette.warmIvory,
  },
  flex: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: Palette.border,
    backgroundColor: Palette.warmIvory,
  },
  iconButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconSpacer: {
    width: 38,
    height: 38,
  },
  topBarTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 21,
    color: Palette.charcoal,
  },
  disabled: {
    opacity: 0.5,
  },
  pressed: {
    opacity: 0.8,
  },
  scrollContent: {
    alignItems: 'center',
    padding: Spacing.lg,
    paddingBottom: Spacing.xxl,
  },
  innerColumn: {
    width: '100%',
    maxWidth: Math.min(MaxContentWidth, 640),
    gap: Spacing.lg,
  },
  headerBlock: {
    gap: 4,
  },
  subtitle: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    lineHeight: 20,
    color: Palette.textSecondary,
  },
  centeredWrapper: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  stateCard: {
    width: '100%',
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.md,
    ...CardShadow,
  },
  stateTitle: {
    fontFamily: FontFamilies.headingSemiBold,
    fontSize: 18,
    color: Palette.charcoal,
    textAlign: 'center',
  },
  stateBody: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    lineHeight: 20,
    color: Palette.textSecondary,
    textAlign: 'center',
  },
  errorText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    lineHeight: 20,
    color: Palette.error,
    textAlign: 'center',
  },
});
