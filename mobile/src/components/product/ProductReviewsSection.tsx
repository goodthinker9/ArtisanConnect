import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { CardShadow, FontFamilies, Palette, Radius, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';
import { formatReviewError, listProductReviews } from '@/services/reviewsApi';
import { PublicReviewRecord, ProductReviewsSummary } from '@/types/review';
import { formatOrderDate } from '@/utils/orderFormatting';

const REVIEWS_PAGE_SIZE = 10;

interface ProductReviewsSectionProps {
  productId: string;
  refreshKey?: number;
}

function StarRow({
  rating,
  size = 15,
  filledColor,
  emptyColor,
}: {
  rating: number;
  size?: number;
  filledColor: string;
  emptyColor: string;
}) {
  return (
    <View style={styles.starRow} accessible accessibilityLabel={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Ionicons
          key={star}
          name={star <= Math.round(rating) ? 'star' : 'star-outline'}
          size={size}
          color={star <= Math.round(rating) ? filledColor : emptyColor}
        />
      ))}
    </View>
  );
}

function mergeUniqueReviews(
  existing: PublicReviewRecord[],
  incoming: PublicReviewRecord[]
): PublicReviewRecord[] {
  const seen = new Set(existing.map((item) => item.id));
  const merged = [...existing];
  for (const item of incoming) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

export function ProductReviewsSection({
  productId,
  refreshKey = 0,
}: ProductReviewsSectionProps) {
  const colors = useThemeColors();
  const errorColor = (colors as { error?: string }).error ?? Palette.error;

  const [reviews, setReviews] = useState<PublicReviewRecord[]>([]);
  const [summary, setSummary] = useState<ProductReviewsSummary>({
    average_rating: 0,
    review_count: 0,
  });
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const loadFirstPage = useCallback(async () => {
    if (!productId) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++requestSeqRef.current;

    setLoading(true);
    setError(null);
    setLoadMoreError(null);

    try {
      const result = await listProductReviews(
        productId,
        { page: 1, limit: REVIEWS_PAGE_SIZE },
        controller.signal
      );
      if (!mountedRef.current || controller.signal.aborted || seq !== requestSeqRef.current) {
        return;
      }
      setReviews(result.reviews);
      setSummary(result.summary);
      setPage(result.pagination.page);
      setTotalPages(result.pagination.total_pages);
    } catch (err) {
      if (!mountedRef.current || controller.signal.aborted || seq !== requestSeqRef.current) {
        return;
      }
      setError(formatReviewError(err, 'Could not load reviews.'));
    } finally {
      if (mountedRef.current && seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [productId]);

  useEffect(() => {
    void loadFirstPage();
  }, [loadFirstPage, refreshKey]);

  const handleLoadMore = async () => {
    if (loading || loadingMore || page >= totalPages) return;
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++requestSeqRef.current;
    const nextPage = page + 1;

    setLoadingMore(true);
    setLoadMoreError(null);

    try {
      const result = await listProductReviews(
        productId,
        { page: nextPage, limit: REVIEWS_PAGE_SIZE },
        controller.signal
      );
      if (!mountedRef.current || controller.signal.aborted || seq !== requestSeqRef.current) {
        return;
      }
      setReviews((prev) => mergeUniqueReviews(prev, result.reviews));
      setSummary(result.summary);
      setPage(result.pagination.page);
      setTotalPages(result.pagination.total_pages);
    } catch (err) {
      if (!mountedRef.current || controller.signal.aborted || seq !== requestSeqRef.current) {
        return;
      }
      setLoadMoreError(formatReviewError(err, 'Could not load more reviews.'));
    } finally {
      if (mountedRef.current && seq === requestSeqRef.current) {
        setLoadingMore(false);
      }
    }
  };

  const hasMore = page < totalPages;
  const formattedAverage =
    summary.review_count > 0 ? summary.average_rating.toFixed(1) : '0.0';

  return (
    <View
      testID="product-reviews-section"
      style={[
        styles.container,
        { backgroundColor: colors.backgroundElement, borderColor: colors.border },
      ]}>
      <View style={styles.headerRow}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>
          Customer Reviews
        </Text>
        {summary.review_count > 0 ? (
          <View
            testID="product-reviews-summary"
            style={[styles.summaryBadge, { backgroundColor: colors.backgroundSelected }]}>
            <Ionicons name="star" size={14} color={Palette.gold} />
            <Text style={[styles.summaryAverage, { color: colors.text }]}>
              {formattedAverage}
            </Text>
            <Text style={[styles.summaryCount, { color: colors.textSecondary }]}>
              ({summary.review_count})
            </Text>
          </View>
        ) : null}
      </View>

      {loading ? (
        <View testID="product-reviews-loading" style={styles.stateBox}>
          <ActivityIndicator size="small" color={colors.accent} />
          <Text style={[styles.stateText, { color: colors.textSecondary }]}>
            Loading reviews...
          </Text>
        </View>
      ) : error ? (
        <View testID="product-reviews-error" style={styles.stateBox}>
          <Ionicons name="alert-circle-outline" size={22} color={errorColor} />
          <Text style={[styles.stateText, { color: errorColor }]}>{error}</Text>
          <Pressable
            onPress={() => void loadFirstPage()}
            style={({ pressed }) => [
              styles.retryButton,
              { borderColor: colors.secondaryAccent, backgroundColor: colors.backgroundSelected },
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Retry loading reviews">
            <Text style={[styles.retryButtonText, { color: colors.secondaryAccent }]}>
              Retry
            </Text>
          </Pressable>
        </View>
      ) : reviews.length === 0 ? (
        <View testID="product-reviews-empty" style={styles.stateBox}>
          <Ionicons name="chatbubble-ellipses-outline" size={24} color={colors.textSecondary} />
          <Text style={[styles.emptyTitle, { color: colors.text }]}>No Reviews Yet</Text>
          <Text style={[styles.stateText, { color: colors.textSecondary }]}>
            Verified buyers can share a review once their order is delivered.
          </Text>
        </View>
      ) : (
        <View style={styles.list}>
          {reviews.map((review, index) => (
            <React.Fragment key={review.id}>
              {index > 0 ? (
                <View style={[styles.divider, { backgroundColor: colors.border }]} />
              ) : null}
              <View testID={`product-review-card-${review.id}`} style={styles.reviewCard}>
                <View style={styles.reviewTopRow}>
                  <StarRow
                    rating={review.rating}
                    size={14}
                    filledColor={Palette.gold}
                    emptyColor={colors.border}
                  />
                  <Text style={[styles.reviewDate, { color: colors.textSecondary }]}>
                    {formatOrderDate(review.created_at)}
                  </Text>
                </View>

                <View style={styles.reviewerRow}>
                  <Text style={[styles.reviewerName, { color: colors.text }]}>
                    {review.reviewer_name}
                  </Text>
                  {review.is_verified_purchase ? (
                    <View
                      style={[
                        styles.verifiedBadge,
                        { backgroundColor: colors.backgroundSelected },
                      ]}>
                      <Ionicons
                        name="checkmark-circle"
                        size={12}
                        color={colors.secondaryAccent}
                      />
                      <Text
                        style={[
                          styles.verifiedText,
                          { color: colors.secondaryAccent },
                        ]}>
                        Verified Purchase
                      </Text>
                    </View>
                  ) : null}
                </View>

                {review.title ? (
                  <Text style={[styles.reviewTitle, { color: colors.text }]}>
                    {review.title}
                  </Text>
                ) : null}

                {review.comment ? (
                  <Text style={[styles.reviewComment, { color: colors.textSecondary }]}>
                    {review.comment}
                  </Text>
                ) : null}
              </View>
            </React.Fragment>
          ))}

          {loadMoreError ? (
            <Text style={[styles.loadMoreError, { color: errorColor }]}>
              {loadMoreError}
            </Text>
          ) : null}

          {hasMore ? (
            <Pressable
              testID="product-reviews-load-more"
              onPress={() => void handleLoadMore()}
              disabled={loadingMore}
              style={({ pressed }) => [
                styles.loadMoreButton,
                { borderColor: colors.secondaryAccent, backgroundColor: colors.backgroundSelected },
                loadingMore && styles.disabled,
                pressed && !loadingMore && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Load more reviews">
              {loadingMore ? (
                <ActivityIndicator size="small" color={colors.secondaryAccent} />
              ) : (
                <Text style={[styles.loadMoreText, { color: colors.secondaryAccent }]}>
                  Load More Reviews
                </Text>
              )}
            </Pressable>
          ) : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: Radius.xl,
    borderWidth: 1,
    padding: Spacing.lg,
    gap: Spacing.md,
    ...CardShadow,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  sectionTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 18,
  },
  summaryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  summaryAverage: {
    fontFamily: FontFamilies.bodyBold,
    fontSize: 13,
  },
  summaryCount: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
  },
  stateBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.lg,
    gap: Spacing.xs,
  },
  emptyTitle: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
  },
  stateText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: Spacing.xs,
    borderWidth: 1,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.lg,
    paddingVertical: 8,
  },
  retryButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13,
  },
  list: {
    gap: Spacing.md,
  },
  divider: {
    height: 1,
  },
  reviewCard: {
    gap: 6,
  },
  reviewTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  starRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  reviewDate: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
  },
  reviewerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  reviewerName: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13,
  },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: Radius.pill,
  },
  verifiedText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 11,
  },
  reviewTitle: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
  },
  reviewComment: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13.5,
    lineHeight: 20,
  },
  loadMoreError: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    textAlign: 'center',
  },
  loadMoreButton: {
    borderWidth: 1,
    borderRadius: Radius.pill,
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.lg,
  },
  loadMoreText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
  },
  pressed: {
    opacity: 0.8,
  },
  disabled: {
    opacity: 0.55,
  },
});
