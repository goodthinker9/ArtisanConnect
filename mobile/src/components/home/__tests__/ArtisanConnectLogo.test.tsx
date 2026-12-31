/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import { ArtisanConnectLogo } from '@/components/home/ArtisanConnectLogo';

jest.mock('react-native-svg', () => {
  const React = require('react');
  return {
    __esModule: true,
    default: (props: any) => React.createElement('View', props),
    Svg: (props: any) => React.createElement('View', props),
    Circle: (props: any) => React.createElement('View', props),
    Path: (props: any) => React.createElement('View', props),
    Polygon: (props: any) => React.createElement('View', props),
  };
});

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

describe('ArtisanConnectLogo', () => {
  it('renders wordmark in light mode', async () => {
    await render(<ArtisanConnectLogo />);
    await waitFor(() => {
      expect(screen.getByText('ETHIOPIA')).toBeTruthy();
      expect(screen.getByText(/Connect/)).toBeTruthy();
    });
  });

  it('renders wordmark in dark mode', async () => {
    mockedUseThemeColors.mockReturnValue(darkColors as any);
    mockedUseThemeContext.mockReturnValue({ preference: 'dark', setPreference: jest.fn(), resolvedTheme: 'dark', isThemeReady: true } as any);
    await render(<ArtisanConnectLogo />);
    await waitFor(() => {
      expect(screen.getByText('ETHIOPIA')).toBeTruthy();
      expect(screen.getByText(/Connect/)).toBeTruthy();
    });
  });

  it('hides wordmark in compact mode', async () => {
    await render(<ArtisanConnectLogo compact />);
    await waitFor(() => {
      expect(screen.queryByText('ETHIOPIA')).toBeNull();
    });
  });

  it('supports mark-only and compact variants with preserved accessibility label', async () => {
    const view = await render(<ArtisanConnectLogo variant="mark-only" size={88} />);
    await waitFor(() => {
      expect(screen.getByLabelText('ArtisanConnect Ethiopia logo')).toBeTruthy();
      expect(screen.queryByText('ETHIOPIA')).toBeNull();
    });

    await view.rerender(<ArtisanConnectLogo variant="compact" size={48} />);
    await waitFor(() => {
      expect(screen.queryByText('ETHIOPIA')).toBeNull();
    });
  });

  it('supports full variant with scalable size, on-brand tone, and optional tagline', async () => {
    await render(
      <ArtisanConnectLogo
        testID="brand-logo"
        variant="full"
        size={96}
        tone="on-brand"
        showTagline
        stacked
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('brand-logo')).toBeTruthy();
      expect(screen.getByText('ETHIOPIA')).toBeTruthy();
      expect(screen.getByText('ArtisanConnect')).toBeTruthy();
      expect(screen.getByText('Connecting People, Supporting Artisans.')).toBeTruthy();
    });
  });
});
