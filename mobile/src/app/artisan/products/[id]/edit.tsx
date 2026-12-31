import { Ionicons } from '@expo/vector-icons';
import { Href, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  areStringArraysEqual,
  ArtisanProductForm,
  fetchAllPublicCategories,
  ProductFormInitialValues,
  ValidatedProductFormPayload,
} from '@/components/artisan/ArtisanProductForm';
import { ProductImagesManager } from '@/components/artisan/ProductImagesManager';
import { ProductStatusBadge } from '@/components/artisan/ProductStatusBadge';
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
import {
  getArtisanProduct,
  isEligibleArtisanShopUser,
  submitArtisanProduct,
  updateArtisanProduct,
} from '@/services/artisanProductsApi';
import {
  ArtisanProduct,
  ArtisanProductImage,
  ProductCategory,
  ProductStatus,
  UpdateArtisanProductInput,
} from '@/types/product';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function formatEditError(error: unknown, fallback: string): string {
  if (error instanceof ApiNetworkError) {
    return 'Could not reach the ArtisanConnect server. Your changes were not saved.';
  }
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return 'Your session has expired. Sign in again and retry.';
    }
    if (error.status === 403) {
      return error.message || 'An active approved artisan account is required to edit products.';
    }
    return error.message || fallback;
  }
  return fallback;
}

function nonEditableDescription(status: ProductStatus): string {
  switch (status) {
    case 'pending':
      return 'This product is currently pending moderation review and cannot be edited until a review decision is made.';
    case 'published':
      return 'Published products cannot be edited directly.';
    case 'archived':
      return 'Archived products cannot be edited.';
    default:
      return 'Only draft or rejected products can be edited.';
  }
}

function buildUpdateDiff(
  existing: ArtisanProduct,
  payload: ValidatedProductFormPayload
): UpdateArtisanProductInput {
  const diff: UpdateArtisanProductInput = {};

  if (payload.category_id !== existing.category_id) {
    diff.category_id = payload.category_id;
  }
  if (payload.name !== existing.name) {
    diff.name = payload.name;
  }
  if (payload.description !== existing.description) {
    diff.description = payload.description;
  }
  if (payload.base_price_etb !== existing.base_price_etb) {
    diff.base_price_etb = payload.base_price_etb;
  }
  if (payload.stock_quantity !== (existing.default_variant?.stock_quantity ?? 0)) {
    diff.stock_quantity = payload.stock_quantity;
  }
  if (payload.origin_region !== existing.origin_region) {
    diff.origin_region = payload.origin_region;
  }
  if (payload.craftsmanship !== (existing.craftsmanship ?? null)) {
    diff.craftsmanship = payload.craftsmanship;
  }
  if (!areStringArraysEqual(payload.materials, existing.materials ?? [])) {
    diff.materials = payload.materials;
  }
  if (!areStringArraysEqual(payload.specifications, existing.specifications ?? [])) {
    diff.specifications = payload.specifications;
  }
  if (payload.is_handmade !== existing.is_handmade) {
    diff.is_handmade = payload.is_handmade;
  }

  return diff;
}

export default function EditArtisanProductScreen() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const productId = Array.isArray(id) ? id[0] : id;
  const isValidProductId = Boolean(productId && UUID_REGEX.test(productId));

  const { isAuthenticated, user, artisanProfile, accessToken } = useAuth();
  const isShopEligible = isEligibleArtisanShopUser(user, artisanProfile);

  const colors = useThemeColors();
  const themeColors = colors as typeof colors & { error?: string };
  const errorColor = themeColors.error ?? Palette.error;

  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const initializedProductIdRef = useRef<string | null>(null);
  const submittingRef = useRef(false);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadNotFound, setLoadNotFound] = useState(false);
  const [product, setProduct] = useState<ArtisanProduct | null>(null);
  const [productImages, setProductImages] = useState<ArtisanProductImage[]>([]);
  const [imageBusy, setImageBusy] = useState(false);
  const [categories, setCategories] = useState<ProductCategory[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [submitAction, setSubmitAction] = useState<'save' | 'resubmit' | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);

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

  const loadProductAndCategories = useCallback(async () => {
    if (!isAuthenticated || !isShopEligible) {
      if (mountedRef.current) {
        setLoading(false);
      }
      return;
    }

    if (!isValidProductId || !productId) {
      if (mountedRef.current) {
        setLoading(false);
        setLoadNotFound(true);
        setLoadError('Invalid product identifier.');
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
    setLoadNotFound(false);

    try {
      const [productResult, categoriesResult] = await Promise.allSettled([
        getArtisanProduct(accessToken, productId),
        fetchAllPublicCategories(),
      ]);

      if (!mountedRef.current || seq !== loadSeqRef.current) {
        return;
      }

      if (productResult.status === 'rejected') {
        const reason = productResult.reason;
        if (reason instanceof ApiError && reason.status === 404) {
          setLoadNotFound(true);
          setLoadError('This product was not found in your shop.');
        } else {
          setLoadError(
            formatEditError(reason, 'Could not load this product for editing. Retry.')
          );
        }
        return;
      }

      if (categoriesResult.status === 'rejected') {
        setLoadError(
          formatEditError(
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

      initializedProductIdRef.current = productId;
      setProduct(productResult.value);
      setProductImages(productResult.value.images ?? []);
      setCategories(categoriesResult.value);
    } finally {
      if (mountedRef.current && seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [accessToken, isAuthenticated, isShopEligible, isValidProductId, productId]);

  useEffect(() => {
    if (productId && initializedProductIdRef.current === productId) {
      return;
    }
    void loadProductAndCategories();
  }, [loadProductAndCategories, productId]);

  // Keep uploaded image list synchronized on focus without resetting unsaved text edits.
  useFocusEffect(
    useCallback(() => {
      if (
        !isAuthenticated ||
        !isShopEligible ||
        !accessToken ||
        !productId ||
        initializedProductIdRef.current !== productId
      ) {
        return undefined;
      }

      let active = true;
      void getArtisanProduct(accessToken, productId)
        .then((fresh) => {
          if (active && mountedRef.current && !submittingRef.current) {
            setProductImages(fresh.images ?? []);
          }
        })
        .catch(() => {});

      return () => {
        active = false;
      };
    }, [accessToken, isAuthenticated, isShopEligible, productId])
  );

  const initialValues = useMemo<ProductFormInitialValues>(() => {
    if (!product) {
      return {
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
      };
    }

    return {
      categoryId: product.category_id,
      name: product.name,
      description: product.description,
      basePriceEtb: String(product.base_price_etb),
      stockQuantity: String(product.default_variant?.stock_quantity ?? 0),
      originRegion: product.origin_region,
      craftsmanship: product.craftsmanship ?? '',
      materialsText: (product.materials ?? []).join('\n'),
      specificationsText: (product.specifications ?? []).join('\n'),
      isHandmade: product.is_handmade,
    };
  }, [product]);

  const navigateBackToList = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/artisan/products' as Href);
    }
  };

  const handleSave = async (payload: ValidatedProductFormPayload) => {
    if (submittingRef.current || submitting || !product) return;
    if (!accessToken) {
      setSubmitError('Your session is not available. Sign in again and retry.');
      return;
    }

    const diff = buildUpdateDiff(product, payload);
    if (Object.keys(diff).length === 0) {
      setSubmitError(null);
      setInfoNotice('No changes to save.');
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setSubmitAction('save');
    setSubmitError(null);
    setInfoNotice(null);

    try {
      const updated = await updateArtisanProduct(accessToken, product.id, diff);
      if (!mountedRef.current) return;
      setProduct(updated);
      navigateBackToList();
    } catch (error) {
      if (!mountedRef.current) return;
      setSubmitError(formatEditError(error, 'Could not save product changes. Try again.'));
    } finally {
      submittingRef.current = false;
      if (mountedRef.current) {
        setSubmitting(false);
        setSubmitAction(null);
      }
    }
  };

  const handleSaveAndResubmit = async (payload: ValidatedProductFormPayload) => {
    if (submittingRef.current || submitting || !product) return;
    if (product.status !== 'rejected') {
      setSubmitError('Only rejected products can be resubmitted from this screen.');
      return;
    }
    if (productImages.length === 0) {
      setSubmitError(
        'At least one product photo must be uploaded before resubmitting for review.'
      );
      return;
    }
    if (!accessToken) {
      setSubmitError('Your session is not available. Sign in again and retry.');
      return;
    }

    const diff = buildUpdateDiff(product, payload);

    submittingRef.current = true;
    setSubmitting(true);
    setSubmitAction('resubmit');
    setSubmitError(null);
    setInfoNotice(null);

    let savedProduct = product;
    try {
      if (Object.keys(diff).length > 0) {
        savedProduct = await updateArtisanProduct(accessToken, product.id, diff);
        if (!mountedRef.current) return;
        setProduct(savedProduct);
      }

      await submitArtisanProduct(accessToken, savedProduct.id);
      if (!mountedRef.current) return;
      navigateBackToList();
    } catch (error) {
      if (!mountedRef.current) return;
      const baseMsg = formatEditError(
        error,
        'Could not resubmit product for review. Try again.'
      );
      if (savedProduct !== product) {
        setInfoNotice('Your product changes were saved, but resubmission did not complete.');
      }
      setSubmitError(baseMsg);
    } finally {
      submittingRef.current = false;
      if (mountedRef.current) {
        setSubmitting(false);
        setSubmitAction(null);
      }
    }
  };

  if (!isAuthenticated) {
    return null;
  }

  if (!isShopEligible) {
    return (
      <SafeAreaView
        testID="artisan-product-edit-screen"
        style={[styles.safeArea, { backgroundColor: colors.background }]}
        edges={['top']}>
        <View style={[styles.topBar, { backgroundColor: colors.background }]}>
          <Pressable
            onPress={navigateBackToList}
            style={({ pressed }) => [
              styles.iconButton,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Go back">
            <Ionicons name="chevron-back" size={22} color={colors.text} />
          </Pressable>
          <Text style={[styles.topBarTitle, { color: colors.text }]}>Edit Product</Text>
          <View style={styles.iconSpacer} />
        </View>
        <View style={styles.centeredWrapper}>
          <View
            style={[
              styles.stateCard,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
            ]}>
            <Ionicons name="shield-outline" size={32} color={colors.accent} />
            <Text style={[styles.stateTitle, { color: colors.text }]}>
              Approved Artisan Access Required
            </Text>
            <Text style={[styles.stateBody, { color: colors.textSecondary }]}>
              Only active accounts with an approved artisan profile can edit shop products.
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

  const isEditable =
    product !== null && (product.status === 'draft' || product.status === 'rejected');

  return (
    <SafeAreaView
      testID="artisan-product-edit-screen"
      style={[styles.safeArea, { backgroundColor: colors.background }]}
      edges={['top']}>
      <View style={[styles.topBar, { backgroundColor: colors.background }]}>
        <Pressable
          onPress={navigateBackToList}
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
        <Text style={[styles.topBarTitle, { color: colors.text }]}>
          Edit Product
        </Text>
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
            <TibebAccentStrip />

            {loading ? (
              <View
                style={[
                  styles.stateCard,
                  { backgroundColor: colors.backgroundElement, borderColor: colors.border },
                ]}>
                <ActivityIndicator size="small" color={colors.secondaryAccent} />
                <Text style={[styles.stateBody, { color: colors.textSecondary }]}>
                  Loading product details...
                </Text>
              </View>
            ) : loadError || !product ? (
              <View
                style={[
                  styles.stateCard,
                  { backgroundColor: colors.backgroundElement, borderColor: colors.border },
                ]}>
                <Ionicons name="alert-circle-outline" size={30} color={errorColor} />
                <Text style={[styles.stateTitle, { color: colors.text }]}>
                  Could Not Load Product
                </Text>
                <Text style={[styles.errorText, { color: errorColor }]}>
                  {loadError ?? 'Product details are unavailable.'}
                </Text>
                {!loadNotFound ? (
                  <AuthButton
                    label="Retry"
                    variant="secondary"
                    onPress={() => void loadProductAndCategories()}
                    accessibilityLabel="Retry loading product"
                  />
                ) : null}
                <AuthButton
                  label="Back to Shop"
                  variant={loadNotFound ? 'primary' : 'secondary'}
                  onPress={navigateBackToList}
                  accessibilityLabel="Back to shop management"
                />
              </View>
            ) : !isEditable ? (
              <View
                style={[
                  styles.stateCard,
                  { backgroundColor: colors.backgroundElement, borderColor: colors.border },
                ]}>
                <ProductStatusBadge status={product.status} />
                <Text style={[styles.stateTitle, { color: colors.text }]}>{product.name}</Text>
                <Text style={[styles.stateBody, { color: colors.textSecondary }]}>
                  {nonEditableDescription(product.status)}
                </Text>
                <AuthButton
                  label="Back to Shop"
                  variant="secondary"
                  onPress={navigateBackToList}
                  accessibilityLabel="Back to shop management"
                />
              </View>
            ) : (
              <>
                <View
                  style={[
                    styles.statusSummaryCard,
                    { backgroundColor: colors.backgroundElement, borderColor: colors.border },
                  ]}>
                  <View style={styles.statusSummaryRow}>
                    <Text style={[styles.statusSummaryLabel, { color: colors.text }]}>
                      Current Status
                    </Text>
                    <ProductStatusBadge status={product.status} />
                  </View>
                  <Text style={[styles.statusSummaryHint, { color: colors.textSecondary }]}>
                    {product.status === 'rejected'
                      ? 'Update the product details below, then save changes or save and resubmit for review.'
                      : 'Update your draft details below. Protected fields and slug remain managed by the server.'}
                  </Text>
                </View>

                {product.status === 'rejected' ? (
                  <View
                    style={[
                      styles.rejectionCard,
                      { backgroundColor: colors.backgroundSelected, borderColor: colors.border },
                    ]}>
                    <View style={styles.rejectionHeader}>
                      <Ionicons name="alert-circle" size={18} color={errorColor} />
                      <Text style={[styles.rejectionTitle, { color: errorColor }]}>
                        Rejection Reason
                      </Text>
                    </View>
                    <Text style={[styles.rejectionBody, { color: colors.text }]}>
                      {product.rejection_reason?.trim()
                        ? product.rejection_reason
                        : 'No specific rejection reason was provided by the reviewer.'}
                    </Text>
                  </View>
                ) : null}

                <ProductImagesManager
                  productId={product.id}
                  productName={product.name}
                  accessToken={accessToken}
                  images={productImages}
                  editable={isEditable}
                  parentBusy={submitting}
                  onApplyServerImages={(nextImages) => {
                    setProductImages(nextImages);
                    setSubmitError(null);
                  }}
                  onBusyChange={setImageBusy}
                />

                <ArtisanProductForm
                  mode="edit"
                  categories={categories}
                  inactiveCategory={
                    categories.some((cat) => cat.id === product.category_id)
                      ? null
                      : product.category
                  }
                  initialValues={initialValues}
                  submitLabel="Save Changes"
                  onSubmit={handleSave}
                  resubmitLabel={
                    product.status === 'rejected'
                      ? 'Save & Resubmit for Review'
                      : undefined
                  }
                  onResubmit={
                    product.status === 'rejected' ? handleSaveAndResubmit : undefined
                  }
                  resubmitDisabled={
                    product.status === 'rejected' &&
                    (productImages.length === 0 || imageBusy)
                  }
                  resubmitDisabledNotice={
                    product.status === 'rejected' && productImages.length === 0
                      ? 'Upload at least 1 product photo above before resubmitting for review. You can still save draft edits anytime.'
                      : null
                  }
                  submitting={submitting || imageBusy}
                  submitAction={submitAction}
                  submitError={submitError}
                  infoNotice={infoNotice}
                />
              </>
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
  statusSummaryCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.lg,
    gap: Spacing.sm,
    ...CardShadow,
  },
  statusSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  statusSummaryLabel: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.charcoal,
  },
  statusSummaryHint: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 18,
    color: Palette.textSecondary,
  },
  rejectionCard: {
    backgroundColor: Palette.terracottaSoft,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.lg,
    gap: Spacing.xs,
  },
  rejectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  rejectionTitle: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.error,
  },
  rejectionBody: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    lineHeight: 20,
    color: Palette.charcoal,
  },
});
