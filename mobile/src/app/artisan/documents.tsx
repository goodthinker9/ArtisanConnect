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

function statusColor(status: ArtisanDocument['document_status']): string {
  switch (status) {
    case 'accepted':
      return Palette.forestGreen;
    case 'rejected':
      return Palette.error;
    case 'superseded':
      return Palette.textMuted;
    default:
      return Palette.terracotta;
  }
}

export default function ArtisanDocumentsScreen() {
  const { isAuthenticated, accessToken } = useAuth();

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
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.innerColumn}>
          <View style={styles.header}>
            <Text style={styles.title}>Submitted Documents</Text>
            <Text style={styles.subtitle}>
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
            <View style={styles.loadingCard}>
              <ActivityIndicator size="small" color={Palette.forestGreen} />
              <Text style={styles.loadingText}>Loading documents...</Text>
            </View>
          ) : error ? (
            <View style={styles.errorCard}>
              <Text style={styles.errorText}>{error}</Text>
              <AuthButton
                label="Retry"
                variant="secondary"
                onPress={() => void loadPage(1, false)}
                accessibilityLabel="Retry loading documents"
              />
            </View>
          ) : documents.length === 0 ? (
            <View style={styles.emptyCard}>
              <Ionicons name="document-outline" size={34} color={Palette.textMuted} />
              <Text style={styles.emptyTitle}>No documents submitted yet</Text>
              <Text style={styles.emptyText}>
                Upload identity, license, certificate, or workshop photos to start verification.
              </Text>
            </View>
          ) : (
            <View style={styles.list}>
              {documents.map((document) => (
                <Pressable
                  key={document.id}
                  style={({ pressed }) => [styles.documentCard, pressed && styles.documentCardPressed]}
                  onPress={() => void handleView(document)}
                  disabled={viewingId !== null}
                  accessibilityRole="button"
                  accessibilityLabel={`View ${documentTypeLabel(document.document_type)} document`}>
                  <View style={styles.documentTopRow}>
                    <View style={styles.documentIcon}>
                      <Ionicons name="document-text-outline" size={20} color={Palette.forestGreen} />
                    </View>
                    <View style={styles.documentInfo}>
                      <Text style={styles.documentType}>{documentTypeLabel(document.document_type)}</Text>
                      <Text style={styles.documentName} numberOfLines={1}>
                        {document.file_name}
                      </Text>
                    </View>
                    <View style={[styles.statusPill, { borderColor: statusColor(document.document_status) }]}>
                      <Text style={[styles.statusText, { color: statusColor(document.document_status) }]}>
                        {document.document_status}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.documentMetaRow}>
                    <Text style={styles.documentMeta}>Submitted {formatDate(document.created_at)}</Text>
                    <Text style={styles.documentMeta}>{formatBytes(document.file_size_bytes)}</Text>
                  </View>

                  <View style={styles.documentActionRow}>
                    {viewingId === document.id ? (
                      <ActivityIndicator size="small" color={Palette.forestGreen} />
                    ) : (
                      <Text style={styles.viewText}>Tap to view</Text>
                    )}
                  </View>
                </Pressable>
              ))}

              {viewError ? (
                <View style={styles.errorBanner}>
                  <Text style={styles.errorBannerText}>{viewError}</Text>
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
    backgroundColor: '#FBEAEA',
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
