/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import { BottomNavButton, BottomNavigation } from '@/components/home/BottomNavigation';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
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

describe('BottomNavigation', () => {
  it('renders a tab button in light mode', async () => {
    await render(<BottomNavButton tabKey="home" label="Home" isFocused={true} onPress={() => {}} />);
    await waitFor(() => {
      expect(screen.getByText('Home')).toBeTruthy();
    });
  });

  it('renders a tab button in dark mode', async () => {
    mockedUseThemeColors.mockReturnValue(darkColors as any);
    mockedUseThemeContext.mockReturnValue({ preference: 'dark', setPreference: jest.fn(), resolvedTheme: 'dark', isThemeReady: true } as any);
    await render(<BottomNavButton tabKey="home" label="Home" isFocused={false} onPress={() => {}} />);
    await waitFor(() => {
      expect(screen.getByText('Home')).toBeTruthy();
    });
  });

  it('renders the bar container', async () => {
    await render(<BottomNavigation><></></BottomNavigation>);
    await waitFor(() => {
      expect(true).toBeTruthy();
    });
  });

  it('marks an active tab as selected', async () => {
    await render(<BottomNavButton tabKey="home" label="Home" isFocused={true} onPress={() => {}} />);
    await waitFor(() => {
      expect(screen.getByRole('tab').props.accessibilityState.selected).toBe(true);
    });
  });

  it('marks an inactive tab as not selected', async () => {
    await render(<BottomNavButton tabKey="home" label="Home" isFocused={false} onPress={() => {}} />);
    await waitFor(() => {
      expect(screen.getByRole('tab').props.accessibilityState.selected).toBe(false);
    });
  });

  it('displays badge count 1', async () => {
    await render(<BottomNavButton tabKey="wishlist" label="Wishlist" badgeCount={1} onPress={() => {}} />);
    await waitFor(() => {
      expect(screen.getByText('1')).toBeTruthy();
    });
  });

  it('displays 9+ for badge count 12', async () => {
    await render(<BottomNavButton tabKey="wishlist" label="Wishlist" badgeCount={12} onPress={() => {}} />);
    await waitFor(() => {
      expect(screen.getByText('9+')).toBeTruthy();
    });
  });

  it('hides badge for badge count 0', async () => {
    await render(<BottomNavButton tabKey="wishlist" label="Wishlist" badgeCount={0} onPress={() => {}} />);
    await waitFor(() => {
      expect(screen.queryByText('0')).toBeNull();
    });
  });

  it('hides badge for undefined badge count', async () => {
    await render(<BottomNavButton tabKey="wishlist" label="Wishlist" onPress={() => {}} />);
    await waitFor(() => {
      expect(screen.queryByText('1')).toBeNull();
    });
  });

  it('includes badge count in accessibility label', async () => {
    await render(<BottomNavButton tabKey="wishlist" label="Wishlist" badgeCount={3} onPress={() => {}} />);
    await waitFor(() => {
      expect(screen.getByLabelText('Wishlist, 3 saved')).toBeTruthy();
    });
  });

  it('calls onPress when pressed', async () => {
    const onPress = jest.fn();
    await render(<BottomNavButton tabKey="home" label="Home" onPress={onPress} />);
    await waitFor(() => {
      expect(screen.getByRole('tab')).toBeTruthy();
    });
    fireEvent.press(screen.getByRole('tab'));
    await waitFor(() => {
      expect(onPress).toHaveBeenCalled();
    });
  });
});
