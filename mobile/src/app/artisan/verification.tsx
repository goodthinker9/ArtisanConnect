import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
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
  getArtisanProfile,
  listArtisanDocuments,
  listArtisanReviews,
} from '@/services/artisanApi';
import { ArtisanDocument, ArtisanProfile, ArtisanReview } from '@/types/artisan';

const PAGE_SIZE = 20;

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

function statusTitle(status: ArtisanProfile['verification_status']): string {
  switch (status) {
    case 'not_submitted':
      return 'Not Submitted';
    case 'pending':
      return 'Under Review';
    case 'approved':
      return 'Approved';
    case 'rejected':
      return 'Rejected';
    case 'suspended':
      return 'Suspended';
    default:
      return status;
  }
}

function statusDescription(status: ArtisanProfile['verification_status']): string {
  switch (status) {
    case 'not_submitted':
      return 'Create your profile and upload verification documents to begin review.';
    case 'pending':
      return 'Your application is under review by an ArtisanConnect administrator.';
    case 'approved':
      return 'Your artisan verification is approved. Artisan selling features will be available in a later update.';
    case 'rejected':
      return 'Your application needs changes. Review the feedback below and upload corrected documents.';
    case 'suspended':
      return 'Your artisan verification is suspended. Contact ArtisanConnect support for help.';
    default:
      return 'Verification status is unavailable.';
  }
}

function decisionLabel(decision: string): string {
  switch (decision) {
    case 'approved':
      return 'Approved';
    case 'rejected':
      return 'Rejected';
    case 'suspended':
      return 'Suspended';
    case 'reopened_pending':
      return 'Reopened for Review';
    default:
      return decision;
  }
}

export default function ArtisanVerificationScreen() {
  const { isAuthenticated, accessToken, refreshArtisanProfile } = useAuth();
  const colors = useThemeColors();
  const themeColors = colors as typeof colors & { error?: string };
  const errorColor = themeColors.error ?? Palette.error;

  const statusColor = (status: ArtisanProfile['verification_status']): string => {
    switch (status) {
      case 'approved':
        return colors.secondaryAccent;
      case 'rejected':
      case 'suspended':
        return errorColor;
      case 'pending':
        return colors.accent;
      default:
        return colors.textSecondary;
    }
  };

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshWarning, setRefreshWarning] = useState<string | null>(null);
  const [profile, setProfile] = useState<ArtisanProfile | null>(null);
  const [documents, setDocuments] = useState<ArtisanDocument[]>([]);
  const [reviews, setReviews] = useState<ArtisanReview[]>([]);
  const [reviewPage, setReviewPage] = useState(1);
  const [reviewTotalPages, setReviewTotalPages] = useState(0);
  const [loadingMoreReviews, setLoadingMoreReviews] = useState(false);

  useEffect(() => {
    if (!isAuthenticated) {
      router.replace('/login');
    }
  }, [isAuthenticated]);

  const load = useCallback(
    async (reviewTargetPage: number, appendReviews: boolean) => {
      if (!accessToken) {
        setLoading(false);
        setError('Your session is not available. Sign in again and retry.');
        return;
      }

      setLoading(true);
      setError(null);
      setRefreshWarning(null);
      try {
        const [loadedProfile, documentResult, reviewResult] = await Promise.all([
          getArtisanProfile(accessToken),
          listArtisanDocuments(accessToken, 1, PAGE_SIZE),
          listArtisanReviews(accessToken, reviewTargetPage, PAGE_SIZE),
        ]);

        setProfile(loadedProfile);
        setDocuments(documentResult.documents);

        if (appendReviews) {
          setReviews((previous) => [...previous, ...reviewResult.reviews]);
        } else {
          setReviews(reviewResult.reviews);
        }
        setReviewPage(reviewResult.pagination.page);
        setReviewTotalPages(reviewResult.pagination.total_pages);

        try {
          await refreshArtisanProfile();
        } catch (refreshError) {
          if (__DEV__) {
            console.warn('Artisan profile refresh failed on verification screen', refreshError);
          }
          setRefreshWarning(
            'Your verification information loaded, but your profile could not be refreshed. Retry if your status does not update.'
          );
        }
      } catch (loadError) {
        if (loadError instanceof ApiNetworkError) {
          setError('Could not reach the ArtisanConnect server. Check your connection and retry.');
        } else if (loadError instanceof ApiError) {
          if (loadError.code === 'ARTISAN_PROFILE_NOT_FOUND' || loadError.status === 404) {
            setError('Create an artisan profile before checking verification status.');
          } else {
            setError(loadError.message);
          }
        } else {
          setError('Could not load verification status. Retry.');
        }
      } finally {
        setLoading(false);
        setLoadingMoreReviews(false);
      }
    },
    [accessToken, refreshArtisanProfile]
  );

  useFocusEffect(
    useCallback(() => {
      void load(1, false);
      return undefined;
    }, [load])
  );

  const loadMoreReviews = async () => {
    if (!accessToken || reviewPage >= reviewTotalPages || loadingMoreReviews) return;
    setLoadingMoreReviews(true);
    try {
      const result = await listArtisanReviews(accessToken, reviewPage + 1, PAGE_SIZE);
      setReviews((previous) => [...previous, ...result.reviews]);
      setReviewPage(result.pagination.page);
      setReviewTotalPages(result.pagination.total_pages);
    } catch (loadError) {
      if (loadError instanceof ApiError) {
        setError(loadError.message);
      } else {
        setError('Could not load more review history. Retry.');
      }
    } finally {
      setLoadingMoreReviews(false);
    }
  };

  if (!isAuthenticated) {
    return null;
  }

  const latestReview = reviews[0] ?? null;
  const canUpload =
    profile !== null &&
    profile.verification_status !== 'approved' &&
    profile.verification_status !== 'suspended';

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.innerColumn}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.text }]}>Verification Status</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              Your role and verification status come from the ArtisanConnect server.
            </Text>
          </View>
          <TibebAccentStrip />

          {loading ? (
            <View style={[styles.loadingCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
              <ActivityIndicator size="small" color={colors.secondaryAccent} />
              <Text style={[styles.loadingText, { color: colors.textSecondary }]}>Loading verification status...</Text>
            </View>
          ) : error ? (
            <View style={[styles.errorCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
              <Text style={[styles.errorText, { color: errorColor }]}>{error}</Text>
              <AuthButton
                label="Retry"
                variant="secondary"
                onPress={() => void load(1, false)}
                accessibilityLabel="Retry loading verification status"
              />
            </View>
          ) : profile ? (
            <>
              {refreshWarning ? (
                <View style={[styles.warningBanner, { backgroundColor: colors.backgroundSelected, borderColor: colors.accent }]}>
                  <Text style={[styles.warningBannerText, { color: colors.accent }]}>{refreshWarning}</Text>
                </View>
              ) : null}
              <View style={[styles.statusCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
                <View style={styles.statusTopRow}>
                  <View style={[styles.statusDot, { backgroundColor: statusColor(profile.verification_status) }]} />
                  <Text style={[styles.statusTitle, { color: colors.text }]}>{statusTitle(profile.verification_status)}</Text>
                </View>
                <Text style={[styles.statusText, { color: colors.textSecondary }]}>{statusDescription(profile.verification_status)}</Text>

                {profile.verification_status === 'approved' && profile.verified_at ? (
                  <Text style={[styles.statusMeta, { color: colors.secondaryAccent }]}>Approved on {formatDate(profile.verified_at)}</Text>
                ) : null}

                {profile.verification_status === 'rejected' && latestReview ? (
                  <View style={[styles.feedbackCard, { backgroundColor: colors.backgroundSelected, borderColor: colors.border }]}>
                    <Text style={[styles.feedbackTitle, { color: colors.text }]}>Latest review feedback</Text>
                    {latestReview.review_notes ? (
                      <Text style={[styles.feedbackText, { color: colors.textSecondary }]}>{latestReview.review_notes}</Text>
                    ) : null}
                    {latestReview.rejection_reasons.length > 0 ? (
                      <View style={styles.reasonList}>
                        {latestReview.rejection_reasons.map((reason, index) => (
                          <Text key={`${reason}-${index}`} style={[styles.reasonText, { color: errorColor }]}>
                            • {reason}
                          </Text>
                        ))}
                      </View>
                    ) : null}
                    <Text style={[styles.feedbackMeta, { color: colors.textSecondary }]}>
                      Submission round {latestReview.submission_round} • {formatDate(latestReview.created_at)}
                    </Text>
                  </View>
                ) : null}
              </View>

              <View style={styles.section}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>Verification Documents</Text>
                <View style={[styles.card, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
                  {documents.length === 0 ? (
                    <Text style={[styles.emptyText, { color: colors.textSecondary }]}>No documents submitted yet.</Text>
                  ) : (
                    documents.map((document, index) => (
                      <View key={document.id}>
                        {index > 0 ? <View style={[styles.divider, { backgroundColor: colors.border }]} /> : null}
                        <View style={styles.documentRow}>
                          <View style={styles.documentInfo}>
                            <Text style={[styles.documentType, { color: colors.text }]}>{document.document_type.replace(/_/g, ' ')}</Text>
                            <Text style={[styles.documentMeta, { color: colors.textSecondary }]}>
                              {formatDate(document.created_at)} • {document.document_status}
                            </Text>
                          </View>
                        </View>
                      </View>
                    ))
                  )}
                </View>
              </View>

              <View style={styles.section}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>Review History</Text>
                <View style={[styles.card, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
                  {reviews.length === 0 ? (
                    <Text style={[styles.emptyText, { color: colors.textSecondary }]}>No review history yet.</Text>
                  ) : (
                    reviews.map((review, index) => (
                      <View key={review.id}>
                        {index > 0 ? <View style={[styles.divider, { backgroundColor: colors.border }]} /> : null}
                        <View style={styles.reviewRow}>
                          <View style={styles.reviewTopRow}>
                            <Text style={[styles.reviewDecision, { color: colors.text }]}>{decisionLabel(review.decision)}</Text>
                            <Text style={[styles.reviewDate, { color: colors.textSecondary }]}>{formatDate(review.created_at)}</Text>
                          </View>
                          <Text style={[styles.reviewMeta, { color: colors.textSecondary }]}>
                            Round {review.submission_round} • Previous status: {review.previous_status}
                          </Text>
                          {review.review_notes ? (
                            <Text style={[styles.reviewNotes, { color: colors.textSecondary }]}>{review.review_notes}</Text>
                          ) : null}
                          {review.rejection_reasons.length > 0 ? (
                            <View style={styles.reasonList}>
                              {review.rejection_reasons.map((reason, reasonIndex) => (
                                <Text key={`${reason}-${reasonIndex}`} style={[styles.reasonText, { color: errorColor }]}>
                                  • {reason}
                                </Text>
                              ))}
                            </View>
                          ) : null}
                        </View>
                      </View>
                    ))
                  )}
                </View>

                {reviewPage < reviewTotalPages ? (
                  <AuthButton
                    label={loadingMoreReviews ? 'Loading...' : 'Load More Reviews'}
                    variant="secondary"
                    onPress={() => void loadMoreReviews()}
                    loading={loadingMoreReviews}
                    disabled={loadingMoreReviews}
                    accessibilityLabel="Load more review history"
                  />
                ) : null}
              </View>

              {canUpload ? (
                <AuthButton
                  label={profile.verification_status === 'rejected' ? 'Upload Corrected Documents' : 'Upload Verification Documents'}
                  onPress={() => router.push('/artisan/document-upload')}
                  icon="cloud-upload-outline"
                  accessibilityLabel="Upload verification documents"
                />
              ) : null}

              <AuthButton
                label="View Submitted Documents"
                variant="secondary"
                onPress={() => router.push('/artisan/documents')}
                icon="documents-outline"
                accessibilityLabel="View submitted documents"
              />
            </>
          ) : null}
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
  warningBanner: {
    backgroundColor: Palette.terracottaSoft,
    borderWidth: 1,
    borderColor: Palette.terracotta,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  warningBannerText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    lineHeight: 18,
    color: Palette.terracottaDark,
  },
  statusCard: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.xl,
    gap: Spacing.md,
    ...CardShadow,
  },
  statusTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  statusDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  statusTitle: {
    fontFamily: FontFamilies.headingSemiBold,
    fontSize: 20,
    color: Palette.charcoal,
  },
  statusText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    lineHeight: 21,
    color: Palette.textSecondary,
  },
  statusMeta: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    color: Palette.forestGreen,
  },
  feedbackCard: {
    backgroundColor: Palette.warmIvory,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.md,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  feedbackTitle: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.charcoal,
  },
  feedbackText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    lineHeight: 20,
    color: Palette.textSecondary,
  },
  feedbackMeta: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    color: Palette.textMuted,
  },
  section: {
    gap: Spacing.sm,
  },
  sectionTitle: {
    fontFamily: FontFamilies.headingSemiBold,
    fontSize: 18,
    color: Palette.charcoal,
    paddingHorizontal: Spacing.xs,
  },
  card: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.lg,
    gap: Spacing.md,
    ...CardShadow,
  },
  divider: {
    height: 1,
    backgroundColor: Palette.border,
  },
  emptyText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
    lineHeight: 20,
    color: Palette.textSecondary,
  },
  documentRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  documentInfo: {
    flex: 1,
    gap: 2,
  },
  documentType: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.charcoal,
    textTransform: 'capitalize',
  },
  documentMeta: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    color: Palette.textMuted,
  },
  reviewRow: {
    gap: Spacing.xs,
  },
  reviewTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Spacing.md,
  },
  reviewDecision: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.charcoal,
  },
  reviewDate: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    color: Palette.textMuted,
  },
  reviewMeta: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    color: Palette.textSecondary,
  },
  reviewNotes: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    lineHeight: 20,
    color: Palette.textSecondary,
  },
  reasonList: {
    gap: 2,
    marginTop: Spacing.xs,
  },
  reasonText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 18,
    color: Palette.error,
  },
});
