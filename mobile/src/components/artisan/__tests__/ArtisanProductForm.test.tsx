/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import React from 'react';

import { ArtisanProductForm } from '@/components/artisan/ArtisanProductForm';
import { Colors, Palette } from '@/constants/theme';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: any) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/context/ThemeContext', () => ({
  useThemeContext: jest.fn(),
  useThemeColors: jest.fn(),
}));

import { useThemeColors, useThemeContext } from '@/context/ThemeContext';

const mockedUseThemeContext = useThemeContext as jest.MockedFunction<typeof useThemeContext>;
const mockedUseThemeColors = useThemeColors as jest.MockedFunction<typeof useThemeColors>;

const lightColors = Colors.light as any;
const darkColors = Colors.dark as any;

const validInitialValues = {
  categoryId: '11111111-2222-3333-4444-555555555555',
  name: 'Valid Name',
  description: 'Valid description',
  basePriceEtb: '100',
  stockQuantity: '5',
  originRegion: 'Addis Ababa',
  craftsmanship: '',
  materialsText: '',
  specificationsText: '',
  isHandmade: true,
};

const baseProps: any = {
  mode: 'create',
  categories: [{ id: '11111111-2222-3333-4444-555555555555', name: 'Textiles', is_active: true, description: 'desc' }],
  initialValues: {
    categoryId: '',
    name: '',
    description: '',
    basePriceEtb: '',
    stockQuantity: '',
    originRegion: '',
    craftsmanship: '',
    materialsText: '',
    specificationsText: '',
    isHandmade: true,
  },
  submitLabel: 'Save Product',
  onSubmit: jest.fn().mockResolvedValue(undefined),
  submitting: false,
  submitAction: null,
  submitError: null,
};

beforeEach(() => {
  jest.resetAllMocks();
  mockedUseThemeContext.mockReturnValue({ preference: 'system', setPreference: jest.fn(), resolvedTheme: 'light', isThemeReady: true } as any);
  mockedUseThemeColors.mockReturnValue(lightColors as any);
});

afterEach(() => {
  cleanup();
});

describe('ArtisanProductForm', () => {
  it('renders in light mode', async () => {
    await render(<ArtisanProductForm {...baseProps} />);
    await waitFor(() => {
      expect(screen.getByText('Product Name *')).toBeTruthy();
      expect(screen.getByText('Save Product')).toBeTruthy();
    });
  });

  it('renders in dark mode', async () => {
    mockedUseThemeColors.mockReturnValue(darkColors as any);
    mockedUseThemeContext.mockReturnValue({ preference: 'dark', setPreference: jest.fn(), resolvedTheme: 'dark', isThemeReady: true } as any);
    await render(<ArtisanProductForm {...baseProps} />);
    await waitFor(() => {
      expect(screen.getByText('Product Name *')).toBeTruthy();
    });
  });

  it('shows validation error when submitting empty', async () => {
    await render(<ArtisanProductForm {...baseProps} />);
    await waitFor(() => {
      expect(screen.getByText('Save Product')).toBeTruthy();
    });
    fireEvent.press(screen.getByText('Save Product'));
    await waitFor(() => {
      expect(screen.getByText('Please select an active category.')).toBeTruthy();
    });
  });

  it('opens category modal and selects a category', async () => {
    await render(<ArtisanProductForm {...baseProps} />);
    await waitFor(() => {
      expect(screen.getByLabelText('Select product category')).toBeTruthy();
    });
    fireEvent.press(screen.getByLabelText('Select product category'));
    await waitFor(() => {
      expect(screen.getByText('Select Category')).toBeTruthy();
      expect(screen.getByText('Textiles')).toBeTruthy();
    });
    fireEvent.press(screen.getByText('Textiles'));
    await waitFor(() => {
      expect(screen.getByText('Textiles')).toBeTruthy();
    });
  });

  it('renders category modal in dark mode', async () => {
    mockedUseThemeColors.mockReturnValue(darkColors as any);
    mockedUseThemeContext.mockReturnValue({ preference: 'dark', setPreference: jest.fn(), resolvedTheme: 'dark', isThemeReady: true } as any);
    await render(<ArtisanProductForm {...baseProps} />);
    await waitFor(() => {
      expect(screen.getByLabelText('Select product category')).toBeTruthy();
    });
    fireEvent.press(screen.getByLabelText('Select product category'));
    await waitFor(() => {
      expect(screen.getByText('Select Category')).toBeTruthy();
    });
  });

  it('renders warning banner when resubmitDisabledNotice provided', async () => {
    await render(<ArtisanProductForm {...baseProps} resubmitLabel="Resubmit" onResubmit={jest.fn()} resubmitDisabledNotice="Cannot resubmit now" />);
    await waitFor(() => {
      expect(screen.getByText('Cannot resubmit now')).toBeTruthy();
    });
  });

  it('renders error banner when submitError provided', async () => {
    await render(<ArtisanProductForm {...baseProps} submitError="Something went wrong" />);
    await waitFor(() => {
      expect(screen.getByText('Something went wrong')).toBeTruthy();
    });
  });

  it('allows successful submission after correcting fields', async () => {
    const onSubmit = jest.fn().mockResolvedValue(undefined);
    const onResubmit = jest.fn().mockResolvedValue(undefined);
    const props = {
      ...baseProps,
      onSubmit,
      initialValues: {
        ...baseProps.initialValues,
        categoryId: '11111111-2222-3333-4444-555555555555',
        name: 'Valid Name',
        description: 'Valid description',
        basePriceEtb: '100',
        stockQuantity: '5',
        originRegion: 'Addis Ababa',
      },
    };
    await render(<ArtisanProductForm {...props} />);
    await waitFor(() => {
      expect(screen.getByText('Save Product')).toBeTruthy();
    });
    fireEvent.press(screen.getByText('Save Product'));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalled();
    });
  });

  it('allows successful resubmission after correcting fields', async () => {
    const onSubmit = jest.fn().mockResolvedValue(undefined);
    const onResubmit = jest.fn().mockResolvedValue(undefined);
    const props = {
      ...baseProps,
      onSubmit,
      resubmitLabel: 'Resubmit Product',
      onResubmit,
      initialValues: {
        ...baseProps.initialValues,
        categoryId: '11111111-2222-3333-4444-555555555555',
        name: 'Valid Name',
        description: 'Valid description',
        basePriceEtb: '100',
        stockQuantity: '5',
        originRegion: 'Addis Ababa',
      },
    };
    await render(<ArtisanProductForm {...props} />);
    await waitFor(() => {
      expect(screen.getByText('Resubmit Product')).toBeTruthy();
    });
    fireEvent.press(screen.getByText('Resubmit Product'));
    await waitFor(() => {
      expect(onResubmit).toHaveBeenCalled();
    });
  });

  it('applies light theme colors to the main card and category picker', async () => {
    await render(<ArtisanProductForm {...baseProps} />);
    await waitFor(() => expect(screen.getByText('Product Name *')).toBeTruthy());
    expect(StyleSheet.flatten(screen.getByTestId('artisan-product-form-card').props.style)).toMatchObject({
      backgroundColor: lightColors.backgroundElement,
      borderColor: lightColors.border,
    });
    expect(StyleSheet.flatten(screen.getByTestId('category-picker').props.style)).toMatchObject({
      backgroundColor: lightColors.backgroundSelected,
      borderColor: lightColors.border,
    });
    expect(StyleSheet.flatten(screen.getByText('Category *').props.style)).toMatchObject({
      color: lightColors.text,
    });
  });

  it('applies dark theme colors to the main card and category picker', async () => {
    mockedUseThemeColors.mockReturnValue(darkColors as any);
    mockedUseThemeContext.mockReturnValue({ preference: 'dark', setPreference: jest.fn(), resolvedTheme: 'dark', isThemeReady: true } as any);
    await render(<ArtisanProductForm {...baseProps} />);
    await waitFor(() => expect(screen.getByText('Product Name *')).toBeTruthy());
    expect(StyleSheet.flatten(screen.getByTestId('artisan-product-form-card').props.style)).toMatchObject({
      backgroundColor: darkColors.backgroundElement,
      borderColor: darkColors.border,
    });
    expect(StyleSheet.flatten(screen.getByTestId('category-picker').props.style)).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.border,
    });
    expect(StyleSheet.flatten(screen.getByText('Category *').props.style)).toMatchObject({
      color: darkColors.text,
    });
  });

  it('applies light theme colors to multiline input backgrounds and text', async () => {
    await render(<ArtisanProductForm {...baseProps} />);
    await waitFor(() => expect(screen.getByText('Product Name *')).toBeTruthy());
    expect(StyleSheet.flatten(screen.getByTestId('description-input-box').props.style)).toMatchObject({
      backgroundColor: lightColors.backgroundSelected,
      borderColor: lightColors.border,
    });
    expect(StyleSheet.flatten(screen.getByTestId('description-input').props.style)).toMatchObject({
      color: lightColors.text,
    });
    expect(screen.getByTestId('description-input').props.placeholderTextColor).toBe(
      lightColors.textSecondary
    );
    expect(StyleSheet.flatten(screen.getByText('Required. Up to 4,000 characters.').props.style)).toMatchObject({
      color: lightColors.textSecondary,
    });
  });

  it('applies dark theme colors to multiline input backgrounds and text', async () => {
    mockedUseThemeColors.mockReturnValue(darkColors as any);
    mockedUseThemeContext.mockReturnValue({ preference: 'dark', setPreference: jest.fn(), resolvedTheme: 'dark', isThemeReady: true } as any);
    await render(<ArtisanProductForm {...baseProps} />);
    await waitFor(() => expect(screen.getByText('Product Name *')).toBeTruthy());
    expect(StyleSheet.flatten(screen.getByTestId('description-input-box').props.style)).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.border,
    });
    expect(StyleSheet.flatten(screen.getByTestId('description-input').props.style)).toMatchObject({
      color: darkColors.text,
    });
    expect(screen.getByTestId('description-input').props.placeholderTextColor).toBe(
      darkColors.textSecondary
    );
  });

  it('applies light theme colors to the category modal sheet, header, and selected option', async () => {
    const props = { ...baseProps, initialValues: { ...baseProps.initialValues, categoryId: '11111111-2222-3333-4444-555555555555' } };
    await render(<ArtisanProductForm {...props} />);
    await waitFor(() => expect(screen.getByLabelText('Select product category')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Select product category'));
    await waitFor(() => expect(screen.getByText('Select Category')).toBeTruthy());
    expect(StyleSheet.flatten(screen.getByTestId('category-modal-sheet').props.style)).toMatchObject({
      backgroundColor: lightColors.backgroundElement,
    });
    expect(StyleSheet.flatten(screen.getByTestId('category-modal-header').props.style)).toMatchObject({
      borderBottomColor: lightColors.border,
    });
    expect(StyleSheet.flatten(screen.getByText('Select Category').props.style)).toMatchObject({
      color: lightColors.text,
    });
    const selectedOption = screen.getByLabelText('Textiles');
    expect(StyleSheet.flatten(selectedOption.props.style)).toMatchObject({
      backgroundColor: lightColors.backgroundSelected,
      borderColor: lightColors.secondaryAccent,
    });
    const optionTitle = within(selectedOption).getByText('Textiles');
    expect(StyleSheet.flatten(optionTitle.props.style)).toMatchObject({
      color: lightColors.secondaryAccent,
    });
    expect(StyleSheet.flatten(screen.getByText('desc').props.style)).toMatchObject({
      color: lightColors.textSecondary,
    });
  });

  it('applies dark theme colors to the category modal sheet and header', async () => {
    mockedUseThemeColors.mockReturnValue(darkColors as any);
    mockedUseThemeContext.mockReturnValue({ preference: 'dark', setPreference: jest.fn(), resolvedTheme: 'dark', isThemeReady: true } as any);
    const props = { ...baseProps, initialValues: { ...baseProps.initialValues, categoryId: '11111111-2222-3333-4444-555555555555' } };
    await render(<ArtisanProductForm {...props} />);
    await waitFor(() => expect(screen.getByLabelText('Select product category')).toBeTruthy());
    fireEvent.press(screen.getByLabelText('Select product category'));
    await waitFor(() => expect(screen.getByText('Select Category')).toBeTruthy());
    expect(StyleSheet.flatten(screen.getByTestId('category-modal-sheet').props.style)).toMatchObject({
      backgroundColor: darkColors.backgroundElement,
    });
    expect(StyleSheet.flatten(screen.getByTestId('category-modal-header').props.style)).toMatchObject({
      borderBottomColor: darkColors.border,
    });
  });

  it('applies light theme colors to info, error, and warning banners', async () => {
    await render(
      <ArtisanProductForm
        {...baseProps}
        infoNotice="Info notice"
        submitError="Submit error"
        resubmitLabel="Resubmit"
        onResubmit={jest.fn()}
        resubmitDisabledNotice="Warning notice"
      />
    );
    await waitFor(() => expect(screen.getByText('Info notice')).toBeTruthy());
    expect(StyleSheet.flatten(screen.getByTestId('info-banner').props.style)).toMatchObject({
      backgroundColor: lightColors.backgroundSelected,
      borderColor: lightColors.border,
    });
    expect(StyleSheet.flatten(screen.getByText('Info notice').props.style)).toMatchObject({
      color: lightColors.text,
    });
    expect(StyleSheet.flatten(screen.getByTestId('error-banner').props.style)).toMatchObject({
      backgroundColor: lightColors.backgroundSelected,
      borderColor: (lightColors as any).error ?? Palette.error,
    });
    expect(StyleSheet.flatten(screen.getByText('Submit error').props.style)).toMatchObject({
      color: (lightColors as any).error ?? Palette.error,
    });
    expect(StyleSheet.flatten(screen.getByTestId('warning-banner').props.style)).toMatchObject({
      backgroundColor: lightColors.backgroundSelected,
      borderColor: lightColors.accent,
    });
    expect(StyleSheet.flatten(screen.getByText('Warning notice').props.style)).toMatchObject({
      color: lightColors.accent,
    });
  });

  it('applies dark theme colors to banners', async () => {
    mockedUseThemeColors.mockReturnValue(darkColors as any);
    mockedUseThemeContext.mockReturnValue({ preference: 'dark', setPreference: jest.fn(), resolvedTheme: 'dark', isThemeReady: true } as any);
    await render(
      <ArtisanProductForm
        {...baseProps}
        infoNotice="Info notice"
        submitError="Submit error"
        resubmitLabel="Resubmit"
        onResubmit={jest.fn()}
        resubmitDisabledNotice="Warning notice"
      />
    );
    await waitFor(() => expect(screen.getByText('Info notice')).toBeTruthy());
    expect(StyleSheet.flatten(screen.getByTestId('info-banner').props.style)).toMatchObject({
      backgroundColor: darkColors.backgroundSelected,
      borderColor: darkColors.border,
    });
    expect(StyleSheet.flatten(screen.getByTestId('error-banner').props.style)).toMatchObject({
      borderColor: (darkColors as any).error ?? Palette.error,
    });
    expect(StyleSheet.flatten(screen.getByTestId('warning-banner').props.style)).toMatchObject({
      borderColor: darkColors.accent,
    });
  });

  it('applies theme colors to primary and resubmit actions', async () => {
    await render(
      <ArtisanProductForm
        {...baseProps}
        resubmitLabel="Resubmit Product"
        onResubmit={jest.fn()}
        initialValues={validInitialValues}
      />
    );
    await waitFor(() => expect(screen.getByText('Resubmit Product')).toBeTruthy());
    expect(StyleSheet.flatten(screen.getByTestId('primary-submit-button').props.style)).toMatchObject({
      backgroundColor: lightColors.secondaryAccent,
    });
    expect(StyleSheet.flatten(screen.getByTestId('resubmit-button').props.style)).toMatchObject({
      backgroundColor: lightColors.accent,
    });
    expect(StyleSheet.flatten(screen.getByText('Save Product').props.style)).toMatchObject({
      color: Palette.surface,
    });
    expect(StyleSheet.flatten(screen.getByText('Resubmit Product').props.style)).toMatchObject({
      color: Palette.surface,
    });
  });

  it('applies dark theme colors to primary and resubmit actions', async () => {
    mockedUseThemeColors.mockReturnValue(darkColors as any);
    mockedUseThemeContext.mockReturnValue({ preference: 'dark', setPreference: jest.fn(), resolvedTheme: 'dark', isThemeReady: true } as any);
    await render(
      <ArtisanProductForm
        {...baseProps}
        resubmitLabel="Resubmit Product"
        onResubmit={jest.fn()}
        initialValues={validInitialValues}
      />
    );
    await waitFor(() => expect(screen.getByText('Resubmit Product')).toBeTruthy());
    expect(StyleSheet.flatten(screen.getByTestId('primary-submit-button').props.style)).toMatchObject({
      backgroundColor: darkColors.secondaryAccent,
    });
    expect(StyleSheet.flatten(screen.getByTestId('resubmit-button').props.style)).toMatchObject({
      backgroundColor: darkColors.accent,
    });
  });

  it('shows inactive category warning with warning accent color', async () => {
    const inactiveCategory = { id: '22222222-3333-4444-5555-666666666666', name: 'Old Craft' };
    await render(
      <ArtisanProductForm
        {...baseProps}
        inactiveCategory={inactiveCategory}
        initialValues={{ ...baseProps.initialValues, categoryId: inactiveCategory.id }}
      />
    );
    await waitFor(() => expect(screen.getByText(/Current category "Old Craft" is inactive/)).toBeTruthy());
    const warning = screen.getByText(/Current category "Old Craft" is inactive/);
    expect(StyleSheet.flatten(warning.props.style)).toMatchObject({
      color: lightColors.accent,
    });
    expect(StyleSheet.flatten(screen.getByTestId('category-picker').props.style)).toMatchObject({
      backgroundColor: lightColors.backgroundSelected,
    });
  });

  it('prevents resubmit callback when resubmit is disabled', async () => {
    const onResubmit = jest.fn().mockResolvedValue(undefined);
    await render(
      <ArtisanProductForm
        {...baseProps}
        resubmitLabel="Resubmit Product"
        onResubmit={onResubmit}
        resubmitDisabled
        initialValues={validInitialValues}
      />
    );
    await waitFor(() => expect(screen.getByText('Resubmit Product')).toBeTruthy());
    fireEvent.press(screen.getByTestId('resubmit-button'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(onResubmit).not.toHaveBeenCalled();
  });

  it('shows stock validation error when resubmitting with stock less than 1', async () => {
    const onResubmit = jest.fn().mockResolvedValue(undefined);
    await render(
      <ArtisanProductForm
        {...baseProps}
        resubmitLabel="Resubmit Product"
        onResubmit={onResubmit}
        initialValues={{ ...validInitialValues, stockQuantity: '0' }}
      />
    );
    await waitFor(() => expect(screen.getByText('Resubmit Product')).toBeTruthy());
    fireEvent.press(screen.getByTestId('resubmit-button'));
    await waitFor(() =>
      expect(screen.getByText('Add at least 1 unit of stock before submitting this product for review.')).toBeTruthy()
    );
    expect(onResubmit).not.toHaveBeenCalled();
  });
});
