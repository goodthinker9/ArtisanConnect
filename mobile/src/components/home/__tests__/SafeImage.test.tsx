/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { act, cleanup, render, screen } from '@testing-library/react-native';
import React from 'react';

import { SafeImage } from '@/components/home/SafeImage';

jest.mock('@expo/vector-icons', () => ({
  Ionicons: () => null,
}));

jest.mock('@/context/ThemeContext', () => ({
  useThemeContext: () => {
    const { Colors: ThemeColors } = require('@/constants/theme');
    return {
      preference: 'light',
      setPreference: jest.fn(),
      resolvedTheme: 'light',
      isThemeReady: true,
      colors: ThemeColors.light,
    };
  },
  useThemeColors: () => {
    const { Colors: ThemeColors } = require('@/constants/theme');
    return ThemeColors.light;
  },
}));

jest.mock('expo-image', () => {
  const React = require('react');
  const { View } = require('react-native');

  const Image = (props: any) =>
    React.createElement(View, { testID: 'expo-image', ...props });

  return {
    Image,
    ImageContentFit: {},
    ImageSource: {},
  };
});

describe('SafeImage', () => {
  afterEach(() => {
    cleanup();
    jest.clearAllMocks();
  });

  it('renders the image for a valid source', async () => {
    await render(
      <SafeImage
        source="https://example.com/valid.jpg"
        alt="Valid image"
        fallbackLabel="Fallback"
      />
    );

    expect(screen.getByTestId('expo-image')).toBeTruthy();
    expect(screen.queryByTestId('safe-image-fallback')).toBeNull();
    expect(screen.queryByText('Fallback')).toBeNull();
  });

  it('displays the fallback after an image load failure', async () => {
    await render(
      <SafeImage
        source="https://example.com/broken.jpg"
        alt="Broken image"
        fallbackLabel="Fallback"
      />
    );

    const image = screen.getByTestId('expo-image');

    await act(async () => {
      image.props.onError?.();
    });

    expect(screen.getByTestId('safe-image-fallback')).toBeTruthy();
    expect(screen.getByText('Fallback')).toBeTruthy();
    expect(screen.queryByTestId('expo-image')).toBeNull();
  });

  it('resets the error state and loads a new source after failure', async () => {
    const { rerender } = await render(
      <SafeImage
        source="https://example.com/broken.jpg"
        alt="Broken image"
        fallbackLabel="Fallback"
      />
    );

    const firstImage = screen.getByTestId('expo-image');

    await act(async () => {
      firstImage.props.onError?.();
    });

    expect(screen.getByTestId('safe-image-fallback')).toBeTruthy();

    await rerender(
      <SafeImage
        source="https://example.com/recovered.jpg"
        alt="Recovered image"
        fallbackLabel="Fallback"
      />
    );

    const secondImage = screen.getByTestId('expo-image');

    expect(screen.queryByTestId('safe-image-fallback')).toBeNull();
    expect(screen.queryByText('Fallback')).toBeNull();
    expect(secondImage.props.source).toBe('https://example.com/recovered.jpg');
  });

  it('loads a new source when changing from one valid source to another', async () => {
    const { rerender } = await render(
      <SafeImage
        source="https://example.com/first.jpg"
        alt="First image"
        fallbackLabel="Fallback"
      />
    );

    expect(screen.getByTestId('expo-image').props.source).toBe(
      'https://example.com/first.jpg'
    );

    await rerender(
      <SafeImage
        source="https://example.com/second.jpg"
        alt="Second image"
        fallbackLabel="Fallback"
      />
    );

    expect(screen.getByTestId('expo-image').props.source).toBe(
      'https://example.com/second.jpg'
    );
  });

  it('displays the fallback for a null source', async () => {
    await render(
      <SafeImage source={null} alt="Missing image" fallbackLabel="Fallback" />
    );

    expect(screen.getByTestId('safe-image-fallback')).toBeTruthy();
    expect(screen.getByText('Fallback')).toBeTruthy();
    expect(screen.queryByTestId('expo-image')).toBeNull();
  });

  it('resets loading state when the source changes', async () => {
    const { rerender } = await render(
      <SafeImage
        source="https://example.com/first.jpg"
        alt="First image"
        fallbackLabel="Fallback"
        showLoadingIndicator
      />
    );

    const firstImage = screen.getByTestId('expo-image');

    await act(async () => {
      firstImage.props.onLoadEnd?.();
    });

    expect(screen.queryByTestId('safe-image-loading')).toBeNull();

    await rerender(
      <SafeImage
        source="https://example.com/second.jpg"
        alt="Second image"
        fallbackLabel="Fallback"
        showLoadingIndicator
      />
    );

    expect(screen.getByTestId('safe-image-loading')).toBeTruthy();
  });

  it('passes memory-disk cachePolicy and recyclingKey by default', async () => {
    await render(
      <SafeImage
        source="https://example.com/cached.jpg"
        alt="Cached image"
        recyclingKey="prod-123"
      />
    );

    const image = screen.getByTestId('expo-image');
    expect(image.props.cachePolicy).toBe('memory-disk');
    expect(image.props.recyclingKey).toBe('prod-123');
  });

  it('shows fallback for blank or malformed image URLs without mounting expo-image', async () => {
    const { rerender } = await render(
      <SafeImage source="   " alt="Blank image" fallbackLabel="No photo" />
    );

    expect(screen.getByTestId('safe-image-fallback')).toBeTruthy();
    expect(screen.queryByTestId('expo-image')).toBeNull();

    await rerender(
      <SafeImage source="not-a-valid-url" alt="Malformed image" fallbackLabel="No photo" />
    );

    expect(screen.getByTestId('safe-image-fallback')).toBeTruthy();
    expect(screen.queryByTestId('expo-image')).toBeNull();
  });

  it('retries a transient remote failure once when maxRetries is enabled', async () => {
    jest.useFakeTimers();
    try {
      await render(
        <SafeImage
          source="https://example.com/flaky.jpg"
          alt="Flaky image"
          fallbackLabel="Retry fallback"
          maxRetries={1}
        />
      );

      // First failure triggers retry timer instead of immediately showing fallback.
      await act(async () => {
        screen.getByTestId('expo-image').props.onError?.();
      });
      expect(screen.queryByTestId('safe-image-fallback')).toBeNull();

      await act(async () => {
        jest.advanceTimersByTime(650);
      });
      expect(screen.getByTestId('expo-image')).toBeTruthy();

      // Second failure exceeds maxRetries and renders fallback.
      await act(async () => {
        screen.getByTestId('expo-image').props.onError?.();
      });
      expect(screen.getByTestId('safe-image-fallback')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });
});
