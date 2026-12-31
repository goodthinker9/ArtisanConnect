/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import { AuthTextField } from '@/components/auth/AuthTextField';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('@/context/ThemeContext', () => ({
  useThemeContext: jest.fn(),
  useThemeColors: jest.fn(),
}));

import { useThemeColors, useThemeContext } from '@/context/ThemeContext';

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
const darkColors = { ...lightColors, background: '#171512', text: '#F4EFE4' };

beforeEach(() => {
  jest.resetAllMocks();
  mockedUseThemeContext.mockReturnValue({ preference: 'system', setPreference: jest.fn(), resolvedTheme: 'light', isThemeReady: true } as any);
  mockedUseThemeColors.mockReturnValue(lightColors as any);
});

afterEach(() => {
  cleanup();
});

describe('AuthTextField', () => {
  it('renders label and placeholder in light mode', async () => {
    await render(<AuthTextField label="Email" placeholder="Enter email" />);
    await waitFor(() => {
      expect(screen.getByText('Email')).toBeTruthy();
      expect(screen.getByPlaceholderText('Enter email')).toBeTruthy();
    });
  });

  it('renders in dark mode', async () => {
    mockedUseThemeColors.mockReturnValue(darkColors as any);
    mockedUseThemeContext.mockReturnValue({ preference: 'dark', setPreference: jest.fn(), resolvedTheme: 'dark', isThemeReady: true } as any);
    await render(<AuthTextField label="Email" placeholder="Enter email" />);
    await waitFor(() => {
      expect(screen.getByText('Email')).toBeTruthy();
    });
  });

  it('shows error text when error provided', async () => {
    await render(<AuthTextField label="Email" error="Invalid email" />);
    await waitFor(() => {
      expect(screen.getByText('Invalid email')).toBeTruthy();
    });
  });

  it('toggles password visibility', async () => {
    await render(<AuthTextField label="Password" secure value="secret" onChangeText={() => {}} />);
    await waitFor(() => {
      expect(screen.getByLabelText('Show password')).toBeTruthy();
    });
    fireEvent.press(screen.getByLabelText('Show password'));
    await waitFor(() => {
      expect(screen.getByLabelText('Hide password')).toBeTruthy();
    });
  });

  it('renders helper text when no error exists', async () => {
    await render(<AuthTextField label="Email" helperText="We will never share your email." />);
    await waitFor(() => {
      expect(screen.getByText('We will never share your email.')).toBeTruthy();
    });
  });

  it('hides helper text when an error is present', async () => {
    await render(
      <AuthTextField label="Email" helperText="We will never share your email." error="Invalid email" />
    );
    await waitFor(() => {
      expect(screen.getByText('Invalid email')).toBeTruthy();
      expect(screen.queryByText('We will never share your email.')).toBeNull();
    });
  });

  it('renders error text in dark theme', async () => {
    mockedUseThemeColors.mockReturnValue(darkColors as any);
    mockedUseThemeContext.mockReturnValue({ preference: 'dark', setPreference: jest.fn(), resolvedTheme: 'dark', isThemeReady: true } as any);
    await render(<AuthTextField label="Email" error="Invalid email" />);
    await waitFor(() => {
      expect(screen.getByText('Invalid email')).toBeTruthy();
    });
  });

  it('passes editable={false} to TextInput', async () => {
    await render(<AuthTextField label="Email" placeholder="Enter email" editable={false} />);
    await waitFor(() => {
      const input = screen.getByPlaceholderText('Enter email');
      expect(input.props.editable).toBe(false);
    });
  });

  it('toggles password visibility in dark theme', async () => {
    mockedUseThemeColors.mockReturnValue(darkColors as any);
    mockedUseThemeContext.mockReturnValue({ preference: 'dark', setPreference: jest.fn(), resolvedTheme: 'dark', isThemeReady: true } as any);
    await render(<AuthTextField label="Password" secure value="secret" onChangeText={() => {}} />);
    await waitFor(() => {
      expect(screen.getByLabelText('Show password')).toBeTruthy();
    });
    fireEvent.press(screen.getByLabelText('Show password'));
    await waitFor(() => {
      expect(screen.getByLabelText('Hide password')).toBeTruthy();
    });
  });
});
