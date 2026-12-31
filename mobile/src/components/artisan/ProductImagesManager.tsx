import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { Image } from 'expo-image';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  CardShadow,
  FontFamilies,
  Palette,
  Radius,
  Spacing,
} from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';
import { ApiError, ApiNetworkError } from '@/lib/api';
import {
  deleteArtisanProductImage,
  inferProductImageMimeType,
  MAX_PRODUCT_IMAGES_PER_PRODUCT,
  setPrimaryArtisanProductImage,
  uploadArtisanProductImage,
  validateProductImageFile,
} from '@/services/artisanProductsApi';
import { ArtisanProductImage, UploadProductImageFile } from '@/types/product';

interface PendingProductImage {
  localId: string;
  uri: string;
  name: string;
  size: number | null;
  mimeType: string;
  altText: string;
  status: 'ready' | 'uploading' | 'failed';
  error: string | null;
  canRetry: boolean;
}

interface ProductImagesManagerProps {
  productId: string;
  productName: string;
  accessToken: string | null;
  images: ArtisanProductImage[];
  editable: boolean;
  parentBusy?: boolean;
  onApplyServerImages: (images: ArtisanProductImage[]) => void;
  onRefreshProduct?: () => Promise<void>;
  onBusyChange?: (busy: boolean) => void;
}

const PICKER_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

function formatBytes(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) {
    return 'Size unknown';
  }
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatImageError(error: unknown, fallback: string): string {
  if (error instanceof ApiNetworkError) {
    return error.message || 'Could not reach the ArtisanConnect server.';
  }
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return 'Your session has expired. Sign in again and retry.';
    }
    return error.message || fallback;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

export function ProductImagesManager({
  productId,
  productName,
  accessToken,
  images,
  editable,
  parentBusy = false,
  onApplyServerImages,
  onRefreshProduct,
  onBusyChange,
}: ProductImagesManagerProps) {
  const colors = useThemeColors();
  const errorColor =
    (colors as { error?: string }).error ?? Palette.error;
  const mountedRef = useRef(true);
  const operationInFlightRef = useRef(false);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const localIdSeqRef = useRef(0);

  const [pendingItems, setPendingItems] = useState<PendingProductImage[]>([]);
  const [picking, setPicking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [mutatingImageId, setMutatingImageId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [managerError, setManagerError] = useState<string | null>(null);
  const [brokenUploadedIds, setBrokenUploadedIds] = useState<Record<string, boolean>>({});
  const [previewTarget, setPreviewTarget] = useState<{
    uri: string;
    title: string;
  } | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      uploadAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    setPendingItems([]);
    setStatusNotice(null);
    setManagerError(null);
    setBrokenUploadedIds({});
    setPreviewTarget(null);
  }, [productId]);

  const isInternalBusy = uploading || mutatingImageId !== null || picking;

  useEffect(() => {
    onBusyChange?.(uploading || mutatingImageId !== null);
  }, [mutatingImageId, onBusyChange, uploading]);

  const sortedUploaded = useMemo(() => {
    return [...images].sort((a, b) => {
      if (a.display_order !== b.display_order) {
        return a.display_order - b.display_order;
      }
      return a.created_at.localeCompare(b.created_at);
    });
  }, [images]);

  const remainingSlots = Math.max(0, MAX_PRODUCT_IMAGES_PER_PRODUCT - sortedUploaded.length);
  const uploadableCount = useMemo(
    () =>
      pendingItems.filter(
        (item) =>
          item.canRetry && (item.status === 'ready' || item.status === 'failed')
      ).length,
    [pendingItems]
  );

  const controlsLocked = !editable || parentBusy || isInternalBusy;

  const handlePickImages = async () => {
    if (controlsLocked || operationInFlightRef.current) return;

    setManagerError(null);
    setStatusNotice(null);

    if (remainingSlots <= 0) {
      setManagerError(
        `This product already has the maximum of ${MAX_PRODUCT_IMAGES_PER_PRODUCT} uploaded photos. Remove an existing photo before adding another.`
      );
      return;
    }

    setPicking(true);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: PICKER_MIME_TYPES,
        copyToCacheDirectory: true,
        multiple: true,
      });

      if (!mountedRef.current || result.canceled) {
        return;
      }

      const assets = result.assets ?? [];
      if (assets.length === 0) {
        return;
      }

      const validPendingCount = pendingItems.filter((item) => item.canRetry).length;
      const availableToStage = Math.max(0, remainingSlots - validPendingCount);

      if (availableToStage === 0) {
        setManagerError(
          `You already have ${validPendingCount} photo(s) queued to upload, filling the remaining slots up to ${MAX_PRODUCT_IMAGES_PER_PRODUCT}. Upload or remove queued photos first.`
        );
        return;
      }

      const nextAdditions: PendingProductImage[] = [];
      let skippedForLimit = 0;

      for (const asset of assets) {
        const mimeType = inferProductImageMimeType(asset.name, asset.mimeType);
        const fileForCheck: UploadProductImageFile = {
          uri: asset.uri,
          name: asset.name,
          size: asset.size ?? null,
          mimeType,
        };
        const validationError = validateProductImageFile(fileForCheck);

        if (!validationError && nextAdditions.filter((a) => a.canRetry).length >= availableToStage) {
          skippedForLimit += 1;
          continue;
        }

        localIdSeqRef.current += 1;
        nextAdditions.push({
          localId: `pending-${localIdSeqRef.current}-${Date.now()}`,
          uri: asset.uri,
          name: asset.name,
          size: typeof asset.size === 'number' ? asset.size : null,
          mimeType,
          altText: '',
          status: validationError ? 'failed' : 'ready',
          error: validationError,
          canRetry: validationError === null,
        });
      }

      if (nextAdditions.length > 0) {
        setPendingItems((prev) => [...prev, ...nextAdditions]);
      }

      if (skippedForLimit > 0) {
        setStatusNotice(
          `Only ${availableToStage} more photo slot(s) remain (max ${MAX_PRODUCT_IMAGES_PER_PRODUCT} per product). ${skippedForLimit} extra selection(s) were skipped.`
        );
      }
    } catch {
      if (mountedRef.current) {
        setManagerError('Could not open the image picker. Try again.');
      }
    } finally {
      if (mountedRef.current) {
        setPicking(false);
      }
    }
  };

  const handleRemovePending = (localId: string) => {
    if (uploading || operationInFlightRef.current) return;
    setPendingItems((prev) => prev.filter((item) => item.localId !== localId));
  };

  const handleUpdatePendingAltText = (localId: string, text: string) => {
    setPendingItems((prev) =>
      prev.map((item) => (item.localId === localId ? { ...item, altText: text } : item))
    );
  };

  const runUploadQueue = async (targetItems: PendingProductImage[]) => {
    if (!editable || operationInFlightRef.current || parentBusy) return;
    if (!accessToken) {
      setManagerError('Your session is not available. Sign in again and retry.');
      return;
    }

    const queue = targetItems.filter(
      (item) => item.canRetry && (item.status === 'ready' || item.status === 'failed')
    );
    if (queue.length === 0) return;

    if (sortedUploaded.length >= MAX_PRODUCT_IMAGES_PER_PRODUCT) {
      setManagerError(
        `This product already has ${MAX_PRODUCT_IMAGES_PER_PRODUCT} uploaded photos.`
      );
      return;
    }

    operationInFlightRef.current = true;
    setUploading(true);
    setManagerError(null);
    setStatusNotice(null);

    uploadAbortRef.current?.abort();
    const controller = new AbortController();
    uploadAbortRef.current = controller;

    let uploadedCount = 0;
    let failedCount = 0;
    let latestServerImages: ArtisanProductImage[] | null = null;

    try {
      for (let i = 0; i < queue.length; i += 1) {
        if (!mountedRef.current || controller.signal.aborted) break;
        const currentItem = queue[i];
        setUploadProgress({ current: i + 1, total: queue.length });

        setPendingItems((prev) =>
          prev.map((item) =>
            item.localId === currentItem.localId
              ? { ...item, status: 'uploading', error: null }
              : item
          )
        );

        try {
          const result = await uploadArtisanProductImage(
            accessToken,
            productId,
            {
              uri: currentItem.uri,
              name: currentItem.name,
              size: currentItem.size,
              mimeType: currentItem.mimeType,
            },
            {
              alt_text: currentItem.altText.trim() || undefined,
            },
            controller.signal
          );

          if (!mountedRef.current) break;

          uploadedCount += 1;
          latestServerImages = result.images;
          onApplyServerImages(result.images);

          setPendingItems((prev) =>
            prev.filter((item) => item.localId !== currentItem.localId)
          );
        } catch (error) {
          if (!mountedRef.current) break;
          failedCount += 1;
          const message = formatImageError(
            error,
            'Could not upload this photo. Try again.'
          );
          const isCapError =
            error instanceof ApiError && error.code === 'MAX_PRODUCT_IMAGES_REACHED';

          setPendingItems((prev) =>
            prev.map((item) =>
              item.localId === currentItem.localId
                ? {
                    ...item,
                    status: 'failed',
                    error: message,
                    canRetry: !isCapError,
                  }
                : item
            )
          );
        }
      }

      if (mountedRef.current && latestServerImages && onRefreshProduct) {
        await onRefreshProduct();
      }

      if (mountedRef.current) {
        if (uploadedCount > 0 && failedCount === 0) {
          setStatusNotice(
            uploadedCount === 1
              ? '1 product photo uploaded successfully.'
              : `${uploadedCount} product photos uploaded successfully.`
          );
        } else if (uploadedCount > 0 && failedCount > 0) {
          setStatusNotice(
            `${uploadedCount} photo(s) uploaded. ${failedCount} failed — inspect individual errors below.`
          );
        } else if (failedCount > 0) {
          setManagerError(
            'Upload failed. Failed selections do not count toward submission eligibility.'
          );
        }
      }
    } finally {
      operationInFlightRef.current = false;
      if (mountedRef.current) {
        setUploading(false);
        setUploadProgress(null);
      }
    }
  };

  const handleSetPrimary = async (image: ArtisanProductImage) => {
    if (!editable || image.is_primary || operationInFlightRef.current || parentBusy) return;
    if (!accessToken) {
      setManagerError('Your session is not available. Sign in again and retry.');
      return;
    }

    operationInFlightRef.current = true;
    setMutatingImageId(image.id);
    setManagerError(null);
    setStatusNotice(null);

    try {
      const result = await setPrimaryArtisanProductImage(accessToken, productId, image.id);
      if (!mountedRef.current) return;
      onApplyServerImages(result.images);
      if (onRefreshProduct) {
        await onRefreshProduct();
      }
      if (mountedRef.current) {
        setStatusNotice('Primary product photo updated.');
      }
    } catch (error) {
      if (mountedRef.current) {
        setManagerError(
          formatImageError(error, 'Could not update the primary product photo.')
        );
      }
    } finally {
      operationInFlightRef.current = false;
      if (mountedRef.current) {
        setMutatingImageId(null);
      }
    }
  };

  const executeDeleteImage = async (image: ArtisanProductImage) => {
    if (!editable || operationInFlightRef.current || parentBusy) return;
    if (!accessToken) {
      setManagerError('Your session is not available. Sign in again and retry.');
      return;
    }

    operationInFlightRef.current = true;
    setMutatingImageId(image.id);
    setManagerError(null);
    setStatusNotice(null);

    try {
      const result = await deleteArtisanProductImage(accessToken, productId, image.id);
      if (!mountedRef.current) return;
      onApplyServerImages(result.images);
      if (onRefreshProduct) {
        await onRefreshProduct();
      }
      if (mountedRef.current) {
        setStatusNotice(
          result.images.length === 0
            ? 'Photo removed. Upload at least one photo before submitting for review.'
            : result.promoted_primary_image_id
              ? 'Photo removed and the next photo was set as primary.'
              : 'Product photo removed.'
        );
      }
    } catch (error) {
      if (mountedRef.current) {
        setManagerError(formatImageError(error, 'Could not remove this product photo.'));
      }
    } finally {
      operationInFlightRef.current = false;
      if (mountedRef.current) {
        setMutatingImageId(null);
      }
    }
  };

  const handleConfirmDelete = (image: ArtisanProductImage) => {
    if (!editable || operationInFlightRef.current || parentBusy || isInternalBusy) return;

    const isLast = sortedUploaded.length === 1;
    const message = isLast
      ? 'Removing this last photo will prevent submitting the product for admin review until you upload another photo.'
      : image.is_primary
        ? 'This is your primary photo. Removing it will automatically promote another uploaded photo to primary.'
        : 'Remove this photo from your product listing?';

    Alert.alert('Remove Product Photo?', message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          void executeDeleteImage(image);
        },
      },
    ]);
  };

  return (
    <View
      testID="product-images-card"
      style={[
        styles.card,
        { backgroundColor: colors.backgroundElement, borderColor: colors.border },
      ]}>
      <View style={styles.headerRow}>
        <View style={styles.headerText}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Product Photos</Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            {editable
              ? 'JPEG, PNG, or WebP · Max 5 MB each · At least 1 uploaded photo required for review'
              : 'Uploaded product photos (read-only in current status)'}
          </Text>
        </View>
        <View
          testID="product-images-count-pill"
          style={[
            styles.countPill,
            { backgroundColor: colors.backgroundSelected, borderColor: colors.secondaryAccent },
            sortedUploaded.length === 0 && [styles.countPillEmpty, { backgroundColor: colors.backgroundSelected, borderColor: colors.accent }],
          ]}>
          <Text
            style={[
              styles.countPillText,
              { color: colors.secondaryAccent },
              sortedUploaded.length === 0 && [styles.countPillTextEmpty, { color: colors.accent }],
            ]}>
            {sortedUploaded.length}/{MAX_PRODUCT_IMAGES_PER_PRODUCT} uploaded
          </Text>
        </View>
      </View>

      {statusNotice ? (
        <View
          testID="product-images-success-banner"
          style={[styles.successBanner, { backgroundColor: colors.backgroundSelected, borderColor: colors.border }]}>
          <Ionicons name="checkmark-circle" size={16} color={colors.secondaryAccent} />
          <Text style={[styles.successText, { color: colors.secondaryAccent }]}>{statusNotice}</Text>
        </View>
      ) : null}

      {managerError ? (
        <View
          testID="product-images-error-banner"
          style={[styles.errorBanner, { backgroundColor: colors.backgroundSelected, borderColor: errorColor }]}>
          <Ionicons name="alert-circle" size={16} color={errorColor} />
          <Text style={[styles.errorText, { color: errorColor }]}>{managerError}</Text>
        </View>
      ) : null}

      {/* Uploaded server-confirmed photos */}
      {sortedUploaded.length === 0 ? (
        <View
          testID="product-images-empty-notice"
          style={[styles.emptyNotice, { backgroundColor: colors.backgroundSelected, borderColor: colors.border }]}>
          <Ionicons name="images-outline" size={22} color={colors.accent} />
          <View style={styles.emptyNoticeCopy}>
            <Text style={[styles.emptyNoticeTitle, { color: colors.text }]}>No Uploaded Photos Yet</Text>
            <Text style={[styles.emptyNoticeBody, { color: colors.textSecondary }]}>
              At least 1 uploaded image is required before you can submit &ldquo;{productName}&rdquo;
              for admin review. Selecting local photos below does not count until uploaded.
            </Text>
          </View>
        </View>
      ) : (
        <View style={styles.uploadedList}>
          {sortedUploaded.map((img, index) => {
            const isBroken = Boolean(brokenUploadedIds[img.id]) || !img.image_url;
            const isMutatingThis = mutatingImageId === img.id;

            return (
              <View
                key={img.id}
                testID={`product-image-row-${img.id}`}
                style={[styles.uploadedRow, { backgroundColor: colors.backgroundSelected, borderColor: colors.border }]}>
                <Pressable
                  onPress={() => {
                    if (!isBroken) {
                      setPreviewTarget({
                        uri: img.image_url,
                        title: img.alt_text || `${productName} photo ${index + 1}`,
                      });
                    }
                  }}
                  style={[
                    styles.thumbWrapper,
                    { backgroundColor: colors.backgroundElement, borderColor: colors.border },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={`Preview uploaded photo ${index + 1}`}>
                  {isBroken ? (
                    <View style={[styles.brokenThumb, { backgroundColor: colors.backgroundSelected }]}>
                      <Ionicons name="image-outline" size={22} color={colors.textSecondary} />
                      <Text style={[styles.brokenThumbText, { color: colors.textSecondary }]}>Unavailable</Text>
                    </View>
                  ) : (
                    <Image
                      source={{ uri: img.image_url }}
                      style={styles.thumbImage}
                      contentFit="cover"
                      transition={150}
                      onError={() =>
                        setBrokenUploadedIds((prev) => ({ ...prev, [img.id]: true }))
                      }
                    />
                  )}
                </Pressable>

                <View style={styles.uploadedInfo}>
                  <View style={styles.badgeRow}>
                    {img.is_primary ? (
                      <View
                        testID={`product-image-primary-badge-${img.id}`}
                        style={[styles.primaryBadge, { backgroundColor: colors.secondaryAccent }]}>
                        <Ionicons name="star" size={11} color={Palette.surface} />
                        <Text style={[styles.primaryBadgeText, { color: Palette.surface }]}>Primary</Text>
                      </View>
                    ) : (
                      <View
                        testID={`product-image-order-badge-${img.id}`}
                        style={[
                          styles.orderBadge,
                          { backgroundColor: colors.backgroundElement, borderColor: colors.border },
                        ]}>
                        <Text style={[styles.orderBadgeText, { color: colors.textSecondary }]}>
                          Photo #{index + 1}
                        </Text>
                      </View>
                    )}
                    <Text style={[styles.metaText, { color: colors.textSecondary }]} numberOfLines={1}>
                      {formatBytes(img.file_size_bytes)}
                    </Text>
                  </View>

                  <Text style={[styles.altText, { color: colors.text }]} numberOfLines={2}>
                    {img.alt_text || productName}
                  </Text>

                  {editable ? (
                    <View style={styles.itemActionsRow}>
                      {!img.is_primary ? (
                        <Pressable
                          onPress={() => void handleSetPrimary(img)}
                          disabled={controlsLocked}
                          style={({ pressed }) => [
                            styles.smallOutlineBtn,
                            {
                              backgroundColor: colors.backgroundElement,
                              borderColor: colors.secondaryAccent,
                            },
                            controlsLocked && styles.disabled,
                            pressed && !controlsLocked && styles.pressed,
                          ]}
                          accessibilityRole="button"
                          accessibilityLabel={`Set photo ${index + 1} as primary`}>
                          {isMutatingThis ? (
                            <ActivityIndicator size="small" color={colors.secondaryAccent} />
                          ) : (
                            <Text style={[styles.smallOutlineBtnText, { color: colors.secondaryAccent }]}>
                              Set Primary
                            </Text>
                          )}
                        </Pressable>
                      ) : null}

                      <Pressable
                        onPress={() => handleConfirmDelete(img)}
                        disabled={controlsLocked}
                        style={({ pressed }) => [
                          styles.smallDeleteBtn,
                          { backgroundColor: colors.backgroundSelected, borderColor: errorColor },
                          controlsLocked && styles.disabled,
                          pressed && !controlsLocked && styles.pressed,
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove photo ${index + 1}`}>
                        {isMutatingThis ? (
                          <ActivityIndicator size="small" color={errorColor} />
                        ) : (
                          <>
                            <Ionicons
                              name="trash-outline"
                              size={13}
                              color={errorColor}
                            />
                            <Text style={[styles.smallDeleteBtnText, { color: errorColor }]}>Remove</Text>
                          </>
                        )}
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              </View>
            );
          })}
        </View>
      )}

      {/* Picker & local queue (only when draft or rejected) */}
      {editable ? (
        <View style={styles.pickerSection}>
          <Pressable
            onPress={() => void handlePickImages()}
            disabled={controlsLocked || remainingSlots === 0}
            style={({ pressed }) => [
              styles.pickButton,
              {
                backgroundColor: colors.backgroundElement,
                borderColor: colors.secondaryAccent,
              },
              (controlsLocked || remainingSlots === 0) && styles.disabled,
              pressed && !controlsLocked && remainingSlots > 0 && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Select product photos from device">
            {picking ? (
              <ActivityIndicator size="small" color={colors.secondaryAccent} />
            ) : (
              <View style={styles.buttonContent}>
                <Ionicons name="add-circle-outline" size={18} color={colors.secondaryAccent} />
                <Text style={[styles.pickButtonText, { color: colors.secondaryAccent }]}>
                  {remainingSlots === 0
                    ? `Maximum ${MAX_PRODUCT_IMAGES_PER_PRODUCT} Photos Reached`
                    : 'Select Photos from Phone'}
                </Text>
              </View>
            )}
          </Pressable>

          {pendingItems.length > 0 ? (
            <View style={styles.pendingSection}>
              <View
                testID="product-images-local-warning-banner"
                style={[styles.localWarningBanner, { backgroundColor: colors.backgroundSelected, borderColor: colors.border }]}>
                <Ionicons name="cloud-upload-outline" size={16} color={colors.accent} />
                <Text style={[styles.localWarningText, { color: colors.text }]}>
                  Selected photos below are local previews only. Tap Upload Selected Photos to
                  save them before submitting.
                </Text>
              </View>

              {pendingItems.map((item) => {
                const isUploadingThis = item.status === 'uploading';
                const isFailed = item.status === 'failed';

                return (
                  <View
                    key={item.localId}
                    testID={`pending-image-card-${item.name}`}
                    style={[
                      styles.pendingCard,
                      { backgroundColor: colors.backgroundSelected, borderColor: colors.border },
                      isFailed && [
                        styles.pendingCardError,
                        { borderColor: errorColor, backgroundColor: colors.backgroundSelected },
                      ],
                    ]}>
                    <View style={styles.pendingTopRow}>
                      <Pressable
                        onPress={() =>
                          setPreviewTarget({
                            uri: item.uri,
                            title: item.name,
                          })
                        }
                        style={[
                          styles.thumbWrapper,
                          { backgroundColor: colors.backgroundElement, borderColor: colors.border },
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel={`Preview selected photo ${item.name}`}>
                        <Image
                          source={{ uri: item.uri }}
                          style={styles.thumbImage}
                          contentFit="cover"
                        />
                      </Pressable>

                      <View style={styles.pendingInfo}>
                        <Text style={[styles.pendingName, { color: colors.text }]} numberOfLines={1}>
                          {item.name}
                        </Text>
                        <Text style={[styles.metaText, { color: colors.textSecondary }]}>
                          {item.mimeType || 'Unknown type'} · {formatBytes(item.size)}
                        </Text>

                        {isUploadingThis ? (
                          <View style={styles.uploadingInline}>
                            <ActivityIndicator size="small" color={colors.secondaryAccent} />
                            <Text style={[styles.uploadingInlineText, { color: colors.secondaryAccent }]}>Uploading...</Text>
                          </View>
                        ) : isFailed ? (
                          <Text style={[styles.pendingErrorText, { color: errorColor }]}>
                            {item.error ?? 'Upload failed.'}
                          </Text>
                        ) : (
                          <Text style={[styles.readyBadgeText, { color: colors.secondaryAccent }]}>Ready to upload</Text>
                        )}
                      </View>

                      {!isUploadingThis ? (
                        <Pressable
                          onPress={() => handleRemovePending(item.localId)}
                          disabled={uploading}
                          hitSlop={8}
                          style={styles.removePendingBtn}
                          accessibilityRole="button"
                          accessibilityLabel={`Remove selected photo ${item.name}`}>
                          <Ionicons name="close-circle" size={20} color={colors.textSecondary} />
                        </Pressable>
                      ) : null}
                    </View>

                    {item.canRetry ? (
                      <TextInput
                        value={item.altText}
                        onChangeText={(text) => handleUpdatePendingAltText(item.localId, text)}
                        placeholder={`Optional caption (defaults to "${productName}")`}
                        placeholderTextColor={colors.textSecondary}
                        maxLength={200}
                        editable={!uploading}
                        style={[
                          styles.altInput,
                          {
                            backgroundColor: colors.backgroundSelected,
                            borderColor: colors.border,
                            color: colors.text,
                          },
                        ]}
                        accessibilityLabel={`Alt text for ${item.name}`}
                      />
                    ) : null}

                    {isFailed && item.canRetry ? (
                      <Pressable
                        onPress={() => void runUploadQueue([item])}
                        disabled={controlsLocked}
                        style={({ pressed }) => [
                          styles.retrySingleBtn,
                          {
                            backgroundColor: colors.backgroundElement,
                            borderColor: colors.secondaryAccent,
                          },
                          controlsLocked && styles.disabled,
                          pressed && !controlsLocked && styles.pressed,
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel={`Retry uploading ${item.name}`}>
                        <Ionicons name="refresh" size={14} color={colors.secondaryAccent} />
                        <Text style={[styles.smallOutlineBtnText, { color: colors.secondaryAccent }]}>
                          Retry Upload
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                );
              })}

              {uploadableCount > 0 ? (
                <Pressable
                  onPress={() => void runUploadQueue(pendingItems)}
                  disabled={controlsLocked}
                  style={({ pressed }) => [
                    styles.uploadAllBtn,
                    { backgroundColor: colors.secondaryAccent },
                    controlsLocked && styles.disabled,
                    pressed && !controlsLocked && styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Upload selected photos">
                  {uploading ? (
                    <View style={styles.buttonContent}>
                      <ActivityIndicator size="small" color={Palette.surface} />
                      <Text style={[styles.uploadAllBtnText, { color: Palette.surface }]}>
                        {uploadProgress
                          ? `Uploading ${uploadProgress.current} of ${uploadProgress.total}...`
                          : 'Uploading...'}
                      </Text>
                    </View>
                  ) : (
                    <View style={styles.buttonContent}>
                      <Ionicons
                        name="cloud-upload-outline"
                        size={18}
                        color={Palette.surface}
                      />
                      <Text style={[styles.uploadAllBtnText, { color: Palette.surface }]}>
                        {uploadableCount === 1
                          ? 'Upload Selected Photo'
                          : `Upload ${uploadableCount} Selected Photos`}
                      </Text>
                    </View>
                  )}
                </Pressable>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Fullscreen Image Preview Modal */}
      <Modal
        visible={previewTarget !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewTarget(null)}>
        <View style={styles.modalBackdrop}>
          <View
            testID="product-image-preview-modal"
            style={[styles.modalCard, { backgroundColor: colors.backgroundElement }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]} numberOfLines={1}>
                {previewTarget?.title ?? 'Product Photo'}
              </Text>
              <Pressable
                onPress={() => setPreviewTarget(null)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Close image preview">
                <Ionicons name="close" size={24} color={colors.text} />
              </Pressable>
            </View>
            {previewTarget ? (
              <Image
                source={{ uri: previewTarget.uri }}
                style={[styles.modalImage, { backgroundColor: colors.backgroundElement }]}
                contentFit="contain"
              />
            ) : null}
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
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  sectionTitle: {
    fontFamily: FontFamilies.headingSemiBold,
    fontSize: 18,
    color: Palette.charcoal,
  },
  subtitle: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
    lineHeight: 17,
    color: Palette.textSecondary,
  },
  countPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
    backgroundColor: Palette.forestGreenSoft,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  countPillEmpty: {
    backgroundColor: Palette.terracottaSoft,
    borderColor: Palette.border,
  },
  countPillText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12,
    color: Palette.forestGreen,
  },
  countPillTextEmpty: {
    color: Palette.terracotta,
  },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    backgroundColor: Palette.forestGreenSoft,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.sm,
  },
  successText: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    lineHeight: 18,
    color: Palette.forestGreen,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    backgroundColor: Palette.surfaceMuted,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.error,
    padding: Spacing.sm,
  },
  errorText: {
    flex: 1,
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
    lineHeight: 18,
    color: Palette.error,
  },
  emptyNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    backgroundColor: Palette.warmIvory,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.md,
  },
  emptyNoticeCopy: {
    flex: 1,
    gap: 2,
  },
  emptyNoticeTitle: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.charcoal,
  },
  emptyNoticeBody: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
    lineHeight: 18,
    color: Palette.textSecondary,
  },
  uploadedList: {
    gap: Spacing.sm,
  },
  uploadedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    backgroundColor: Palette.warmIvory,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.sm,
  },
  thumbWrapper: {
    width: 78,
    height: 78,
    borderRadius: Radius.md,
    overflow: 'hidden',
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  brokenThumb: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  brokenThumbText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 10.5,
    color: Palette.textMuted,
  },
  uploadedInfo: {
    flex: 1,
    gap: 6,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.xs,
  },
  primaryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.pill,
    backgroundColor: Palette.forestGreen,
  },
  primaryBadgeText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11,
    color: Palette.surface,
  },
  orderBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.pill,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  orderBadgeText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11,
    color: Palette.textSecondary,
  },
  metaText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    color: Palette.textSecondary,
  },
  altText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    color: Palette.charcoal,
  },
  itemActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    flexWrap: 'wrap',
  },
  smallOutlineBtn: {
    minHeight: 32,
    paddingHorizontal: 10,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.forestGreen,
    backgroundColor: Palette.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallOutlineBtnText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12,
    color: Palette.forestGreen,
  },
  smallDeleteBtn: {
    minHeight: 32,
    paddingHorizontal: 10,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.error,
    backgroundColor: Palette.surfaceMuted,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  smallDeleteBtnText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12,
    color: Palette.error,
  },
  pickerSection: {
    gap: Spacing.md,
  },
  pickButton: {
    minHeight: 46,
    borderRadius: Radius.pill,
    borderWidth: 1.5,
    borderColor: Palette.forestGreen,
    backgroundColor: Palette.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.md,
  },
  buttonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  pickButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.forestGreen,
  },
  pendingSection: {
    gap: Spacing.sm,
  },
  localWarningBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.xs,
    backgroundColor: Palette.terracottaSoft,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.sm,
  },
  localWarningText: {
    flex: 1,
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
    lineHeight: 18,
    color: Palette.charcoal,
  },
  pendingCard: {
    backgroundColor: Palette.warmIvory,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.sm,
    gap: Spacing.sm,
  },
  pendingCardError: {
    borderColor: Palette.error,
    backgroundColor: Palette.surfaceMuted,
  },
  pendingTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  pendingInfo: {
    flex: 1,
    gap: 2,
  },
  pendingName: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
    color: Palette.charcoal,
  },
  readyBadgeText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 12,
    color: Palette.forestGreen,
  },
  uploadingInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  uploadingInlineText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
    color: Palette.forestGreen,
  },
  pendingErrorText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    lineHeight: 17,
    color: Palette.error,
  },
  removePendingBtn: {
    padding: 2,
  },
  altInput: {
    minHeight: 40,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.surface,
    paddingHorizontal: Spacing.sm,
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    color: Palette.charcoal,
  },
  retrySingleBtn: {
    alignSelf: 'flex-start',
    minHeight: 32,
    paddingHorizontal: 12,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: Palette.forestGreen,
    backgroundColor: Palette.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  uploadAllBtn: {
    minHeight: 48,
    borderRadius: Radius.pill,
    backgroundColor: Palette.forestGreen,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.lg,
  },
  uploadAllBtnText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14.5,
    color: Palette.surface,
  },
  disabled: {
    opacity: 0.5,
  },
  pressed: {
    opacity: 0.82,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(41, 40, 36, 0.72)',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  modalCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    padding: Spacing.md,
    gap: Spacing.sm,
    maxHeight: '85%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  modalTitle: {
    flex: 1,
    fontFamily: FontFamilies.headingSemiBold,
    fontSize: 16,
    color: Palette.charcoal,
  },
  modalImage: {
    width: '100%',
    height: 360,
    borderRadius: Radius.md,
    backgroundColor: Palette.warmIvory,
  },
});
