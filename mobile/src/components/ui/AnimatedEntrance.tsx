import React, { useEffect } from 'react';
import { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

import { Motion } from '@/constants/theme';

interface AnimatedEntranceProps {
  children: React.ReactNode;
  index?: number;
  distance?: number;
  duration?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function AnimatedEntrance({
  children,
  index = 0,
  distance = 10,
  duration = Motion.base,
  style,
  testID,
}: AnimatedEntranceProps) {
  const reducedMotion = useReducedMotion();
  const opacity = useSharedValue(reducedMotion ? 1 : 0);
  const translateY = useSharedValue(reducedMotion ? 0 : distance);

  useEffect(() => {
    if (reducedMotion) {
      opacity.value = 1;
      translateY.value = 0;
      return;
    }
    const clampedIndex = Math.min(Math.max(index, 0), Motion.maxStaggerIndex);
    const delayMs = clampedIndex * Motion.staggerStep;
    const timingConfig = {
      duration,
      easing: Easing.out(Easing.cubic),
    };

    opacity.value = withDelay(delayMs, withTiming(1, timingConfig));
    translateY.value = withDelay(delayMs, withTiming(0, timingConfig));

    return () => {
      cancelAnimation(opacity);
      cancelAnimation(translateY);
    };
  }, [duration, index, opacity, reducedMotion, translateY]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }],
  }));

  return (
    <Animated.View testID={testID} style={[style, animatedStyle]}>
      {children}
    </Animated.View>
  );
}
