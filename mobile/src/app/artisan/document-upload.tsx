import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AuthButton } from '@/components/auth/AuthButton';
import { AuthTextField } from '@/components/auth/AuthTextField';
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
  UploadableFile,
  uploadArtisanDocument,
  validateUploadableFile,
} from '@/services/artisanApi';
import { ArtisanDocumentType } from '@/types/artisan';

const DOCUMENT_TYPE_OPTIONS: { value: ArtisanDocumentType; label: string }[] = [
  { value: 'national_id', label: 'National ID' },
  { value: 'business_license', label: 'Business License' },
  { value: 'craft_certificate', label: 'Craft Certificate' },
  { value: 'workshop_photo', label: 'Workshop Photo' },
  { value: 'other', label: 'Other' },
];

const ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function validateNotes(notes: string): string | null {
  const trimmed = notes.trim();
  if (trimmed.length > 500) {
    return 'Notes cannot exceed 500 characters.';
  }
  return null;
}

export default function ArtisanDocumentUploadScreen() {
  const { isAuthenticated, accessToken, refreshArtisanProfile } = useAuth();
  const submittingRef = useRef(false);

  const [documentType, setDocumentType] = useState<ArtisanDocumentType>('national_id');
  const [notes, setNotes] = useState('');
  const [selectedFile, setSelectedFile] = useState<UploadableFile | null>(null);
  const [sizeKnown, setSizeKnown] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [refreshWarning, setRefreshWarning] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isAuthenticated) {
      router.replace('/login');
    }
  }, [isAuthenticated]);

  const pickFile = async () => {
    setFileError(null);
    setFormError(null);
    setSuccessMessage(null);
    setRefreshWarning(null);

    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ALLOWED_MIME_TYPES,
        copyToCacheDirectory: true,
        multiple: false,
      });

      if (result.canceled) {
        return;
      }

      const asset = result.assets[0];
      if (!asset) {
        setFileError('No file was selected.');
        return;
      }

      const mimeType = asset.mimeType ?? '';
      const size = asset.size ?? 0;
      const known = asset.size !== undefined;
      const file: UploadableFile = {
        uri: asset.uri,
        name: asset.name,
        size,
        mimeType,
      };

      setSizeKnown(known);
      setSelectedFile(file);

      if (known) {
        const validationError = validateUploadableFile(file);
        setFileError(validationError);
      } else if (mimeType && !ALLOWED_MIME_TYPES.includes(mimeType)) {
        setFileError('Only JPEG, PNG, WebP, and PDF files are supported.');
      } else {
        setFileError(null);
      }
    } catch {
      setFileError('Could not open the file picker. Try again.');
    }
  };

  const clearSelectedFile = () => {
    setSelectedFile(null);
    setSizeKnown(false);
    setFileError(null);
    setRefreshWarning(null);
  };

  const handleSubmit = async () => {
    if (submittingRef.current || submitting) return;

    setFormError(null);
    setSuccessMessage(null);
    setRefreshWarning(null);

    const notesError = validateNotes(notes);
    if (notesError) {
      setFormError(notesError);
      return;
    }

    if (!selectedFile) {
      setFormError('Select a document before uploading.');
      return;
    }

    if (sizeKnown) {
      const validationError = validateUploadableFile(selectedFile);
      if (validationError) {
        setFileError(validationError);
        return;
      }
    }

    if (!accessToken) {
      setFormError('Your session is not available. Sign in again and retry.');
      return;
    }

    const metadata = {
      document_type: documentType,
      notes: notes.trim() ? notes.trim() : undefined,
    };

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const uploaded = await uploadArtisanDocument(accessToken, selectedFile, metadata);
      setSuccessMessage(`${uploaded.file_name} uploaded successfully.`);
      setSelectedFile(null);
      setSizeKnown(false);
      setNotes('');
      try {
        await refreshArtisanProfile();
      } catch (refreshError) {
        if (__DEV__) {
          console.warn('Artisan profile refresh failed after document upload', refreshError);
        }
        setRefreshWarning(
          'Your document was uploaded successfully, but your profile could not be refreshed. Check Submitted Documents if your status does not update.'
        );
      }
    } catch (uploadError) {
      if (uploadError instanceof ApiError) {
        setFormError(uploadError.message);
      } else if (uploadError instanceof ApiNetworkError) {
        setFormError(
          'Could not confirm whether your document was uploaded. Check Submitted Documents before trying again.'
        );
      } else {
        setFormError('Could not upload the document. Please try again.');
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  if (!isAuthenticated) {
    return null;
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        <View style={styles.innerColumn}>
          <View style={styles.header}>
            <Text style={styles.title}>Upload Verification Document</Text>
            <Text style={styles.subtitle}>
              Upload one document at a time. Accepted files: JPEG, PNG, WebP, and PDF up to 10 MB.
            </Text>
          </View>
          <TibebAccentStrip />

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Document Type</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.typeRow}>
              {DOCUMENT_TYPE_OPTIONS.map((option) => {
                const selected = option.value === documentType;
                return (
                  <Pressable
                    key={option.value}
                    style={({ pressed }) => [
                      styles.typeChip,
                      selected && styles.typeChipSelected,
                      pressed && styles.typeChipPressed,
                    ]}
                    onPress={() => setDocumentType(option.value)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}>
                    <Text style={[styles.typeChipText, selected && styles.typeChipTextSelected]}>
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <Text style={styles.sectionTitle}>Selected File</Text>
            {selectedFile ? (
              <View style={styles.fileCard}>
                <View style={styles.fileIcon}>
                  <Ionicons name="document-outline" size={22} color={Palette.forestGreen} />
                </View>
                <View style={styles.fileInfo}>
                  <Text style={styles.fileName} numberOfLines={1}>
                    {selectedFile.name}
                  </Text>
                  <Text style={styles.fileMeta}>
                    {sizeKnown ? formatBytes(selectedFile.size) : 'Size unavailable'}
                    {selectedFile.mimeType ? ` • ${selectedFile.mimeType}` : ''}
                  </Text>
                </View>
                <Pressable
                  onPress={clearSelectedFile}
                  accessibilityRole="button"
                  accessibilityLabel="Remove selected file">
                  <Ionicons name="close-circle" size={22} color={Palette.textMuted} />
                </Pressable>
              </View>
            ) : (
              <View style={styles.emptyFileCard}>
                <Ionicons name="cloud-upload-outline" size={30} color={Palette.textMuted} />
                <Text style={styles.emptyFileText}>No file selected.</Text>
              </View>
            )}

            {fileError ? <Text style={styles.fieldError}>{fileError}</Text> : null}

            <AuthButton
              label="Choose File"
              variant="secondary"
              onPress={() => void pickFile()}
              disabled={submitting}
              icon="folder-open-outline"
              accessibilityLabel="Choose verification document"
            />

            <AuthTextField
              label="Notes"
              value={notes}
              onChangeText={(text) => {
                setNotes(text);
                setFormError(null);
              }}
              placeholder="Optional notes for the reviewer."
              multiline
              numberOfLines={3}
              helperText="Optional. Maximum 500 characters."
            />

            {formError ? (
              <View style={styles.errorBanner}>
                <Text style={styles.errorBannerText}>{formError}</Text>
              </View>
            ) : null}

            {successMessage ? (
              <View style={styles.successBanner}>
                <Text style={styles.successBannerText}>{successMessage}</Text>
              </View>
            ) : null}

            {refreshWarning ? (
              <View style={styles.warningBanner}>
                <Text style={styles.warningBannerText}>{refreshWarning}</Text>
              </View>
            ) : null}

            <AuthButton
              label="Upload Document"
              onPress={() => void handleSubmit()}
              loading={submitting}
              disabled={submitting || !selectedFile || Boolean(fileError)}
              icon="cloud-upload-outline"
              accessibilityLabel="Upload selected document"
            />

            {successMessage ? (
              <AuthButton
                label="View Submitted Documents"
                variant="secondary"
                onPress={() => router.push('/artisan/documents')}
                icon="documents-outline"
                accessibilityLabel="View submitted documents"
              />
            ) : null}
          </View>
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
  card: {
    backgroundColor: Palette.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: Spacing.xl,
    gap: Spacing.md,
    ...CardShadow,
  },
  sectionTitle: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.charcoal,
  },
  typeRow: {
    gap: Spacing.sm,
    paddingBottom: Spacing.xs,
  },
  typeChip: {
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    backgroundColor: Palette.surface,
  },
  typeChipSelected: {
    borderColor: Palette.forestGreen,
    backgroundColor: Palette.forestGreenSoft,
  },
  typeChipPressed: {
    opacity: 0.8,
  },
  typeChipText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 13,
    color: Palette.textSecondary,
  },
  typeChipTextSelected: {
    color: Palette.forestGreen,
  },
  emptyFileCard: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: Palette.border,
    borderRadius: Radius.md,
    padding: Spacing.lg,
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Palette.warmIvory,
  },
  emptyFileText: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 13,
    color: Palette.textSecondary,
  },
  fileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.md,
    padding: Spacing.md,
    backgroundColor: Palette.warmIvory,
  },
  fileIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Palette.forestGreenSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileInfo: {
    flex: 1,
    gap: 2,
  },
  fileName: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.charcoal,
  },
  fileMeta: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12,
    color: Palette.textSecondary,
  },
  fieldError: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
    color: Palette.error,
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
  successBanner: {
    backgroundColor: Palette.forestGreenSoft,
    borderWidth: 1,
    borderColor: Palette.forestGreen,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  successBannerText: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12.5,
    lineHeight: 18,
    color: Palette.forestGreen,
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
});
