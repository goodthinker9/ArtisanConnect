import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Image } from 'expo-image';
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
import { useThemeColors } from '@/context/ThemeContext';
import {
  ApiError,
  ApiNetworkError,
  createArtisanProfile,
  getArtisanProfile,
  getArtisanProfileImageUrl,
  updateArtisanProfile,
  uploadArtisanProfileImage,
  validateProfileImageFile,
  inferProfileImageMimeType,
} from '@/services/artisanApi';
import { SafeImage } from '@/components/home/SafeImage';
import { ArtisanProfile as ArtisanProfileRecord } from '@/types/artisan';

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

interface FormErrors {
  business_name?: string;
  slug?: string;
  craft_specialty?: string;
  region?: string;
  city?: string;
  bio?: string;
}

function validateForm(values: {
  businessName: string;
  slug: string;
  craftSpecialty: string;
  region: string;
  city: string;
  bio: string;
}): FormErrors {
  const errors: FormErrors = {};

  const businessName = values.businessName.trim();
  if (!businessName) {
    errors.business_name = 'Business name is required.';
  } else if (businessName.length < 2) {
    errors.business_name = 'Business name must be at least 2 characters.';
  } else if (businessName.length > 120) {
    errors.business_name = 'Business name cannot exceed 120 characters.';
  }

  const slug = values.slug.trim();
  if (!slug) {
    errors.slug = 'Slug is required.';
  } else if (slug.length < 2) {
    errors.slug = 'Slug must be at least 2 characters.';
  } else if (slug.length > 120) {
    errors.slug = 'Slug cannot exceed 120 characters.';
  } else if (!SLUG_PATTERN.test(slug)) {
    errors.slug =
      'Slug must use lowercase letters, numbers, and single hyphens without leading or trailing hyphens.';
  }

  const craftSpecialty = values.craftSpecialty.trim();
  if (!craftSpecialty) {
    errors.craft_specialty = 'Craft specialty is required.';
  } else if (craftSpecialty.length < 2) {
    errors.craft_specialty = 'Craft specialty must be at least 2 characters.';
  } else if (craftSpecialty.length > 120) {
    errors.craft_specialty = 'Craft specialty cannot exceed 120 characters.';
  }

  const region = values.region.trim();
  if (!region) {
    errors.region = 'Region is required.';
  } else if (region.length < 2) {
    errors.region = 'Region must be at least 2 characters.';
  } else if (region.length > 80) {
    errors.region = 'Region cannot exceed 80 characters.';
  }

  const city = values.city.trim();
  if (!city) {
    errors.city = 'City is required.';
  } else if (city.length < 2) {
    errors.city = 'City must be at least 2 characters.';
  } else if (city.length > 80) {
    errors.city = 'City cannot exceed 80 characters.';
  }

  const bio = values.bio.trim();
  if (bio.length > 0 && bio.length > 2000) {
    errors.bio = 'Bio cannot exceed 2000 characters.';
  }

  return errors;
}

function hasErrors(errors: FormErrors): boolean {
  return Object.values(errors).some(Boolean);
}

export default function ArtisanProfileScreen() {
  const { isAuthenticated, accessToken, refreshArtisanProfile } = useAuth();
  const colors = useThemeColors();
  const themeColors = colors as typeof colors & { error?: string };
  const errorColor = themeColors.error ?? Palette.error;
  const submittingRef = useRef(false);

  const [loadingProfile, setLoadingProfile] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [profile, setProfile] = useState<ArtisanProfileRecord | null>(null);

  const [businessName, setBusinessName] = useState('');
  const [slug, setSlug] = useState('');
  const [craftSpecialty, setCraftSpecialty] = useState('');
  const [region, setRegion] = useState('');
  const [city, setCity] = useState('');
  const [bio, setBio] = useState('');

  const [errors, setErrors] = useState<FormErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [selectedImageUri, setSelectedImageUri] = useState<string | null>(null);
  const [selectedImageFile, setSelectedImageFile] = useState<{
    uri: string;
    name: string;
    size: number | null;
    mimeType: string;
  } | null>(null);
  const [imageValidationError, setImageValidationError] = useState<string | null>(null);
  const [imageUploading, setImageUploading] = useState(false);
  const [imageUploadError, setImageUploadError] = useState<string | null>(null);
  const [imageUploadSuccess, setImageUploadSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated) {
      router.replace('/login');
    }
  }, [isAuthenticated]);

  useEffect(() => {
    let cancelled = false;

    async function loadProfile() {
      if (!accessToken) {
        setLoadingProfile(false);
        setLoadError('Your session is not available. Sign in again and retry.');
        return;
      }

      setLoadingProfile(true);
      setLoadError(null);
      try {
        const loaded = await getArtisanProfile(accessToken);
        if (cancelled) return;
        setProfile(loaded);
        setBusinessName(loaded.business_name);
        setSlug(loaded.slug);
        setCraftSpecialty(loaded.craft_specialty);
        setRegion(loaded.region);
        setCity(loaded.city);
        setBio(loaded.bio ?? '');
      } catch (error) {
        if (cancelled) return;
        if (error instanceof ApiError && (error.code === 'ARTISAN_PROFILE_NOT_FOUND' || error.status === 404)) {
          setProfile(null);
        } else if (error instanceof ApiNetworkError) {
          setLoadError('Could not reach the ArtisanConnect server. Check your connection and retry.');
        } else if (error instanceof ApiError) {
          setLoadError(error.message);
        } else {
          setLoadError('Could not load your artisan profile. Retry.');
        }
      } finally {
        if (!cancelled) {
          setLoadingProfile(false);
        }
      }
    }

    void loadProfile();

    return () => {
      cancelled = true;
    };
  }, [accessToken]);

  const clearFieldError = (field: keyof FormErrors) => {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const currentImageUrl = getArtisanProfileImageUrl(profile);

  const pickProfileImage = async () => {
    setImageUploadError(null);
    setImageUploadSuccess(null);
    setImageValidationError(null);

    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['image/jpeg', 'image/png', 'image/webp'],
        copyToCacheDirectory: true,
        multiple: false,
      });

      if (result.canceled) return;
      const asset = result.assets?.[0];
      if (!asset) {
        setImageValidationError('No image was selected.');
        return;
      }

      const mimeType = inferProfileImageMimeType(asset.name, asset.mimeType);
      const file = {
        uri: asset.uri,
        name: asset.name,
        size: typeof asset.size === 'number' ? asset.size : null,
        mimeType,
      };

      setSelectedImageFile(file);
      setSelectedImageUri(asset.uri);
      setImageValidationError(validateProfileImageFile(file));
    } catch {
      setImageValidationError('Could not open the image picker. Try again.');
    }
  };

  const clearSelectedImage = () => {
    setSelectedImageFile(null);
    setSelectedImageUri(null);
    setImageValidationError(null);
    setImageUploadError(null);
    setImageUploadSuccess(null);
  };

  const handleUploadProfileImage = async () => {
    if (!selectedImageFile || imageUploading) return;

    const validationError = validateProfileImageFile(selectedImageFile);
    if (validationError) {
      setImageValidationError(validationError);
      return;
    }

    if (!accessToken) {
      setImageUploadError('Your session is not available. Sign in again and retry.');
      return;
    }

    setImageUploading(true);
    setImageUploadError(null);
    setImageUploadSuccess(null);
    try {
      const saved = await uploadArtisanProfileImage(accessToken, selectedImageFile);
      setProfile(saved);
      setSelectedImageFile(null);
      setSelectedImageUri(null);
      setImageValidationError(null);
      await refreshArtisanProfile();
      setImageUploadSuccess('Profile image uploaded successfully.');
    } catch (error) {
      if (error instanceof ApiError) {
        setImageUploadError(error.message);
      } else if (error instanceof ApiNetworkError) {
        setImageUploadError(
          'Could not reach the ArtisanConnect server. The image was not uploaded.'
        );
      } else {
        setImageUploadError('Could not upload the profile image. Please try again.');
      }
    } finally {
      setImageUploading(false);
    }
  };

  const handleSubmit = async () => {
    if (submittingRef.current || submitting || loadingProfile) return;

    const nextErrors = validateForm({
      businessName,
      slug,
      craftSpecialty,
      region,
      city,
      bio,
    });
    setErrors(nextErrors);
    setFormError(null);
    setSuccessMessage(null);

    if (hasErrors(nextErrors)) return;

    if (!accessToken) {
      setFormError('Your session is not available. Sign in again and retry.');
      return;
    }

    const input = {
      business_name: businessName.trim(),
      slug: slug.trim(),
      craft_specialty: craftSpecialty.trim(),
      region: region.trim(),
      city: city.trim(),
      bio: bio.trim() ? bio.trim() : null,
    };

    submittingRef.current = true;
    setSubmitting(true);
    try {
      let saved: ArtisanProfileRecord;
      if (profile) {
        saved = await updateArtisanProfile(accessToken, input);
      } else {
        saved = await createArtisanProfile(accessToken, input);
      }

      setProfile(saved);
      setBusinessName(saved.business_name);
      setSlug(saved.slug);
      setCraftSpecialty(saved.craft_specialty);
      setRegion(saved.region);
      setCity(saved.city);
      setBio(saved.bio ?? '');
      await refreshArtisanProfile();
      setSuccessMessage(
        profile ? 'Artisan profile updated successfully.' : 'Artisan profile created successfully.'
      );
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.code === 'ARTISAN_PROFILE_ALREADY_EXISTS') {
          setFormError('An artisan profile already exists. Loading it for editing.');
          try {
            const loaded = await getArtisanProfile(accessToken);
            setProfile(loaded);
            setBusinessName(loaded.business_name);
            setSlug(loaded.slug);
            setCraftSpecialty(loaded.craft_specialty);
            setRegion(loaded.region);
            setCity(loaded.city);
            setBio(loaded.bio ?? '');
            await refreshArtisanProfile();
          } catch {
            // Keep the current form values if reloading fails.
          }
        } else if (error.code === 'ARTISAN_SLUG_ALREADY_EXISTS') {
          setErrors((prev) => ({ ...prev, slug: 'This slug is already in use.' }));
          setFormError(error.message);
        } else {
          setFormError(error.message);
        }
      } else if (error instanceof ApiNetworkError) {
        setFormError('Could not reach the ArtisanConnect server. Your changes were not saved.');
      } else {
        setFormError('Could not save your artisan profile. Please try again.');
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  if (!isAuthenticated) {
    return null;
  }

  const isEditing = profile !== null;
  const title = loadingProfile
    ? 'Artisan Profile'
    : isEditing
      ? 'Edit Artisan Profile'
      : 'Create Artisan Profile';

  return (
    <SafeAreaView
      testID="artisan-profile-screen"
      style={[styles.safeArea, { backgroundColor: colors.background }]}
      edges={['top']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <View style={styles.innerColumn}>
            <View style={styles.header}>
              <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
              <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                {isEditing
                  ? 'Update your workshop details. Protected fields are managed by the server.'
                  : 'Tell buyers about your workshop, craft, and location.'}
              </Text>
            </View>
            <TibebAccentStrip />

            {loadingProfile ? (
              <View
                testID="artisan-profile-loading-card"
                style={[styles.loadingCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
                <ActivityIndicator size="small" color={colors.secondaryAccent} />
                <Text style={[styles.loadingText, { color: colors.textSecondary }]}>Loading profile...</Text>
              </View>
            ) : loadError ? (
              <View
                testID="artisan-profile-error-card"
                style={[styles.errorCard, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
                <Text style={[styles.errorText, { color: errorColor }]}>{loadError}</Text>
                <AuthButton
                  label="Retry"
                  variant="secondary"
                  onPress={() => {
                    setLoadError(null);
                    setLoadingProfile(true);
                    // Trigger reload by changing a dependency is not available; use direct fetch.
                    void (async () => {
                      if (!accessToken) return;
                      try {
                        const loaded = await getArtisanProfile(accessToken);
                        setProfile(loaded);
                        setBusinessName(loaded.business_name);
                        setSlug(loaded.slug);
                        setCraftSpecialty(loaded.craft_specialty);
                        setRegion(loaded.region);
                        setCity(loaded.city);
                        setBio(loaded.bio ?? '');
                      } catch (error) {
                        if (error instanceof ApiError && (error.code === 'ARTISAN_PROFILE_NOT_FOUND' || error.status === 404)) {
                          setProfile(null);
                        } else if (error instanceof ApiError) {
                          setLoadError(error.message);
                        } else {
                          setLoadError('Could not load your artisan profile. Retry.');
                        }
                      } finally {
                        setLoadingProfile(false);
                      }
                    })();
                  }}
                  accessibilityLabel="Retry loading profile"
                />
              </View>
            ) : (
              <View
                testID="artisan-profile-card"
                style={[styles.card, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
                <View style={styles.imageSection}>
                  <Text style={[styles.sectionTitle, { color: colors.text }]}>Profile Image</Text>
                  <View style={styles.imagePreviewRow}>
                    <SafeImage
                      source={currentImageUrl ?? ''}
                      alt="Current profile image"
                      style={[styles.imagePreview, { backgroundColor: colors.backgroundElement }]}
                      fallbackLabel={profile?.business_name ?? 'Profile'}
                    />
                    {selectedImageUri ? (
                      <Image
                        source={{ uri: selectedImageUri }}
                        style={[styles.imagePreview, { backgroundColor: colors.backgroundElement }]}
                        contentFit="cover"
                      />
                    ) : null}
                  </View>

                  {imageValidationError ? (
                    <Text style={[styles.fieldError, { color: errorColor }]}>{imageValidationError}</Text>
                  ) : null}
                  {imageUploadError ? (
                    <View
                      testID="profile-image-error-banner"
                      style={[styles.errorBanner, { backgroundColor: colors.backgroundSelected, borderColor: errorColor }]}>
                      <Text style={[styles.errorBannerText, { color: errorColor }]}>{imageUploadError}</Text>
                    </View>
                  ) : null}
                  {imageUploadSuccess ? (
                    <View
                      testID="profile-image-success-banner"
                      style={[styles.successBanner, { backgroundColor: colors.backgroundSelected, borderColor: colors.secondaryAccent }]}>
                      <Text style={[styles.successBannerText, { color: colors.secondaryAccent }]}>{imageUploadSuccess}</Text>
                    </View>
                  ) : null}

                  <View style={styles.imageButtonRow}>
                    <AuthButton
                      label="Choose Profile Image"
                      variant="secondary"
                      onPress={() => void pickProfileImage()}
                      disabled={imageUploading || submitting}
                      icon="image-outline"
                      accessibilityLabel="Choose profile image"
                    />
                    {selectedImageUri ? (
                      <AuthButton
                        label="Remove Selection"
                        variant="secondary"
                        onPress={clearSelectedImage}
                        disabled={imageUploading}
                        icon="close-circle-outline"
                        accessibilityLabel="Remove selected profile image"
                      />
                    ) : null}
                  </View>

                  {selectedImageUri ? (
                    <AuthButton
                      label="Upload Profile Image"
                      onPress={() => void handleUploadProfileImage()}
                      loading={imageUploading}
                      disabled={
                        imageUploading ||
                        Boolean(imageValidationError) ||
                        !selectedImageFile
                      }
                      icon="cloud-upload-outline"
                      accessibilityLabel="Upload selected profile image"
                    />
                  ) : null}
                </View>

                <AuthTextField
                  label="Business Name *"
                  value={businessName}
                  onChangeText={(text) => {
                    setBusinessName(text);
                    clearFieldError('business_name');
                  }}
                  placeholder="Shiro Meda Weaving"
                  autoCapitalize="words"
                  error={errors.business_name}
                  helperText="2 to 120 characters."
                />

                <AuthTextField
                  label="Slug *"
                  value={slug}
                  onChangeText={(text) => {
                    setSlug(text.toLowerCase());
                    clearFieldError('slug');
                  }}
                  placeholder="shiro-meda-weaving"
                  autoCapitalize="none"
                  autoCorrect={false}
                  error={errors.slug}
                  helperText="Lowercase letters, numbers, and single hyphens."
                />

                <AuthTextField
                  label="Craft Specialty *"
                  value={craftSpecialty}
                  onChangeText={(text) => {
                    setCraftSpecialty(text);
                    clearFieldError('craft_specialty');
                  }}
                  placeholder="Handloom Weaving"
                  autoCapitalize="words"
                  error={errors.craft_specialty}
                  helperText="2 to 120 characters."
                />

                <AuthTextField
                  label="Region *"
                  value={region}
                  onChangeText={(text) => {
                    setRegion(text);
                    clearFieldError('region');
                  }}
                  placeholder="Addis Ababa"
                  autoCapitalize="words"
                  error={errors.region}
                  helperText="2 to 80 characters."
                />

                <AuthTextField
                  label="City *"
                  value={city}
                  onChangeText={(text) => {
                    setCity(text);
                    clearFieldError('city');
                  }}
                  placeholder="Gullele"
                  autoCapitalize="words"
                  error={errors.city}
                  helperText="2 to 80 characters."
                />

                <AuthTextField
                  label="Bio"
                  value={bio}
                  onChangeText={(text) => {
                    setBio(text);
                    clearFieldError('bio');
                  }}
                  placeholder="Tell buyers about your craft and workshop."
                  multiline
                  numberOfLines={4}
                  error={errors.bio}
                  helperText="Optional. Up to 2000 characters."
                />

                {formError ? (
                  <View
                    testID="profile-form-error-banner"
                    style={[styles.errorBanner, { backgroundColor: colors.backgroundSelected, borderColor: errorColor }]}>
                    <Text style={[styles.errorBannerText, { color: errorColor }]}>{formError}</Text>
                  </View>
                ) : null}

                {successMessage ? (
                  <View
                    testID="profile-form-success-banner"
                    style={[styles.successBanner, { backgroundColor: colors.backgroundSelected, borderColor: colors.secondaryAccent }]}>
                    <Text style={[styles.successBannerText, { color: colors.secondaryAccent }]}>{successMessage}</Text>
                  </View>
                ) : null}

                <AuthButton
                  label={isEditing ? 'Save Changes' : 'Create Profile'}
                  onPress={handleSubmit}
                  loading={submitting}
                  disabled={submitting || loadingProfile}
                  icon={isEditing ? 'save-outline' : 'add-circle-outline'}
                  accessibilityLabel={isEditing ? 'Save artisan profile changes' : 'Create artisan profile'}
                />
              </View>
            )}

            {!loadingProfile && !loadError ? (
              <View style={styles.managementSection}>
                <AuthButton
                  label="Upload Verification Document"
                  onPress={() => router.push('/artisan/document-upload')}
                  icon="cloud-upload-outline"
                  accessibilityLabel="Upload verification document"
                />
                <AuthButton
                  label="View Submitted Documents"
                  variant="secondary"
                  onPress={() => router.push('/artisan/documents')}
                  icon="documents-outline"
                  accessibilityLabel="View submitted documents"
                />
                <AuthButton
                  label="Verification Status"
                  variant="secondary"
                  onPress={() => router.push('/artisan/verification')}
                  icon="shield-checkmark-outline"
                  accessibilityLabel="View verification status"
                />
              </View>
            ) : null}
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
  scrollContent: {
    alignItems: 'center',
    padding: Spacing.lg,
    paddingBottom: Spacing.xl,
  },
  innerColumn: {
    width: '100%',
    maxWidth: Math.min(MaxContentWidth, 520),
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
  managementSection: {
    gap: Spacing.md,
  },
  imageSection: {
    gap: Spacing.md,
  },
  imagePreviewRow: {
    flexDirection: 'row',
    gap: Spacing.md,
    alignItems: 'center',
  },
  imagePreview: {
    width: 96,
    height: 96,
    borderRadius: Radius.lg,
    backgroundColor: Palette.surfaceMuted,
  },
  imageButtonRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    flexWrap: 'wrap',
  },
  sectionTitle: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 14,
    color: Palette.charcoal,
  },
  fieldError: {
    fontFamily: FontFamilies.bodyMedium,
    fontSize: 12,
    color: Palette.error,
  },
});