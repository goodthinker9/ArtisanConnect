/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';

jest.mock('react-native-svg', () => {
  const React = require('react');
  return {
    __esModule: true,
    default: (props: any) => React.createElement('View', props),
    Svg: (props: any) => React.createElement('View', props),
    Rect: (props: any) => React.createElement('View', props),
    Polygon: (props: any) => React.createElement('View', props),
    Path: (props: any) => React.createElement('View', props),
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
const darkColors = { ...lightColors, background: '#171512', text: '#F4EFE4', secondaryAccent: '#6FA08F' };

beforeEach(() => {
  jest.resetAllMocks();
  mockedUseThemeContext.mockReturnValue({ preference: 'system', setPreference: jest.fn(), resolvedTheme: 'light', isThemeReady: true } as any);
  mockedUseThemeColors.mockReturnValue(lightColors as any);
});

afterEach(() => {
  cleanup();
});

describe('TibebAccentStrip', () => {
  it('renders in light mode', async () => {
    const { toJSON } = await render(<TibebAccentStrip />);
    await waitFor(() => {
      expect(toJSON()).toBeTruthy();
    });
  });

  it('renders in dark mode', async () => {
    mockedUseThemeColors.mockReturnValue(darkColors as any);
    mockedUseThemeContext.mockReturnValue({ preference: 'dark', setPreference: jest.fn(), resolvedTheme: 'dark', isThemeReady: true } as any);
    const { toJSON } = await render(<TibebAccentStrip />);
    await waitFor(() => {
      expect(toJSON()).toBeTruthy();
    });
  });

  it('uses forest green for green motifs in light mode', async () => {
    const { toJSON } = await render(<TibebAccentStrip />);
    await waitFor(() => {
      expect(JSON.stringify(toJSON())).toContain(lightColors.secondaryAccent);
    });
  });

  it('uses lighter green for green motifs in dark mode', async () => {
    mockedUseThemeColors.mockReturnValue(darkColors as any);
    mockedUseThemeContext.mockReturnValue({ preference: 'dark', setPreference: jest.fn(), resolvedTheme: 'dark', isThemeReady: true } as any);
    const { toJSON } = await render(<TibebAccentStrip />);
    await waitFor(() => {
      expect(JSON.stringify(toJSON())).toContain(darkColors.secondaryAccent);
    });
  });
});
