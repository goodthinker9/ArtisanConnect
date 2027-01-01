/// <reference types="jest" />

import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import { APPEARANCE_TAP_COOLDOWN_MS, HomeHeader } from '@/components/home/HomeHeader';
import { Colors } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('@/context/ThemeContext', () => ({
  useThemeColors: jest.fn(() => ({
    background: '#F7F3EA',
    backgroundElement: '#FFFFFF',
    backgroundSelected: '#F3E3DA',
    text: '#292824',
    textSecondary: '#666259',
    accent: '#B85C38',
    secondaryAccent: '#244A3D',
    border: '#E4DDD0',
  })),
  useThemeContext: jest.fn(() => ({
    preference: 'system',
    setPreference: jest.fn(),
    resolvedTheme: 'light',
    isThemeReady: true,
  })),
}));

const mockedUseThemeColors = useThemeColors as jest.MockedFunction<typeof useThemeColors>;

beforeEach(() => {
  mockedUseThemeColors.mockReturnValue(Colors.light as any);
});

describe('HomeHeader notification badge', () => {
  it('hides the badge when unreadCount is 0', async () => {
    await render(
      <HomeHeader
        cartCount={0}
        unreadCount={0}
        onPressCart={jest.fn()}
        onPressNotifications={jest.fn()}
      />
    );

    expect(screen.queryByText('1')).toBeNull();
    expect(screen.getByLabelText('Notifications')).toBeTruthy();
  });

  it('displays 1', async () => {
    await render(
      <HomeHeader
        cartCount={0}
        unreadCount={1}
        onPressCart={jest.fn()}
        onPressNotifications={jest.fn()}
      />
    );

    expect(screen.getByText('1')).toBeTruthy();
  });

  it('displays 12', async () => {
    await render(
      <HomeHeader
        cartCount={0}
        unreadCount={12}
        onPressCart={jest.fn()}
        onPressNotifications={jest.fn()}
      />
    );

    expect(screen.getByText('12')).toBeTruthy();
  });

  it('displays 99', async () => {
    await render(
      <HomeHeader
        cartCount={0}
        unreadCount={99}
        onPressCart={jest.fn()}
        onPressNotifications={jest.fn()}
      />
    );

    expect(screen.getByText('99')).toBeTruthy();
  });

  it('displays 99+ above 99', async () => {
    await render(
      <HomeHeader
        cartCount={0}
        unreadCount={150}
        onPressCart={jest.fn()}
        onPressNotifications={jest.fn()}
      />
    );

    expect(screen.getByText('99+')).toBeTruthy();
  });

  it('updates the badge when unreadCount changes', async () => {
    const { rerender } = await render(
      <HomeHeader
        cartCount={0}
        unreadCount={2}
        onPressCart={jest.fn()}
        onPressNotifications={jest.fn()}
      />
    );

    expect(screen.getByText('2')).toBeTruthy();

    await rerender(
      <HomeHeader
        cartCount={0}
        unreadCount={0}
        onPressCart={jest.fn()}
        onPressNotifications={jest.fn()}
      />
    );

    expect(screen.queryByText('2')).toBeNull();
  });

  it('exposes the notifications accessibility label', async () => {
    await render(
      <HomeHeader
        cartCount={0}
        unreadCount={3}
        onPressCart={jest.fn()}
        onPressNotifications={jest.fn()}
      />
    );

    expect(screen.getByLabelText('Notifications')).toBeTruthy();
  });
});

describe('HomeHeader single-tap appearance toggle', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('cycles immediately on a single tap and guards against rapid repeat taps', async () => {
    let now = 1000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    const onCycleAppearance = jest.fn();

    await render(
      <HomeHeader
        cartCount={0}
        unreadCount={0}
        appearancePreference="light"
        onCycleAppearance={onCycleAppearance}
        onPressCart={jest.fn()}
        onPressNotifications={jest.fn()}
      />
    );

    const toggle = screen.getByTestId('home-appearance-control');
    expect(toggle.props.accessibilityLabel).toBe(
      'Appearance, current mode light. Tap to switch to dark.'
    );

    await fireEvent.press(toggle);
    expect(onCycleAppearance).toHaveBeenCalledTimes(1);

    // Rapid second tap within cooldown is ignored.
    now += APPEARANCE_TAP_COOLDOWN_MS - 50;
    await fireEvent.press(toggle);
    expect(onCycleAppearance).toHaveBeenCalledTimes(1);

    // Tap after cooldown fires again.
    now += 100;
    await fireEvent.press(toggle);
    expect(onCycleAppearance).toHaveBeenCalledTimes(2);
  });

  it('exposes accurate accessibility labels for dark and system modes', async () => {
    const { rerender } = await render(
      <HomeHeader
        cartCount={0}
        unreadCount={0}
        appearancePreference="dark"
        onCycleAppearance={jest.fn()}
        onPressCart={jest.fn()}
        onPressNotifications={jest.fn()}
      />
    );

    expect(screen.getByTestId('home-appearance-control').props.accessibilityLabel).toBe(
      'Appearance, current mode dark. Tap to switch to system.'
    );

    await rerender(
      <HomeHeader
        cartCount={0}
        unreadCount={0}
        appearancePreference="system"
        onCycleAppearance={jest.fn()}
        onPressCart={jest.fn()}
        onPressNotifications={jest.fn()}
      />
    );

    expect(screen.getByTestId('home-appearance-control').props.accessibilityLabel).toBe(
      'Appearance, current mode system. Tap to switch to light.'
    );
  });
});

describe('HomeHeader badge theme colors', () => {
  it('uses light semantic theme colors for cart and notification badges', async () => {
    mockedUseThemeColors.mockReturnValue(Colors.light as any);

    await render(
      <HomeHeader
        cartCount={2}
        unreadCount={4}
        onPressCart={jest.fn()}
        onPressNotifications={jest.fn()}
      />
    );

    expect(StyleSheet.flatten(screen.getByTestId('home-cart-badge').props.style)).toMatchObject({
      backgroundColor: Colors.light.accent,
      borderColor: Colors.light.background,
    });
    expect(
      StyleSheet.flatten(screen.getByTestId('home-cart-badge-text').props.style)
    ).toMatchObject({
      color: Colors.light.background,
    });
    expect(
      StyleSheet.flatten(screen.getByTestId('home-notifications-badge').props.style)
    ).toMatchObject({
      backgroundColor: Colors.light.accent,
      borderColor: Colors.light.background,
    });
    expect(
      StyleSheet.flatten(screen.getByTestId('home-notifications-badge-text').props.style)
    ).toMatchObject({
      color: Colors.light.background,
    });
  });

  it('uses dark semantic theme colors for cart and notification badges', async () => {
    mockedUseThemeColors.mockReturnValue(Colors.dark as any);

    await render(
      <HomeHeader
        cartCount={3}
        unreadCount={7}
        onPressCart={jest.fn()}
        onPressNotifications={jest.fn()}
      />
    );

    expect(StyleSheet.flatten(screen.getByTestId('home-cart-badge').props.style)).toMatchObject({
      backgroundColor: Colors.dark.accent,
      borderColor: Colors.dark.background,
    });
    expect(
      StyleSheet.flatten(screen.getByTestId('home-cart-badge-text').props.style)
    ).toMatchObject({
      color: Colors.dark.background,
    });
    expect(
      StyleSheet.flatten(screen.getByTestId('home-notifications-badge').props.style)
    ).toMatchObject({
      backgroundColor: Colors.dark.accent,
      borderColor: Colors.dark.background,
    });
    expect(
      StyleSheet.flatten(screen.getByTestId('home-notifications-badge-text').props.style)
    ).toMatchObject({
      color: Colors.dark.background,
    });
  });
});