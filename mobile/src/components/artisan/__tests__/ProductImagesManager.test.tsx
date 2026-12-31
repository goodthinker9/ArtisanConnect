/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import { StyleSheet } from 'react-native';

import { ProductImagesManager } from '@/components/artisan/ProductImagesManager';
import { Palette } from '@/constants/theme';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('expo-image', () => ({
  Image: () => null,
}));

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(),
}));

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: any) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/context/ThemeContext', () => ({
  useThemeContext: jest.fn(),
  useThemeColors: jest.fn(),
}));

jest.mock('@/services/artisanProductsApi', () => ({
  deleteArtisanProductImage: jest.fn(),
  setPrimaryArtisanProductImage: jest.fn(),
  uploadArtisanProductImage: jest.fn(),
  validateProductImageFile: jest.fn(() => null),
  inferProductImageMimeType: jest.fn(() => 'image/png'),
  MAX_PRODUCT_IMAGES_PER_PRODUCT: 10,
}));

import { useThemeColors, useThemeContext } from '@/context/ThemeContext';
import * as api from '@/services/artisanProductsApi';

const mockedUseThemeContext = useThemeContext as jest.MockedFunction<typeof useThemeContext>;
const mockedUseThemeColors = useThemeColors as jest.MockedFunction<typeof useThemeColors>;

const lightColors = {
  background: '#F7F3EA',
  backgroundElement: '#FFFFFF',
  backgroundSelected: '#F3E3DA',
  text: '#292824',
  textSecondary: '#666259',
  accent: '#B85C38',
  secondaryAccent: '#244A3D',
  border: '#E4DDD0',
};
const darkColors = {
  background: '#171512',
  backgroundElement: '#24201A',
  backgroundSelected: '#2F2A23',
  text: '#F4EFE4',
  textSecondary: '#C8C0B2',
  accent: '#D47A56',
  secondaryAccent: '#6FA08F',
  border: '#3A342C',
};

function flatStyle(node: { props: { style?: any } }) {
  return StyleSheet.flatten(node.props.style) ?? {};
}

const baseProps: any = {
  productId: 'prod-1',
  productName: 'Test Product',
  accessToken: 'token',
  images: [],
  editable: true,
  onApplyServerImages: jest.fn(),
};

const oneImage = [
  {
    id: 'img-1',
    image_url: 'https://example.com/a.png',
    alt_text: 'Alt',
    is_primary: true,
    display_order: 0,
    file_size_bytes: 1000,
    created_at: '2026-01-01',
  },
];

const twoImages = [
  { ...oneImage[0] },
  {
    id: 'img-2',
    image_url: 'https://example.com/b.png',
    alt_text: 'Alt2',
    is_primary: false,
    display_order: 1,
    file_size_bytes: 2000,
    created_at: '2026-01-02',
  },
];

beforeEach(() => {
  jest.resetAllMocks();
  mockedUseThemeContext.mockReturnValue({ preference: 'system', setPreference: jest.fn(), resolvedTheme: 'light', isThemeReady: true } as any);
  mockedUseThemeColors.mockReturnValue(lightColors as any);
  (api.deleteArtisanProductImage as jest.Mock).mockResolvedValue({ images: [], promoted_primary_image_id: null });
  (api.setPrimaryArtisanProductImage as jest.Mock).mockResolvedValue({ images: twoImages });
  (api.uploadArtisanProductImage as jest.Mock).mockResolvedValue({ images: oneImage });
  (api.validateProductImageFile as jest.Mock).mockReturnValue(null);
  (api.inferProductImageMimeType as jest.Mock).mockReturnValue('image/png');
});

afterEach(() => {
  cleanup();
});

describe('ProductImagesManager', () => {
  it('renders empty state in light mode', async () => {
    await render(<ProductImagesManager {...baseProps} />);
    await waitFor(() => {
      expect(screen.getByText('Product Photos')).toBeTruthy();
      expect(screen.getByText('No Uploaded Photos Yet')).toBeTruthy();
    });
  });

  it('renders in dark mode', async () => {
    mockedUseThemeColors.mockReturnValue(darkColors as any);
    mockedUseThemeContext.mockReturnValue({ preference: 'dark', setPreference: jest.fn(), resolvedTheme: 'dark', isThemeReady: true } as any);
    await render(<ProductImagesManager {...baseProps} />);
    await waitFor(() => {
      expect(screen.getByText('Product Photos')).toBeTruthy();
    });
  });

  it('shows count badge with theme-aware colors in dark mode', async () => {
    mockedUseThemeColors.mockReturnValue(darkColors as any);
    mockedUseThemeContext.mockReturnValue({ preference: 'dark', setPreference: jest.fn(), resolvedTheme: 'dark', isThemeReady: true } as any);
    await render(<ProductImagesManager {...baseProps} images={oneImage as any} />);
    await waitFor(() => {
      expect(screen.getByText('1/10 uploaded')).toBeTruthy();
    });
  });

  it('delete image calls delete API after confirm', async () => {
    (globalThis as any).alert = jest.fn();
    const { Alert } = require('react-native');
    jest.spyOn(Alert, 'alert').mockImplementation((_title: any, _msg: any, buttons: any) => {
      const removeBtn = buttons.find((b: any) => b.text === 'Remove');
      removeBtn?.onPress?.();
    });

    await render(<ProductImagesManager {...baseProps} images={oneImage as any} />);
    await waitFor(() => {
      expect(screen.getByLabelText('Remove photo 1')).toBeTruthy();
    });
    fireEvent.press(screen.getByLabelText('Remove photo 1'));
    await waitFor(() => {
      expect(api.deleteArtisanProductImage).toHaveBeenCalledWith('token', 'prod-1', 'img-1');
    });
  });

  it('set primary image calls primary API', async () => {
    await render(<ProductImagesManager {...baseProps} images={twoImages as any} />);
    await waitFor(() => {
      expect(screen.getByLabelText('Set photo 2 as primary')).toBeTruthy();
    });
    fireEvent.press(screen.getByLabelText('Set photo 2 as primary'));
    await waitFor(() => {
      expect(api.setPrimaryArtisanProductImage).toHaveBeenCalledWith('token', 'prod-1', 'img-2');
    });
  });

  it('uploads a selected image and applies server images', async () => {
    const getDocumentAsync = (require('expo-document-picker') as any)
      .getDocumentAsync as jest.Mock;
    getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///photo.png', name: 'photo.png', size: 123, mimeType: 'image/png' },
      ],
    });
    const onApplyServerImages = jest.fn();
    (api.uploadArtisanProductImage as jest.Mock).mockResolvedValue({ images: oneImage });

    await render(
      <ProductImagesManager {...baseProps} onApplyServerImages={onApplyServerImages} />
    );
    await waitFor(() => {
      expect(screen.getByLabelText('Select product photos from device')).toBeTruthy();
    });
    fireEvent.press(screen.getByLabelText('Select product photos from device'));
    await waitFor(() => {
      expect(screen.getByText('photo.png')).toBeTruthy();
      expect(screen.getByLabelText('Upload selected photos')).toBeTruthy();
    });
    fireEvent.press(screen.getByLabelText('Upload selected photos'));
    await waitFor(() => {
      expect(api.uploadArtisanProductImage).toHaveBeenCalledWith(
        'token',
        'prod-1',
        { uri: 'file:///photo.png', name: 'photo.png', size: 123, mimeType: 'image/png' },
        { alt_text: undefined },
        expect.any(AbortSignal)
      );
      expect(onApplyServerImages).toHaveBeenCalledWith(oneImage);
      expect(screen.getByText('1 product photo uploaded successfully.')).toBeTruthy();
    });
  });

  it('shows upload failure and retry option', async () => {
    const getDocumentAsync = (require('expo-document-picker') as any)
      .getDocumentAsync as jest.Mock;
    getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///photo.png', name: 'photo.png', size: 123, mimeType: 'image/png' },
      ],
    });
    (api.uploadArtisanProductImage as jest.Mock).mockRejectedValue(new Error('Upload failed'));

    await render(<ProductImagesManager {...baseProps} />);
    await waitFor(() => {
      expect(screen.getByLabelText('Select product photos from device')).toBeTruthy();
    });
    fireEvent.press(screen.getByLabelText('Select product photos from device'));
    await waitFor(() => {
      expect(screen.getByLabelText('Upload selected photos')).toBeTruthy();
    });
    fireEvent.press(screen.getByLabelText('Upload selected photos'));
    await waitFor(() => {
      expect(screen.getByText('Upload failed. Failed selections do not count toward submission eligibility.')).toBeTruthy();
      expect(screen.getByLabelText('Retry uploading photo.png')).toBeTruthy();
    });
  });

  it('uploads custom alt text', async () => {
    const getDocumentAsync = (require('expo-document-picker') as any)
      .getDocumentAsync as jest.Mock;
    getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///photo.png', name: 'photo.png', size: 123, mimeType: 'image/png' },
      ],
    });
    const onApplyServerImages = jest.fn();
    (api.uploadArtisanProductImage as jest.Mock).mockResolvedValue({ images: oneImage });

    await render(
      <ProductImagesManager {...baseProps} onApplyServerImages={onApplyServerImages} />
    );
    await waitFor(() => {
      expect(screen.getByLabelText('Select product photos from device')).toBeTruthy();
    });
    fireEvent.press(screen.getByLabelText('Select product photos from device'));
    await waitFor(() => {
      expect(screen.getByLabelText('Alt text for photo.png')).toBeTruthy();
    });
    fireEvent.changeText(screen.getByLabelText('Alt text for photo.png'), 'Custom alt');
    await waitFor(() => {
      expect(screen.getByLabelText('Alt text for photo.png').props.value).toBe('Custom alt');
    });
    fireEvent.press(screen.getByLabelText('Upload selected photos'));
    await waitFor(() => {
      expect(api.uploadArtisanProductImage).toHaveBeenCalledWith(
        'token',
        'prod-1',
        { uri: 'file:///photo.png', name: 'photo.png', size: 123, mimeType: 'image/png' },
        { alt_text: 'Custom alt' },
        expect.any(AbortSignal)
      );
    });
  });

  it('applies light theme colors to card, empty state, badges, rows, and buttons', async () => {
    await render(<ProductImagesManager {...baseProps} images={twoImages as any} />);
    await waitFor(() => {
      expect(screen.getByTestId('product-images-card')).toBeTruthy();
    });

    expect(flatStyle(screen.getByTestId('product-images-card'))).toMatchObject({
      backgroundColor: lightColors.backgroundElement,
      borderColor: lightColors.border,
    });
    expect(flatStyle(screen.getByTestId('product-images-count-pill'))).toMatchObject({
      backgroundColor: lightColors.backgroundSelected,
      borderColor: lightColors.secondaryAccent,
    });
    expect(flatStyle(screen.getByTestId('product-image-row-img-1'))).toMatchObject({
      backgroundColor: lightColors.backgroundSelected,
      borderColor: lightColors.border,
    });
    expect(flatStyle(screen.getByTestId('product-image-primary-badge-img-1'))).toMatchObject({
      backgroundColor: lightColors.secondaryAccent,
    });
    expect(flatStyle(screen.getByText('Primary'))).toMatchObject({
      color: Palette.surface,
    });
    expect(flatStyle(screen.getByTestId('product-image-order-badge-img-2'))).toMatchObject({
      backgroundColor: lightColors.backgroundElement,
      borderColor: lightColors.border,
    });
    expect(flatStyle(screen.getByText('Photo #2'))).toMatchObject({
      color: lightColors.textSecondary,
    });
    expect(flatStyle(screen.getByLabelText('Set photo 2 as primary'))).toMatchObject({
      backgroundColor: lightColors.backgroundElement,
      borderColor: lightColors.secondaryAccent,
    });
    expect(flatStyle(screen.getByText('Set Primary'))).toMatchObject({
      color: lightColors.secondaryAccent,
    });
    expect(flatStyle(screen.getByLabelText('Remove photo 1'))).toMatchObject({
      backgroundColor: lightColors.backgroundSelected,
      borderColor: Palette.error,
    });
    expect(flatStyle(screen.getByLabelText('Select product photos from device'))).toMatchObject({
      backgroundColor: lightColors.backgroundElement,
      borderColor: lightColors.secondaryAccent,
    });
  });

  it('applies dark theme colors to card, empty state, badges, rows, and buttons', async () => {
    const darkWithError = { ...darkColors, error: '#E57373' };
    mockedUseThemeColors.mockReturnValue(darkWithError as any);
    mockedUseThemeContext.mockReturnValue({
      preference: 'dark',
      setPreference: jest.fn(),
      resolvedTheme: 'dark',
      isThemeReady: true,
    } as any);

    await render(<ProductImagesManager {...baseProps} images={twoImages as any} />);
    await waitFor(() => {
      expect(screen.getByTestId('product-images-card')).toBeTruthy();
    });

    expect(flatStyle(screen.getByTestId('product-images-card'))).toMatchObject({
      backgroundColor: darkWithError.backgroundElement,
      borderColor: darkWithError.border,
    });
    expect(flatStyle(screen.getByTestId('product-images-count-pill'))).toMatchObject({
      backgroundColor: darkWithError.backgroundSelected,
      borderColor: darkWithError.secondaryAccent,
    });
    expect(flatStyle(screen.getByTestId('product-image-row-img-1'))).toMatchObject({
      backgroundColor: darkWithError.backgroundSelected,
      borderColor: darkWithError.border,
    });
    expect(flatStyle(screen.getByTestId('product-image-primary-badge-img-1'))).toMatchObject({
      backgroundColor: darkWithError.secondaryAccent,
    });
    expect(flatStyle(screen.getByTestId('product-image-order-badge-img-2'))).toMatchObject({
      backgroundColor: darkWithError.backgroundElement,
      borderColor: darkWithError.border,
    });
    expect(flatStyle(screen.getByText('Photo #2'))).toMatchObject({
      color: darkWithError.textSecondary,
    });
    expect(flatStyle(screen.getByLabelText('Set photo 2 as primary'))).toMatchObject({
      backgroundColor: darkWithError.backgroundElement,
      borderColor: darkWithError.secondaryAccent,
    });
    expect(flatStyle(screen.getByLabelText('Remove photo 1'))).toMatchObject({
      backgroundColor: darkWithError.backgroundSelected,
      borderColor: darkWithError.error,
    });
    expect(flatStyle(screen.getByLabelText('Select product photos from device'))).toMatchObject({
      backgroundColor: darkWithError.backgroundElement,
      borderColor: darkWithError.secondaryAccent,
    });
  });

  it('applies theme colors to empty state notice and count pill', async () => {
    mockedUseThemeColors.mockReturnValue(darkColors as any);
    await render(<ProductImagesManager {...baseProps} images={[]} />);
    await waitFor(() => {
      expect(screen.getByTestId('product-images-empty-notice')).toBeTruthy();
    });

    expect(flatStyle(screen.getByTestId('product-images-count-pill'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.accent,
    });
    expect(flatStyle(screen.getByTestId('product-images-empty-notice'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.border,
    });
    expect(flatStyle(screen.getByText('No Uploaded Photos Yet'))).toMatchObject({
      color: darkColors.text,
    });
  });

  it('applies dark theme colors to alt-text input, warning banner, upload, retry, and error states', async () => {
    const darkWithError = { ...darkColors, error: '#E57373' };
    mockedUseThemeColors.mockReturnValue(darkWithError as any);
    const getDocumentAsync = (require('expo-document-picker') as any)
      .getDocumentAsync as jest.Mock;
    getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///photo.png', name: 'photo.png', size: 123, mimeType: 'image/png' },
      ],
    });
    (api.uploadArtisanProductImage as jest.Mock).mockRejectedValue(new Error('Upload failed'));

    await render(<ProductImagesManager {...baseProps} />);
    fireEvent.press(screen.getByLabelText('Select product photos from device'));
    await waitFor(() => {
      expect(screen.getByLabelText('Alt text for photo.png')).toBeTruthy();
    });

    expect(flatStyle(screen.getByTestId('product-images-local-warning-banner'))).toMatchObject({
      backgroundColor: darkWithError.backgroundSelected,
      borderColor: darkWithError.border,
    });

    const altInput = screen.getByLabelText('Alt text for photo.png');
    expect(flatStyle(altInput)).toMatchObject({
      backgroundColor: darkWithError.backgroundSelected,
      borderColor: darkWithError.border,
      color: darkWithError.text,
    });
    expect(altInput.props.placeholderTextColor).toBe(darkWithError.textSecondary);

    const uploadBtn = screen.getByLabelText('Upload selected photos');
    expect(flatStyle(uploadBtn)).toMatchObject({
      backgroundColor: darkWithError.secondaryAccent,
    });
    expect(flatStyle(screen.getByText('Upload Selected Photo'))).toMatchObject({
      color: Palette.surface,
    });

    fireEvent.press(uploadBtn);
    await waitFor(() => {
      expect(screen.getByTestId('product-images-error-banner')).toBeTruthy();
      expect(screen.getByLabelText('Retry uploading photo.png')).toBeTruthy();
    });

    expect(flatStyle(screen.getByTestId('product-images-error-banner'))).toMatchObject({
      backgroundColor: darkWithError.backgroundSelected,
      borderColor: darkWithError.error,
    });
    expect(flatStyle(screen.getByTestId('pending-image-card-photo.png'))).toMatchObject({
      backgroundColor: darkWithError.backgroundSelected,
      borderColor: darkWithError.error,
    });
    expect(flatStyle(screen.getByLabelText('Retry uploading photo.png'))).toMatchObject({
      backgroundColor: darkWithError.backgroundElement,
      borderColor: darkWithError.secondaryAccent,
    });
    expect(flatStyle(screen.getByText('Retry Upload'))).toMatchObject({
      color: darkWithError.secondaryAccent,
    });
  });

  it('applies dark theme colors to success banner after upload', async () => {
    mockedUseThemeColors.mockReturnValue(darkColors as any);
    const getDocumentAsync = (require('expo-document-picker') as any)
      .getDocumentAsync as jest.Mock;
    getDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [
        { uri: 'file:///photo.png', name: 'photo.png', size: 123, mimeType: 'image/png' },
      ],
    });
    (api.uploadArtisanProductImage as jest.Mock).mockResolvedValue({ images: oneImage });

    await render(<ProductImagesManager {...baseProps} />);
    fireEvent.press(screen.getByLabelText('Select product photos from device'));
    await waitFor(() => {
      expect(screen.getByLabelText('Upload selected photos')).toBeTruthy();
    });
    fireEvent.press(screen.getByLabelText('Upload selected photos'));
    await waitFor(() => {
      expect(screen.getByTestId('product-images-success-banner')).toBeTruthy();
    });

    expect(flatStyle(screen.getByTestId('product-images-success-banner'))).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.border,
    });
    expect(flatStyle(screen.getByText('1 product photo uploaded successfully.'))).toMatchObject({
      color: darkColors.secondaryAccent,
    });
  });

  it('applies theme colors to full-screen preview modal container', async () => {
    mockedUseThemeColors.mockReturnValue(darkColors as any);
    await render(<ProductImagesManager {...baseProps} images={oneImage as any} />);
    await waitFor(() => {
      expect(screen.getByLabelText('Preview uploaded photo 1')).toBeTruthy();
    });

    fireEvent.press(screen.getByLabelText('Preview uploaded photo 1'));
    await waitFor(() => {
      expect(screen.getByTestId('product-image-preview-modal')).toBeTruthy();
    });

    expect(flatStyle(screen.getByTestId('product-image-preview-modal'))).toMatchObject({
      backgroundColor: darkColors.backgroundElement,
    });
  });
});
