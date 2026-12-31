import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FontFamilies, MaxContentWidth, Palette, Radius, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';
import { CustomerReviewRecord } from '@/types/review';

const MAX_TITLE_LENGTH = 120;
const MAX_COMMENT_LENGTH = 1500;

export interface ReviewFormValues {
  rating: number;
  title: string | null;
  comment: string | null;
}

interface ReviewFormModalProps {
  visible: boolean;
  productName: string;
  editingReview: CustomerReviewRecord | null;
  onClose: () => void;
  onSubmit: (values: ReviewFormValues) => Promise<string | null>;
}

export function ReviewFormModal({
  visible,
  productName,
  editingReview,
  onClose,
  onSubmit,
}: ReviewFormModalProps) {
  const colors = useThemeColors();
  const errorColor = (colors as { error?: string }).error ?? Palette.error;

  const [rating, setRating] = useState(0);
  const [title, setTitle] = useState('');
  const [comment, setComment] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!visible) return;
    if (editingReview) {
      setRating(editingReview.rating);
      setTitle(editingReview.title ?? '');
      setComment(editingReview.comment ?? '');
    } else {
      setRating(0);
      setTitle('');
      setComment('');
    }
    setValidationError(null);
    setSubmitError(null);
    setSubmitting(false);
  }, [editingReview, visible]);

  const handleSave = async () => {
    if (submitting) return;
    setValidationError(null);
    setSubmitError(null);

    if (rating < 1 || rating > 5) {
      setValidationError('Please select a star rating between 1 and 5.');
      return;
    }

    const trimmedTitle = title.trim();
    const trimmedComment = comment.trim();

    if (trimmedTitle.length > MAX_TITLE_LENGTH) {
      setValidationError(`Title must be at most ${MAX_TITLE_LENGTH} characters.`);
      return;
    }

    if (trimmedComment.length > MAX_COMMENT_LENGTH) {
      setValidationError(`Comment must be at most ${MAX_COMMENT_LENGTH} characters.`);
      return;
    }

    setSubmitting(true);
    try {
      const errorMessage = await onSubmit({
        rating,
        title: trimmedTitle.length > 0 ? trimmedTitle : null,
        comment: trimmedComment.length > 0 ? trimmedComment : null,
      });
      if (errorMessage) {
        setSubmitError(errorMessage);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}>
      <SafeAreaView
        testID="review-form-modal"
        style={[styles.safeArea, { backgroundColor: colors.background }]}
        edges={['top', 'bottom']}>
        <View style={[styles.header, { borderBottomColor: colors.border }]}>
          <Text style={[styles.headerTitle, { color: colors.text }]}>
            {editingReview ? 'Edit Review' : 'Write a Review'}
          </Text>
          <Pressable
            onPress={onClose}
            disabled={submitting}
            style={({ pressed }) => [
              styles.closeButton,
              { backgroundColor: colors.backgroundElement, borderColor: colors.border },
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Close review form">
            <Ionicons name="close" size={20} color={colors.text} />
          </Pressable>
        </View>

        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled">
            <View style={styles.innerColumn}>
              <Text style={[styles.productLabel, { color: colors.textSecondary }]}>
                Product
              </Text>
              <Text style={[styles.productName, { color: colors.text }]}>
                {productName}
              </Text>

              <View style={styles.fieldGroup}>
                <Text style={[styles.label, { color: colors.text }]}>
                  Your Rating *
                </Text>
                <View style={styles.starsContainer}>
                  {[1, 2, 3, 4, 5].map((value) => {
                    const selected = value <= rating;
                    return (
                      <Pressable
                        key={value}
                        testID={`review-star-${value}`}
                        onPress={() => {
                          setRating(value);
                          if (validationError) setValidationError(null);
                        }}
                        style={({ pressed }) => [
                          styles.starButton,
                          {
                            backgroundColor: colors.backgroundElement,
                            borderColor: selected ? Palette.gold : colors.border,
                          },
                          pressed && styles.pressed,
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel={`Rate ${value} out of 5 stars`}
                        accessibilityState={{ selected: value === rating }}>
                        <Ionicons
                          name={selected ? 'star' : 'star-outline'}
                          size={24}
                          color={selected ? Palette.gold : colors.textSecondary}
                        />
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <View style={styles.labelRow}>
                  <Text style={[styles.label, { color: colors.text }]}>
                    Title (optional)
                  </Text>
                  <Text style={[styles.counter, { color: colors.textSecondary }]}>
                    {title.length}/{MAX_TITLE_LENGTH}
                  </Text>
                </View>
                <TextInput
                  testID="review-title-input"
                  value={title}
                  onChangeText={(text) => {
                    setTitle(text);
                    if (validationError) setValidationError(null);
                  }}
                  placeholder="Summarize your experience"
                  placeholderTextColor={colors.textSecondary}
                  maxLength={MAX_TITLE_LENGTH + 1}
                  editable={!submitting}
                  style={[
                    styles.input,
                    {
                      backgroundColor: colors.backgroundElement,
                      borderColor: colors.border,
                      color: colors.text,
                    },
                  ]}
                  accessibilityLabel="Review title"
                />
              </View>

              <View style={styles.fieldGroup}>
                <View style={styles.labelRow}>
                  <Text style={[styles.label, { color: colors.text }]}>
                    Comment (optional)
                  </Text>
                  <Text style={[styles.counter, { color: colors.textSecondary }]}>
                    {comment.length}/{MAX_COMMENT_LENGTH}
                  </Text>
                </View>
                <TextInput
                  testID="review-comment-input"
                  value={comment}
                  onChangeText={(text) => {
                    setComment(text);
                    if (validationError) setValidationError(null);
                  }}
                  placeholder="Share details about the craft quality and delivery"
                  placeholderTextColor={colors.textSecondary}
                  maxLength={MAX_COMMENT_LENGTH + 1}
                  multiline
                  numberOfLines={4}
                  textAlignVertical="top"
                  editable={!submitting}
                  style={[
                    styles.input,
                    styles.textArea,
                    {
                      backgroundColor: colors.backgroundElement,
                      borderColor: colors.border,
                      color: colors.text,
                    },
                  ]}
                  accessibilityLabel="Review comment"
                />
              </View>

              {validationError ? (
                <View
                  testID="review-validation-error"
                  style={[
                    styles.errorBanner,
                    { backgroundColor: colors.backgroundSelected, borderColor: errorColor },
                  ]}>
                  <Ionicons name="alert-circle-outline" size={18} color={errorColor} />
                  <Text style={[styles.errorText, { color: errorColor }]}>
                    {validationError}
                  </Text>
                </View>
              ) : null}

              {submitError ? (
                <View
                  testID="review-submit-error"
                  style={[
                    styles.errorBanner,
                    { backgroundColor: colors.backgroundSelected, borderColor: errorColor },
                  ]}>
                  <Ionicons name="alert-circle-outline" size={18} color={errorColor} />
                  <Text style={[styles.errorText, { color: errorColor }]}>
                    {submitError}
                  </Text>
                </View>
              ) : null}

              <View style={styles.actions}>
                <Pressable
                  testID="review-submit-button"
                  onPress={() => void handleSave()}
                  disabled={submitting}
                  style={({ pressed }) => [
                    styles.submitButton,
                    { backgroundColor: colors.accent },
                    submitting && styles.disabled,
                    pressed && !submitting && styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={editingReview ? 'Save review changes' : 'Submit review'}
                  accessibilityState={{ disabled: submitting, busy: submitting }}>
                  {submitting ? (
                    <ActivityIndicator size="small" color={Palette.surface} />
                  ) : (
                    <Text style={styles.submitButtonText}>
                      {editingReview ? 'Save Changes' : 'Submit Review'}
                    </Text>
                  )}
                </Pressable>

                <Pressable
                  onPress={onClose}
                  disabled={submitting}
                  style={({ pressed }) => [
                    styles.cancelButton,
                    {
                      backgroundColor: colors.backgroundElement,
                      borderColor: colors.border,
                    },
                    pressed && styles.pressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel review">
                  <Text style={[styles.cancelButtonText, { color: colors.text }]}>
                    Cancel
                  </Text>
                </Pressable>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 20,
  },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    alignItems: 'center',
    padding: Spacing.lg,
  },
  innerColumn: {
    width: '100%',
    maxWidth: Math.min(MaxContentWidth, 520),
    gap: Spacing.md,
  },
  productLabel: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
  },
  productName: {
    fontFamily: FontFamilies.headingSemiBold,
    fontSize: 17,
    marginTop: -6,
  },
  fieldGroup: {
    gap: 6,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  label: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 13.5,
  },
  counter: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
  },
  starsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  starButton: {
    width: 46,
    height: 46,
    borderRadius: Radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 11,
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 14,
  },
  textArea: {
    minHeight: 110,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: Spacing.md,
  },
  errorText: {
    flex: 1,
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    lineHeight: 18,
  },
  actions: {
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  submitButton: {
    minHeight: 48,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.xl,
  },
  submitButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 15,
    color: Palette.surface,
  },
  cancelButton: {
    minHeight: 44,
    borderRadius: Radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.xl,
  },
  cancelButtonText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
  },
  pressed: {
    opacity: 0.8,
  },
  disabled: {
    opacity: 0.55,
  },
});
