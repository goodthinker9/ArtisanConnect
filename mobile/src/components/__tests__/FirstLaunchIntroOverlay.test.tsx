/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { act, cleanup, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';

import { FirstLaunchIntroOverlay } from '@/components/FirstLaunchIntroOverlay';

jest.mock('react-native-svg', () => {
  const React = require('react');
  return {
    __esModule: true,
    default: (props: any) => React.createElement('View', props),
    Svg: (props: any) => React.createElement('View', props),
    Circle: (props: any) => React.createElement('View', props),
    Path: (props: any) => React.createElement('View', props),
    Polygon: (props: any) => React.createElement('View', props),
    Rect: (props: any) => React.createElement('View', props),
  };
});

jest.mock('@/context/ThemeContext', () => ({
  useThemeContext: () => ({
    preference: 'light',
    setPreference: jest.fn(),
    resolvedTheme: 'light',
    isThemeReady: true,
  }),
  useThemeColors: () => ({
    background: '#F7F3EA',
    backgroundElement: '#FFFFFF',
    backgroundSelected: '#F3E3DA',
    text: '#292824',
    textSecondary: '#666259',
    accent: '#B85C38',
    secondaryAccent: '#244A3D',
    border: '#E4DDD0',
  }),
}));

const mockReadIntroSeen = jest.fn<Promise<boolean>, []>();
const mockWriteIntroSeen = jest.fn<Promise<void>, []>();

jest.mock('@/lib/authStorage', () => ({
  readIntroSeen: () => mockReadIntroSeen(),
  writeIntroSeen: () => mockWriteIntroSeen(),
}));

describe('FirstLaunchIntroOverlay', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockReadIntroSeen.mockReset();
    mockWriteIntroSeen.mockReset();
    mockWriteIntroSeen.mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
    jest.useRealTimers();
  });

  it('shows intro on first launch, persists intro-seen flag, and dismisses after completion', async () => {
    mockReadIntroSeen.mockResolvedValue(false);
    const onFinish = jest.fn();

    await render(<FirstLaunchIntroOverlay ready onFinish={onFinish} />);

    await waitFor(() => {
      expect(screen.getByTestId('first-launch-intro-overlay')).toBeTruthy();
    });

    expect(mockWriteIntroSeen).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('first-launch-intro-mark')).toBeTruthy();
    expect(screen.getByTestId('first-launch-intro-ring')).toBeTruthy();
    expect(screen.getByText('ETHIOPIA')).toBeTruthy();
    expect(screen.getByText('Connecting People, Supporting Artisans.')).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(1500);
    });

    await waitFor(() => {
      expect(screen.queryByTestId('first-launch-intro-overlay')).toBeNull();
    });
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it('does not replay on returning launches', async () => {
    mockReadIntroSeen.mockResolvedValue(true);
    const onFinish = jest.fn();

    await render(<FirstLaunchIntroOverlay ready onFinish={onFinish} />);

    await act(async () => {
      jest.advanceTimersByTime(500);
    });

    expect(screen.queryByTestId('first-launch-intro-overlay')).toBeNull();
    expect(mockWriteIntroSeen).not.toHaveBeenCalled();
    expect(onFinish).not.toHaveBeenCalled();
  });

  it('handles storage read failures gracefully without blocking app startup', async () => {
    mockReadIntroSeen.mockRejectedValue(new Error('SecureStore unavailable'));
    const onFinish = jest.fn();

    await render(<FirstLaunchIntroOverlay ready onFinish={onFinish} />);

    await act(async () => {
      jest.advanceTimersByTime(500);
    });

    expect(screen.queryByTestId('first-launch-intro-overlay')).toBeNull();
    expect(mockWriteIntroSeen).not.toHaveBeenCalled();
  });

  it('handles storage write failures gracefully and still dismisses', async () => {
    mockReadIntroSeen.mockResolvedValue(false);
    mockWriteIntroSeen.mockRejectedValue(new Error('Write blocked'));
    const onFinish = jest.fn();

    await render(<FirstLaunchIntroOverlay ready onFinish={onFinish} />);

    await waitFor(() => {
      expect(screen.getByTestId('first-launch-intro-overlay')).toBeTruthy();
    });

    await act(async () => {
      jest.advanceTimersByTime(1500);
    });

    await waitFor(() => {
      expect(screen.queryByTestId('first-launch-intro-overlay')).toBeNull();
    });
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it('dismisses promptly under reduced motion (default Jest Reanimated mock)', async () => {
    mockReadIntroSeen.mockResolvedValue(false);
    const onFinish = jest.fn();

    await render(<FirstLaunchIntroOverlay ready onFinish={onFinish} />);

    await waitFor(() => {
      expect(screen.getByTestId('first-launch-intro-overlay')).toBeTruthy();
    });

    await act(async () => {
      jest.advanceTimersByTime(250);
    });

    await waitFor(() => {
      expect(screen.queryByTestId('first-launch-intro-overlay')).toBeNull();
    });
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it('waits until ready before dismissing the overlay', async () => {
    mockReadIntroSeen.mockResolvedValue(false);
    const onFinish = jest.fn();

    const view = await render(<FirstLaunchIntroOverlay ready={false} onFinish={onFinish} />);

    await waitFor(() => {
      expect(screen.getByTestId('first-launch-intro-overlay')).toBeTruthy();
    });

    await act(async () => {
      jest.advanceTimersByTime(500);
    });
    expect(screen.getByTestId('first-launch-intro-overlay')).toBeTruthy();
    expect(onFinish).not.toHaveBeenCalled();

    await view.rerender(<FirstLaunchIntroOverlay ready onFinish={onFinish} />);
    await act(async () => {
      jest.advanceTimersByTime(300);
    });

    await waitFor(() => {
      expect(screen.queryByTestId('first-launch-intro-overlay')).toBeNull();
    });
    expect(onFinish).toHaveBeenCalledTimes(1);
  });
});
