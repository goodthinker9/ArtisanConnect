/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import { ProductStatusBadge } from '@/components/artisan/ProductStatusBadge';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: ({ name }: any) => {
    const React = require('react');
    return React.createElement('Text', { testID: `icon-${name}` }, name);
  },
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
  error: '#B33A3A',
};
const darkColors = {
  ...lightColors,
  background: '#171512',
  backgroundElement: '#24201A',
  backgroundSelected: '#2F2A23',
  text: '#F4EFE4',
  textSecondary: '#C8C0B2',
  accent: '#D47A56',
  secondaryAccent: '#6FA08F',
  border: '#3A342C',
  error: '#E07A7A',
};

const statuses = [
  { status: 'draft' as const, label: 'Draft', icon: 'document-text-outline', lightText: lightColors.textSecondary, darkText: darkColors.textSecondary },
  { status: 'pending' as const, label: 'Pending Review', icon: 'time-outline', lightText: lightColors.accent, darkText: darkColors.accent },
  { status: 'published' as const, label: 'Published', icon: 'checkmark-circle-outline', lightText: lightColors.secondaryAccent, darkText: darkColors.secondaryAccent },
  { status: 'rejected' as const, label: 'Rejected', icon: 'close-circle-outline', lightText: lightColors.error, darkText: darkColors.error },
  { status: 'archived' as const, label: 'Archived', icon: 'archive-outline', lightText: lightColors.textSecondary, darkText: darkColors.textSecondary },
];

function setTheme(colors: any, resolvedTheme: 'light' | 'dark') {
  mockedUseThemeColors.mockReturnValue(colors);
  mockedUseThemeContext.mockReturnValue({ preference: resolvedTheme, setPreference: jest.fn(), resolvedTheme, isThemeReady: true } as any);
}

beforeEach(() => {
  jest.resetAllMocks();
  setTheme(lightColors, 'light');
});

afterEach(() => {
  cleanup();
});

describe('ProductStatusBadge', () => {
  statuses.forEach(({ status, label, icon, lightText }) => {
    it(`renders ${status} in light theme`, async () => {
      setTheme(lightColors, 'light');
      const { toJSON } = await render(<ProductStatusBadge status={status} />);
      await waitFor(() => {
        expect(screen.getByText(label)).toBeTruthy();
        expect(screen.getByTestId(`icon-${icon}`)).toBeTruthy();
        const json = JSON.stringify(toJSON());
        expect(json).toContain(lightColors.backgroundSelected);
        expect(json).toContain(lightText);
      });
    });
  });

  statuses.forEach(({ status, label, icon, darkText }) => {
    it(`renders ${status} in dark theme`, async () => {
      setTheme(darkColors, 'dark');
      const { toJSON } = await render(<ProductStatusBadge status={status} />);
      await waitFor(() => {
        expect(screen.getByText(label)).toBeTruthy();
        expect(screen.getByTestId(`icon-${icon}`)).toBeTruthy();
        const json = JSON.stringify(toJSON());
        expect(json).toContain(darkColors.backgroundSelected);
        expect(json).toContain(darkText);
      });
    });
  });

  it('renders unknown status fallback in light theme', async () => {
    setTheme(lightColors, 'light');
    const { toJSON } = await render(<ProductStatusBadge status={'unknown' as any} />);
    await waitFor(() => {
      expect(screen.getByText('unknown')).toBeTruthy();
      const json = JSON.stringify(toJSON());
      expect(json).toContain(lightColors.backgroundSelected);
      expect(json).toContain(lightColors.textSecondary);
    });
  });

  it('renders unknown status fallback in dark theme', async () => {
    setTheme(darkColors, 'dark');
    const { toJSON } = await render(<ProductStatusBadge status={'unknown' as any} />);
    await waitFor(() => {
      expect(screen.getByText('unknown')).toBeTruthy();
      const json = JSON.stringify(toJSON());
      expect(json).toContain(darkColors.backgroundSelected);
      expect(json).toContain(darkColors.textSecondary);
    });
  });
});