/// <reference types="jest" />

import { render, screen } from '@testing-library/react-native';
import React from 'react';

import { HomeHeader } from '@/components/home/HomeHeader';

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