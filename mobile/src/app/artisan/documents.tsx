import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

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
import {
  ApiError,
  ApiNetworkError,
  getArtisanDocumentDownload,
  listArtisanDocuments,
} from '@/services/artisanApi';
import { ArtisanDocument } from '@/types/artisan';

const PAGE_SIZE = 20;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  try {
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return date.toDateString();
  }
}

function documentTypeLabel(type: ArtisanDocument['document_type']): string {
  switch (type) {
    case 'national_id':
      return 'National ID';
    case 'business_license':
      return 'Business License';
    case 'craft_certificate':
      return 'Craft Certificate';
    case 'workshop_photo':
      return 'Workshop Photo';
    case 'other':
      return 'Other';
    default:
      return type;
  }
}

export default function ArtisanDocumentsScreen() {
  const { isAuthenticated, accessToken } = useAuth();
  const colors = useThemeColors();
  const themeColors = colors as typeof colors & { error?: string };
  const errorColor = themeColors.error ?? Palette.error;

  const statusColor = (status: ArtisanDocument['document_status']): string => {
    switch (status) {
      case 'accepted':
        return colors.secondaryAccent;
      case 'rejected':
        return errorColor;
      case 'superseded':
        return colors.textSecondary;
      default:
        return colors.accent;
    }
  };

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [documents, setDocuments] = useState<ArtisanDocument[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [viewError, setViewError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated) {
      router.replace('/login');
    }
  }, [isAuthenticated]);

  const loadPage = useCallback(
    async (targetPage: number, append: boolean) => {
      if (!accessToken) {
        setLoading(false);
        setError('Your session is not available. Sign in again and retry.');
        return;
      }

      if (targetPage === 1) {
        setLoading(true);
        setError(null);
      } else {
        setLoadingMore(true);
      }

      try {
        const result = await listArtisanDocuments(accessToken, targetPage, PAGE_SIZE);
        if (append) {
          setDocuments((previous) => [...previous, ...result.documents]);
        } else {
          setDocuments(result.documents);
        }
        setPage(result.pagination.page);
        setTotalPages(result.pagination.total_pages);
      } catch (loadError) {
        if (loadError instanceof ApiNetworkError) {
          setError('Could not reach the ArtisanConnect server. Check your connection and retry.');
        } else if (loadError instanceof ApiError) {
          setError(loadError.message);
        } else {
          setError('Could not load submitted documents. Retry.');
        }
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [accessToken]
  );

  useFocusEffect(
    useCallback(() => {
      void loadPage(1, false);
      return undefined;
    }, [loadPage])
  );

  const handleView = async (document: ArtisanDocument) => {
    if (!accessToken || viewingId) return;

    setViewingId(document.id);
    setViewError(null);
    try {
      const download = await getArtisanDocumentDownload(accessToken, document.id);
      await WebBrowser.openBrowserAsync(download.signed_url);
    } catch (viewFailure) {
      if (viewFailure instanceof ApiNetworkError) {
        setViewError('Could not reach the ArtisanConnect server. Try again.');
      } else if (viewFailure instanceof ApiError) {
        setViewError(viewFailure.message);
      } else {
        setViewError('Could not open this document. Try again.');
      }
    } finally {
      setViewingId(null);
    }
  };

  if (!isAuthenticated) {
    return null;
  }

  const canLoadMore = page < totalPages;

  return (
    <SafeAreaView
      testID="artisan-documents-screen"
      style={[styles.safeArea, { backgroundColor: colors.background }]}
      edges={['top']}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.innerColumn}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.text }]}>Submitted Documents</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              These documents support your artisan verification application.
            </Text>
          </View>
          <TibebAccentStrip />

          <AuthButton
            label="Upload Document"
            onPress={() => router.push('/artisan/document-upload')}
            icon="cloud-upload-outline"
            accessibilityLabel="Upload verification document"
          />

          {loading ? (
            <View
              testID="artisan-documents-loading-card"
              style={[styles.loadingCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
              <ActivityIndicator size="small" color={colors.secondaryAccent} />
              <Text style={[styles.loadingText, { color: colors.textSecondary }]}>Loading documents...</Text>
            </View>
          ) : error ? (
            <View
              testID="artisan-documents-error-card"
              style={[styles.errorCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
              <Text style={[styles.errorText, { color: errorColor }]}>{error}</Text>
              <AuthButton
                label="Retry"
                variant="secondary"
                onPress={() => void loadPage(1, false)}
                accessibilityLabel="Retry loading documents"
              />
            </View>
          ) : documents.length === 0 ? (
            <View
              testID="artisan-documents-empty-card"
              style={[styles.emptyCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
              <Ionicons name="document-outline" size={34} color={colors.textSecondary} />
              <Text style={[styles.emptyTitle, { color: colors.text }]}>No documents submitted yet</Text>
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                Upload identity, license, certificate, or workshop photos to start verification.
              </Text>
            </View>
          ) : (
            <View style={styles.list}>
              {documents.map((document) => (
                <Pressable
                  key={document.id}
                  testID={`artisan-document-card-${document.id}`}
                  style={({ pressed }) => [styles.documentCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }, pressed && styles.documentCardPressed]}
                  onPress={() => void handleView(document)}
                  disabled={viewingId !== null}
                  accessibilityRole="button"
                  accessibilityLabel={`View ${documentTypeLabel(document.document_type)} document`}>
                  <View style={styles.documentTopRow}>
                    <View
                      testID={`artisan-document-icon-${document.id}`}
                      style={[styles.documentIcon, { backgroundColor: colors.backgroundSelected }]}>
                      <Ionicons name="document-text-outline" size={20} color={colors.secondaryAccent} />
                    </View>
                    <View style={styles.documentInfo}>
                      <Text style={[styles.documentType, { color: colors.text }]}>{documentTypeLabel(document.document_type)}</Text>
                      <Text style={[styles.documentName, { color: colors.textSecondary }]} numberOfLines={1}>
                        {document.file_name}
                      </Text>
                    </View>
                    <View
                      testID={`artisan-document-status-pill-${document.id}`}
                      style={[styles.statusPill, { borderColor: statusColor(document.document_status) }]}>
                      <Text style={[styles.statusText, { color: statusColor(document.document_status) }]}>
                        {document.document_status}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.documentMetaRow}>
                    <Text style={[styles.documentMeta, { color: colors.textSecondary }]}>Submitted {formatDate(document.created_at)}</Text>
                    <Text style={[styles.documentMeta, { color: colors.textSecondary }]}>{formatBytes(document.file_size_bytes)}</Text>
                  </View>

                  <View style={styles.documentActionRow}>
                    {viewingId === document.id ? (
                      <ActivityIndicator size="small" color={colors.secondaryAccent} />
                    ) : (
                      <Text style={[styles.viewText, { color: colors.secondaryAccent }]}>Tap to view</Text>
                    )}
                  </View>
                </Pressable>
              ))}

              {viewError ? (
                <View
                  testID="artisan-documents-view-error-banner"
                  style={[styles.errorBanner, { backgroundColor: colors.backgroundSelected, borderColor: errorColor }]}>
                  <Text style={[styles.errorBannerText, { color: errorColor }]}>{viewError}</Text>
                </View>
              ) : null}

              {canLoadMore ? (
                <AuthButton
                  label={loadingMore ? 'Loading...' : 'Load More'}
                  variant="secondary"
                  onPress={() => void loadPage(page + 1, true)}
                  loading={loadingMore}
                  disabled={loadingMore}
                  accessibilityLabel="Load more documents"
                />
              ) : null}
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Palette.warmIvory,
  },
  scrollContent: {
    alignItems: 'center',
    padding: Spacing.lg,
    paddingBottom: Spacing.xl,
  },
  innerColumn: {
    width: '100%',
    maxWidth: Math.min(MaxContentWidth, 560),
    gap: Spacing.lg,
  },
  header: {
    gap: 6,
  },
  title: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 26,
    color: Palette.charcoal,
  },
  subtitle: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    lineHeight: 21,
    color: Palette.textSecondary,
  },
  loadingCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.sm,
    ...CardShadow,
  },
  loadingText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    color: Palette.textSecondary,
  },
  errorCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.xl,
    gap: Spacing.md,
    ...CardShadow,
  },
  errorText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    lineHeight: 20,
    color: Palette.error,
  },
  emptyCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.sm,
    ...CardShadow,
  },
  emptyTitle: {
    fontFamily: FontFamilies.headingSemiBold,
    fontSize: 17,
    color: Palette.charcoal,
  },
  emptyText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    lineHeight: 20,
    color: Palette.textSecondary,
    textAlign: 'center',
  },
  list: {
    gap: Spacing.md,
  },
  documentCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.lg,
    gap: Spacing.md,
    ...CardShadow,
  },
  documentCardPressed: {
    opacity: 0.85,
  },
  documentTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  documentIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Palette.forestGreenSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  documentInfo: {
    flex: 1,
    gap: 2,
  },
  documentType: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15,
    color: Palette.charcoal,
  },
  documentName: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    color: Palette.textSecondary,
  },
  statusPill: {
    borderWidth: 1,
    borderRadius: Radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  statusText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11,
    textTransform: 'capitalize',
  },
  documentMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  documentMeta: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    color: Palette.textMuted,
  },
  documentActionRow: {
    minHeight: 20,
    alignItems: 'flex-start',
  },
  viewText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    color: Palette.forestGreen,
  },
  errorBanner: {
    backgroundColor: Palette.surfaceMuted,
    borderWidth: 1,
    borderColor: Palette.error,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  errorBannerText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    lineHeight: 18,
    color: Palette.error,
  },
});
