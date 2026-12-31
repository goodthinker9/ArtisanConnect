import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import { AuthTextField } from '@/components/auth/AuthTextField';
import {
  CardShadow,
  FontFamilies,
  Palette,
  Radius,
  Spacing,
} from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';
import { MAX_PRODUCT_STOCK_QUANTITY } from '@/services/artisanProductsApi';
import { listPublicCategories } from '@/services/categoriesApi';
import { ProductCategory } from '@/types/product';

export interface ProductFormInitialValues {
  categoryId: string;
  name: string;
  description: string;
  basePriceEtb: string;
  stockQuantity: string;
  originRegion: string;
  craftsmanship: string;
  materialsText: string;
  specificationsText: string;
  isHandmade: boolean;
}

export interface ValidatedProductFormPayload {
  category_id: string;
  name: string;
  description: string;
  base_price_etb: number;
  stock_quantity: number;
  origin_region: string;
  craftsmanship: string | null;
  materials: string[];
  specifications: string[];
  is_handmade: boolean;
}

interface ProductFormErrors {
  category_id?: string;
  name?: string;
  description?: string;
  base_price_etb?: string;
  stock_quantity?: string;
  origin_region?: string;
  craftsmanship?: string;
  materials?: string;
  specifications?: string;
}

interface ArtisanProductFormProps {
  mode: 'create' | 'edit';
  categories: ProductCategory[];
  inactiveCategory?: { id: string; name: string } | null;
  initialValues: ProductFormInitialValues;
  submitLabel: string;
  onSubmit: (payload: ValidatedProductFormPayload) => Promise<void>;
  resubmitLabel?: string;
  onResubmit?: (payload: ValidatedProductFormPayload) => Promise<void>;
  resubmitDisabled?: boolean;
  resubmitDisabledNotice?: string | null;
  submitting: boolean;
  submitAction: 'save' | 'resubmit' | null;
  submitError: string | null;
  infoNotice?: string | null;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const POSITIVE_PRICE_REGEX = /^\d+(\.\d+)?$/;
const WHOLE_NUMBER_REGEX = /^\d+$/;
const MAX_PRICE_ETB = 100000000;
const MAX_LIST_ITEMS = 50;
const MAX_MATERIAL_LENGTH = 120;
const MAX_SPEC_LENGTH = 200;

export async function fetchAllPublicCategories(): Promise<ProductCategory[]> {
  const firstPage = await listPublicCategories(1, 50);
  const all = [...firstPage.categories];
  const totalPages = Math.min(firstPage.pagination.total_pages, 10);

  for (let page = 2; page <= totalPages; page += 1) {
    const nextPage = await listPublicCategories(page, 50);
    all.push(...nextPage.categories);
  }

  const seen = new Set<string>();
  return all.filter((cat) => {
    if (!cat.is_active || seen.has(cat.id)) return false;
    seen.add(cat.id);
    return true;
  });
}

function parseLineItems(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

export function areStringArraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function validateValues(
  values: ProductFormInitialValues,
  categories: ProductCategory[]
): { errors: ProductFormErrors; payload: ValidatedProductFormPayload | null } {
  const errors: ProductFormErrors = {};

  const categoryId = values.categoryId.trim();
  const isActiveCategory = categories.some((cat) => cat.id === categoryId);
  if (!categoryId || !UUID_REGEX.test(categoryId)) {
    errors.category_id = 'Please select an active category.';
  } else if (!isActiveCategory) {
    errors.category_id = 'Please select an active category from the list.';
  }

  const name = values.name.trim();
  if (!name) {
    errors.name = 'Product name is required.';
  } else if (name.length < 2) {
    errors.name = 'Product name must be at least 2 characters.';
  } else if (name.length > 160) {
    errors.name = 'Product name cannot exceed 160 characters.';
  }

  const description = values.description.trim();
  if (!description) {
    errors.description = 'Product description is required.';
  } else if (description.length > 4000) {
    errors.description = 'Product description cannot exceed 4000 characters.';
  }

  const priceRaw = values.basePriceEtb.trim();
  const parsedPrice = Number(priceRaw);
  if (!priceRaw) {
    errors.base_price_etb = 'Base price in ETB is required.';
  } else if (
    !POSITIVE_PRICE_REGEX.test(priceRaw) ||
    !Number.isFinite(parsedPrice) ||
    parsedPrice <= 0
  ) {
    errors.base_price_etb = 'Enter a valid positive price in ETB.';
  } else if (parsedPrice > MAX_PRICE_ETB) {
    errors.base_price_etb = 'Price exceeds the maximum allowed value.';
  }

  const stockRaw = values.stockQuantity.trim();
  const parsedStock = Number(stockRaw);
  if (!stockRaw) {
    errors.stock_quantity = 'Stock quantity is required (enter 0 to save a draft without stock).';
  } else if (
    !WHOLE_NUMBER_REGEX.test(stockRaw) ||
    !Number.isSafeInteger(parsedStock) ||
    parsedStock < 0
  ) {
    errors.stock_quantity = 'Enter a whole number stock quantity (0 or greater).';
  } else if (parsedStock > MAX_PRODUCT_STOCK_QUANTITY) {
    errors.stock_quantity = 'Stock quantity cannot exceed 1,000,000.';
  }

  const originRegion = values.originRegion.trim();
  if (!originRegion) {
    errors.origin_region = 'Origin region is required.';
  } else if (originRegion.length < 2) {
    errors.origin_region = 'Origin region must be at least 2 characters.';
  } else if (originRegion.length > 80) {
    errors.origin_region = 'Origin region cannot exceed 80 characters.';
  }

  const craftsmanshipTrimmed = values.craftsmanship.trim();
  if (craftsmanshipTrimmed.length > 1000) {
    errors.craftsmanship = 'Craftsmanship notes cannot exceed 1000 characters.';
  }

  const materials = parseLineItems(values.materialsText);
  if (materials.length > MAX_LIST_ITEMS) {
    errors.materials = `Materials cannot exceed ${MAX_LIST_ITEMS} items.`;
  } else if (materials.some((item) => item.length > MAX_MATERIAL_LENGTH)) {
    errors.materials = `Each material item cannot exceed ${MAX_MATERIAL_LENGTH} characters.`;
  }

  const specifications = parseLineItems(values.specificationsText);
  if (specifications.length > MAX_LIST_ITEMS) {
    errors.specifications = `Specifications cannot exceed ${MAX_LIST_ITEMS} items.`;
  } else if (specifications.some((item) => item.length > MAX_SPEC_LENGTH)) {
    errors.specifications = `Each specification item cannot exceed ${MAX_SPEC_LENGTH} characters.`;
  }

  if (Object.values(errors).some(Boolean)) {
    return { errors, payload: null };
  }

  return {
    errors: {},
    payload: {
      category_id: categoryId,
      name,
      description,
      base_price_etb: parsedPrice,
      stock_quantity: parsedStock,
      origin_region: originRegion,
      craftsmanship: craftsmanshipTrimmed.length > 0 ? craftsmanshipTrimmed : null,
      materials,
      specifications,
      is_handmade: values.isHandmade,
    },
  };
}

export function ArtisanProductForm({
  mode,
  categories,
  inactiveCategory,
  initialValues,
  submitLabel,
  onSubmit,
  resubmitLabel,
  onResubmit,
  resubmitDisabled = false,
  resubmitDisabledNotice,
  submitting,
  submitAction,
  submitError,
  infoNotice,
}: ArtisanProductFormProps) {
  const colors = useThemeColors();
  const errorColor = (colors as { error?: string }).error ?? Palette.error;

  const [categoryId, setCategoryId] = useState(initialValues.categoryId);
  const [name, setName] = useState(initialValues.name);
  const [description, setDescription] = useState(initialValues.description);
  const [basePriceEtb, setBasePriceEtb] = useState(initialValues.basePriceEtb);
  const [stockQuantity, setStockQuantity] = useState(initialValues.stockQuantity);
  const [originRegion, setOriginRegion] = useState(initialValues.originRegion);
  const [craftsmanship, setCraftsmanship] = useState(initialValues.craftsmanship);
  const [materialsText, setMaterialsText] = useState(initialValues.materialsText);
  const [specificationsText, setSpecificationsText] = useState(
    initialValues.specificationsText
  );
  const [isHandmade, setIsHandmade] = useState(initialValues.isHandmade);

  const [errors, setErrors] = useState<ProductFormErrors>({});
  const [categoryModalVisible, setCategoryModalVisible] = useState(false);

  useEffect(() => {
    setCategoryId(initialValues.categoryId);
    setName(initialValues.name);
    setDescription(initialValues.description);
    setBasePriceEtb(initialValues.basePriceEtb);
    setStockQuantity(initialValues.stockQuantity);
    setOriginRegion(initialValues.originRegion);
    setCraftsmanship(initialValues.craftsmanship);
    setMaterialsText(initialValues.materialsText);
    setSpecificationsText(initialValues.specificationsText);
    setIsHandmade(initialValues.isHandmade);
    setErrors({});
  }, [initialValues]);

  const clearFieldError = (field: keyof ProductFormErrors) => {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const selectedActiveCategory = categories.find((cat) => cat.id === categoryId);
  const isCurrentCategoryInactive =
    Boolean(inactiveCategory) &&
    categoryId === inactiveCategory?.id &&
    !selectedActiveCategory;

  const selectedCategoryLabel = selectedActiveCategory
    ? selectedActiveCategory.name
    : isCurrentCategoryInactive && inactiveCategory
      ? `${inactiveCategory.name} (inactive)`
      : 'Select a category';

  const handleAction = (action: 'save' | 'resubmit') => {
    if (submitting) return;
    Keyboard.dismiss();

    const { errors: nextErrors, payload } = validateValues(
      {
        categoryId,
        name,
        description,
        basePriceEtb,
        stockQuantity,
        originRegion,
        craftsmanship,
        materialsText,
        specificationsText,
        isHandmade,
      },
      categories
    );

    if (action === 'resubmit' && payload && payload.stock_quantity < 1) {
      nextErrors.stock_quantity =
        'Add at least 1 unit of stock before submitting this product for review.';
      setErrors(nextErrors);
      return;
    }

    setErrors(nextErrors);
    if (!payload) return;

    if (action === 'resubmit' && onResubmit) {
      void onResubmit(payload);
    } else {
      void onSubmit(payload);
    }
  };

  return (
    <View
      testID="artisan-product-form-card"
      style={[styles.card, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
      {/* Category Selector */}
      <View style={styles.fieldGroup}>
        <Text style={[styles.label, { color: colors.text }]}>Category *</Text>
        <Pressable
          testID="category-picker"
          onPress={() => {
            if (submitting) return;
            Keyboard.dismiss();
            setCategoryModalVisible(true);
          }}
          disabled={submitting}
          style={({ pressed }) => [
            styles.pickerButton,
            { backgroundColor: colors.backgroundSelected, borderColor: colors.border },
            errors.category_id && [
              styles.inputError,
              { borderColor: errorColor, backgroundColor: colors.backgroundSelected },
            ],
            pressed && !submitting && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Select product category">
          <Text
            style={[
              styles.pickerText,
              { color: colors.text },
              !selectedActiveCategory &&
                !isCurrentCategoryInactive && [
                  styles.pickerPlaceholder,
                  { color: colors.textSecondary },
                ],
            ]}
            numberOfLines={1}>
            {selectedCategoryLabel}
          </Text>
          <Ionicons name="chevron-down" size={18} color={colors.textSecondary} />
        </Pressable>

        {errors.category_id ? (
          <Text style={[styles.errorText, { color: errorColor }]}>{errors.category_id}</Text>
        ) : isCurrentCategoryInactive && inactiveCategory ? (
          <Text style={[styles.warningText, { color: colors.accent }]}>
            Current category "{inactiveCategory.name}" is inactive. Choose an active category before saving.
          </Text>
        ) : (
          <Text style={[styles.helperText, { color: colors.textSecondary }]}>
            {mode === 'create'
              ? 'Choose the marketplace category for this product.'
              : 'Loaded from active catalog categories.'}
          </Text>
        )}
      </View>

      <AuthTextField
        label="Product Name *"
        value={name}
        onChangeText={(text) => {
          setName(text);
          clearFieldError('name');
        }}
        placeholder="Handwoven Tibeb Cotton Scarf"
        autoCapitalize="words"
        editable={!submitting}
        error={errors.name}
        helperText="2 to 160 characters. URL slug is generated automatically by the server."
      />

      {/* Description (multiline) */}
      <View style={styles.fieldGroup}>
        <Text style={[styles.label, { color: colors.text }]}>Description *</Text>
        <View
          testID="description-input-box"
          style={[
            styles.multilineBox,
            { backgroundColor: colors.backgroundSelected, borderColor: colors.border },
            errors.description && [
              styles.inputError,
              { borderColor: errorColor, backgroundColor: colors.backgroundSelected },
            ],
          ]}>
          <TextInput
            testID="description-input"
            value={description}
            onChangeText={(text) => {
              setDescription(text);
              clearFieldError('description');
            }}
            placeholder="Describe the design, texture, dimensions, and intended use."
            placeholderTextColor={colors.textSecondary}
            multiline
            numberOfLines={4}
            textAlignVertical="top"
            editable={!submitting}
            style={[styles.multilineInput, { color: colors.text }]}
            accessibilityLabel="Product description"
          />
        </View>
        {errors.description ? (
          <Text style={[styles.errorText, { color: errorColor }]}>{errors.description}</Text>
        ) : (
          <Text style={[styles.helperText, { color: colors.textSecondary }]}>Required. Up to 4,000 characters.</Text>
        )}
      </View>

      <AuthTextField
        label="Base Price (ETB) *"
        value={basePriceEtb}
        onChangeText={(text) => {
          setBasePriceEtb(text);
          clearFieldError('base_price_etb');
        }}
        placeholder="1850"
        keyboardType="decimal-pad"
        editable={!submitting}
        error={errors.base_price_etb}
        helperText="Enter a positive amount in Ethiopian Birr (ETB)."
      />

      <AuthTextField
        label="Stock quantity *"
        value={stockQuantity}
        onChangeText={(text) => {
          setStockQuantity(text);
          clearFieldError('stock_quantity');
        }}
        placeholder="0"
        keyboardType="number-pad"
        editable={!submitting}
        error={errors.stock_quantity}
        helperText="Whole numbers from 0 to 1,000,000. Drafts can save with 0 stock; at least 1 unit is required before submitting for review."
      />

      <AuthTextField
        label="Origin Region *"
        value={originRegion}
        onChangeText={(text) => {
          setOriginRegion(text);
          clearFieldError('origin_region');
        }}
        placeholder="Addis Ababa"
        autoCapitalize="words"
        editable={!submitting}
        error={errors.origin_region}
        helperText="2 to 80 characters."
      />

      {/* Craftsmanship (optional multiline) */}
      <View style={styles.fieldGroup}>
        <Text style={[styles.label, { color: colors.text }]}>Craftsmanship</Text>
        <View
          testID="craftsmanship-input-box"
          style={[
            styles.multilineBox,
            { backgroundColor: colors.backgroundSelected, borderColor: colors.border },
            errors.craftsmanship && [
              styles.inputError,
              { borderColor: errorColor, backgroundColor: colors.backgroundSelected },
            ],
          ]}>
          <TextInput
            value={craftsmanship}
            onChangeText={(text) => {
              setCraftsmanship(text);
              clearFieldError('craftsmanship');
            }}
            placeholder="Traditional pit-loom weaving technique, finishing method, or heritage notes."
            placeholderTextColor={colors.textSecondary}
            multiline
            numberOfLines={3}
            textAlignVertical="top"
            editable={!submitting}
            style={[styles.multilineInput, styles.multilineShort, { color: colors.text }]}
            accessibilityLabel="Craftsmanship notes"
          />
        </View>
        {errors.craftsmanship ? (
          <Text style={[styles.errorText, { color: errorColor }]}>{errors.craftsmanship}</Text>
        ) : (
          <Text style={[styles.helperText, { color: colors.textSecondary }]}>Optional. Up to 1,000 characters.</Text>
        )}
      </View>

      {/* Materials (optional multiline, one per line) */}
      <View style={styles.fieldGroup}>
        <Text style={[styles.label, { color: colors.text }]}>Materials</Text>
        <View
          testID="materials-input-box"
          style={[
            styles.multilineBox,
            { backgroundColor: colors.backgroundSelected, borderColor: colors.border },
            errors.materials && [
              styles.inputError,
              { borderColor: errorColor, backgroundColor: colors.backgroundSelected },
            ],
          ]}>
          <TextInput
            value={materialsText}
            onChangeText={(text) => {
              setMaterialsText(text);
              clearFieldError('materials');
            }}
            placeholder={'Spun Ethiopian cotton\nNatural indigo dye'}
            placeholderTextColor={colors.textSecondary}
            multiline
            numberOfLines={3}
            textAlignVertical="top"
            editable={!submitting}
            style={[styles.multilineInput, styles.multilineShort, { color: colors.text }]}
            accessibilityLabel="Materials list"
          />
        </View>
        {errors.materials ? (
          <Text style={[styles.errorText, { color: errorColor }]}>{errors.materials}</Text>
        ) : (
          <Text style={[styles.helperText, { color: colors.textSecondary }]}>
            Optional. Enter one material per line (up to 50 items, 120 chars each).
          </Text>
        )}
      </View>

      {/* Specifications (optional multiline, one per line) */}
      <View style={styles.fieldGroup}>
        <Text style={[styles.label, { color: colors.text }]}>Specifications</Text>
        <View
          testID="specifications-input-box"
          style={[
            styles.multilineBox,
            { backgroundColor: colors.backgroundSelected, borderColor: colors.border },
            errors.specifications && [
              styles.inputError,
              { borderColor: errorColor, backgroundColor: colors.backgroundSelected },
            ],
          ]}>
          <TextInput
            value={specificationsText}
            onChangeText={(text) => {
              setSpecificationsText(text);
              clearFieldError('specifications');
            }}
            placeholder={'Dimensions: 200 cm x 75 cm\nCare: Hand wash cold'}
            placeholderTextColor={colors.textSecondary}
            multiline
            numberOfLines={3}
            textAlignVertical="top"
            editable={!submitting}
            style={[styles.multilineInput, styles.multilineShort, { color: colors.text }]}
            accessibilityLabel="Product specifications"
          />
        </View>
        {errors.specifications ? (
          <Text style={[styles.errorText, { color: errorColor }]}>{errors.specifications}</Text>
        ) : (
          <Text style={[styles.helperText, { color: colors.textSecondary }]}>
            Optional. Enter one specification per line (up to 50 items, 200 chars each).
          </Text>
        )}
      </View>

      {/* Handmade Toggle */}
      <View style={styles.switchRow}>
        <View style={styles.switchCopy}>
          <Text style={[styles.label, { color: colors.text }]}>Handmade Product</Text>
          <Text style={[styles.helperText, { color: colors.textSecondary }]}>
            Indicate whether this piece is crafted by hand.
          </Text>
        </View>
        <Switch
          value={isHandmade}
          onValueChange={setIsHandmade}
          disabled={submitting}
          trackColor={{ false: colors.border, true: colors.secondaryAccent }}
          thumbColor={Palette.surface}
          accessibilityLabel="Handmade product"
          accessibilityState={{ checked: isHandmade, disabled: submitting }}
        />
      </View>

      {infoNotice ? (
        <View
          testID="info-banner"
          style={[styles.infoBanner, { backgroundColor: colors.backgroundSelected, borderColor: colors.border }]}>
          <Text style={[styles.infoBannerText, { color: colors.text }]}>{infoNotice}</Text>
        </View>
      ) : null}

      {submitError ? (
        <View
          testID="error-banner"
          style={[styles.errorBanner, { backgroundColor: colors.backgroundSelected, borderColor: errorColor }]}>
          <Text style={[styles.errorBannerText, { color: errorColor }]}>{submitError}</Text>
        </View>
      ) : null}

      {/* Primary Action */}
      <Pressable
        testID="primary-submit-button"
        onPress={() => handleAction('save')}
        disabled={submitting}
        style={({ pressed }) => [
          styles.primaryButton,
          { backgroundColor: colors.secondaryAccent },
          submitting && styles.buttonDisabled,
          pressed && !submitting && styles.buttonPressed,
        ]}
        accessibilityRole="button"
        accessibilityLabel={submitLabel}
        accessibilityState={{ disabled: submitting, busy: submitAction === 'save' }}>
        {submitAction === 'save' && submitting ? (
          <ActivityIndicator size="small" color={Palette.surface} />
        ) : (
          <View style={styles.buttonContent}>
            <Ionicons
              name={mode === 'create' ? 'add-circle-outline' : 'save-outline'}
              size={18}
              color={Palette.surface}
            />
            <Text style={[styles.primaryButtonText, { color: Palette.surface }]}>{submitLabel}</Text>
          </View>
        )}
      </Pressable>

      {/* Optional Resubmit Action for Rejected Products */}
      {resubmitLabel && onResubmit ? (
        <>
          {resubmitDisabledNotice ? (
            <View
              testID="warning-banner"
              style={[styles.warningBanner, { backgroundColor: colors.backgroundSelected, borderColor: colors.accent }]}>
              <Text style={[styles.warningBannerText, { color: colors.accent }]}>{resubmitDisabledNotice}</Text>
            </View>
          ) : null}
          <Pressable
            testID="resubmit-button"
            onPress={() => handleAction('resubmit')}
            disabled={submitting || resubmitDisabled}
            style={({ pressed }) => [
              styles.resubmitButton,
              { backgroundColor: colors.accent },
              (submitting || resubmitDisabled) && styles.buttonDisabled,
              pressed && !submitting && !resubmitDisabled && styles.buttonPressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={resubmitLabel}
            accessibilityState={{
              disabled: submitting || resubmitDisabled,
              busy: submitAction === 'resubmit',
            }}>
            {submitAction === 'resubmit' && submitting ? (
              <ActivityIndicator size="small" color={Palette.surface} />
            ) : (
              <View style={styles.buttonContent}>
                <Ionicons name="send-outline" size={17} color={Palette.surface} />
                <Text style={[styles.primaryButtonText, { color: Palette.surface }]}>{resubmitLabel}</Text>
              </View>
            )}
          </Pressable>
        </>
      ) : null}

      {/* Category Selection Modal */}
      <Modal
        visible={categoryModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setCategoryModalVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View
            testID="category-modal-sheet"
            style={[styles.modalSheet, { backgroundColor: colors.backgroundElement }]}>
            <View
              testID="category-modal-header"
              style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Select Category</Text>
              <Pressable
                onPress={() => setCategoryModalVisible(false)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Close category selector">
                <Ionicons name="close" size={22} color={colors.text} />
              </Pressable>
            </View>

            <ScrollView
              style={styles.modalScroll}
              contentContainerStyle={styles.modalList}
              showsVerticalScrollIndicator={false}>
              {categories.map((cat) => {
                const selected = cat.id === categoryId;
                return (
                  <Pressable
                    key={cat.id}
                    onPress={() => {
                      setCategoryId(cat.id);
                      clearFieldError('category_id');
                      setCategoryModalVisible(false);
                    }}
                    style={({ pressed }) => [
                      styles.modalOption,
                      { backgroundColor: colors.backgroundSelected, borderColor: colors.border },
                      selected && [
                        styles.modalOptionSelected,
                        { backgroundColor: colors.backgroundSelected, borderColor: colors.secondaryAccent },
                      ],
                      pressed && styles.pressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={cat.name}>
                    <View style={styles.modalOptionCopy}>
                      <Text
                        style={[
                          styles.modalOptionTitle,
                          { color: colors.text },
                          selected && [
                            styles.modalOptionTitleSelected,
                            { color: colors.secondaryAccent },
                          ],
                        ]}>
                        {cat.name}
                      </Text>
                      {cat.description ? (
                        <Text style={[styles.modalOptionDesc, { color: colors.textSecondary }]} numberOfLines={2}>
                          {cat.description}
                        </Text>
                      ) : null}
                    </View>
                    {selected ? (
                      <Ionicons
                        name="checkmark-circle"
                        size={20}
                        color={colors.secondaryAccent}
                      />
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.lg,
    gap: Spacing.md,
    ...CardShadow,
  },
  fieldGroup: {
    gap: 5,
  },
  label: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13,
    color: Palette.charcoal,
  },
  pickerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    backgroundColor: Palette.warmIvory,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.md,
    minHeight: 46,
    paddingHorizontal: Spacing.md,
  },
  pickerText: {
    flex: 1,
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14.5,
    color: Palette.charcoal,
  },
  pickerPlaceholder: {
    color: Palette.textMuted,
  },
  multilineBox: {
    backgroundColor: Palette.warmIvory,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  multilineInput: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14.5,
    lineHeight: 20,
    color: Palette.charcoal,
    minHeight: 96,
  },
  multilineShort: {
    minHeight: 74,
  },
  inputError: {
    borderColor: Palette.error,
    backgroundColor: Palette.warmIvory,
  },
  errorText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
    color: Palette.error,
  },
  warningText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
    color: Palette.terracottaDark,
  },
  helperText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    color: Palette.textSecondary,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
    paddingVertical: Spacing.xs,
  },
  switchCopy: {
    flex: 1,
    gap: 2,
  },
  infoBanner: {
    backgroundColor: Palette.forestGreenSoft,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.md,
  },
  infoBannerText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    lineHeight: 18,
    color: Palette.forestGreenDark,
  },
  errorBanner: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.md,
  },
  errorBannerText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 18,
    color: Palette.error,
  },
  primaryButton: {
    minHeight: 50,
    borderRadius: Radius.pill,
    backgroundColor: Palette.forestGreen,
    paddingHorizontal: Spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.xs,
  },
  resubmitButton: {
    minHeight: 50,
    borderRadius: Radius.pill,
    backgroundColor: Palette.terracotta,
    paddingHorizontal: Spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
  },
  primaryButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15,
    color: Palette.surface,
  },
  buttonDisabled: {
    opacity: 0.55,
  },
  warningBanner: {
    backgroundColor: Palette.terracottaSoft,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.terracotta,
    padding: Spacing.sm,
  },
  warningBannerText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
    lineHeight: 18,
    color: Palette.charcoal,
  },
  buttonPressed: {
    opacity: 0.85,
  },
  pressed: {
    opacity: 0.75,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(41, 40, 36, 0.45)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: Palette.surface,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    maxHeight: '72%',
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.xl,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: Palette.border,
  },
  modalTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 19,
    color: Palette.charcoal,
  },
  modalScroll: {
    paddingHorizontal: Spacing.lg,
  },
  modalList: {
    paddingTop: Spacing.md,
    gap: Spacing.sm,
    paddingBottom: Spacing.lg,
  },
  modalOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
    padding: Spacing.md,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.warmIvory,
  },
  modalOptionSelected: {
    backgroundColor: Palette.forestGreenSoft,
    borderColor: Palette.forestGreen,
  },
  modalOptionCopy: {
    flex: 1,
    gap: 2,
  },
  modalOptionTitle: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14.5,
    color: Palette.charcoal,
  },
  modalOptionTitleSelected: {
    color: Palette.forestGreenDark,
  },
  modalOptionDesc: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
    color: Palette.textSecondary,
  },
});
