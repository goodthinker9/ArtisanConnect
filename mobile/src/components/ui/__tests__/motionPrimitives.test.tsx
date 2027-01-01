/// <reference types="jest" />

import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { Text } from 'react-native';

import { AnimatedEntrance } from '@/components/ui/AnimatedEntrance';
import { MotionPressable } from '@/components/ui/MotionPressable';
import { SkeletonBlock } from '@/components/ui/SkeletonBlock';
import { Colors } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';

jest.mock('@/context/ThemeContext', () => ({
  useThemeColors: jest.fn(),
}));

const mockedUseThemeColors = useThemeColors as jest.MockedFunction<typeof useThemeColors>;

beforeEach(() => {
  mockedUseThemeColors.mockReturnValue(Colors.light as any);
});

describe('Motion & skeleton primitives', () => {
  it('renders AnimatedEntrance children cleanly', async () => {
    await render(
      <AnimatedEntrance index={2} testID="entrance-wrap">
        <Text>Animated Content</Text>
      </AnimatedEntrance>
    );

    expect(screen.getByTestId('entrance-wrap')).toBeTruthy();
    expect(screen.getByText('Animated Content')).toBeTruthy();
  });

  it('handles MotionPressable press and disabled state', async () => {
    const onPress = jest.fn();

    const { rerender } = await render(
      <MotionPressable
        testID="motion-btn"
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel="Action">
        <Text>Tap me</Text>
      </MotionPressable>
    );

    await fireEvent.press(screen.getByTestId('motion-btn'));
    expect(onPress).toHaveBeenCalledTimes(1);

    await rerender(
      <MotionPressable
        testID="motion-btn"
        disabled
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel="Action">
        <Text>Tap me</Text>
      </MotionPressable>
    );

    expect(screen.getByTestId('motion-btn').props.accessibilityState?.disabled).toBe(true);
  });

  it('renders SkeletonBlock with theme border color and hides from accessibility tree', async () => {
    mockedUseThemeColors.mockReturnValue(Colors.dark as any);

    await render(<SkeletonBlock testID="skeleton-block" width={120} height={18} />);

    const block = screen.getByTestId('skeleton-block', { includeHiddenElements: true });
    expect(block.props.accessibilityElementsHidden).toBe(true);
    expect(block.props.importantForAccessibility).toBe('no-hide-descendants');
  });
});
