import React, { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

import { ArtisanConnectLogo } from '@/components/home/ArtisanConnectLogo';
import { TibebAccentStrip } from '@/components/home/TibebAccentStrip';
import { FontFamilies, Motion, Palette, Spacing } from '@/constants/theme';
import { readIntroSeen, writeIntroSeen } from '@/lib/authStorage';

const EXIT_START_MS = 880;
const EXIT_DURATION_MS = 280;
const TOTAL_INTRO_MS = EXIT_START_MS + EXIT_DURATION_MS;
const FALLBACK_TIMEOUT_MS = TOTAL_INTRO_MS + 180;
const REDUCED_MOTION_TIMEOUT_MS = 220;

export interface FirstLaunchIntroOverlayProps {
  /** Whether app initialization (fonts, theme, auth bootstrap) is ready to reveal. */
  ready: boolean;
  /** Optional callback invoked after the intro finishes and unmounts. */
  onFinish?: () => void;
}

/**
 * First-ever launch animated brand intro overlay for ArtisanConnect.
 *
 * - Plays once per installation using the versioned `artisanconnect.intro-seen-v1` flag.
 * - Independent of onboarding completion, auth sign-out, and SplashScreen.hideAsync().
 * - Animates opacity and transform only, respects reduced-motion preferences,
 *   skips cleanly during web SSR, and uses a hard timeout fallback so it can
 *   never block app startup.
 */
export function FirstLaunchIntroOverlay({ ready, onFinish }: FirstLaunchIntroOverlayProps) {
  const isSSR = Platform.OS === 'web' && typeof window === 'undefined';
  const reducedMotion = useReducedMotion();

  const [status, setStatus] = useState<'checking' | 'playing' | 'done'>(
    isSSR ? 'done' : 'checking'
  );
  const [exiting, setExiting] = useState(false);

  const startedRef = useRef(false);
  const finishedRef = useRef(false);
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  useEffect(() => {
    return () => {
      if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
      if (finishTimerRef.current) clearTimeout(finishTimerRef.current);
    };
  }, []);

  const overlayOpacity = useSharedValue(1);
  const markOpacity = useSharedValue(reducedMotion ? 1 : 0);
  const markScale = useSharedValue(reducedMotion ? 1 : 0.9);
  const ringOpacity = useSharedValue(reducedMotion ? 0.55 : 0);
  const ringScale = useSharedValue(reducedMotion ? 1 : 0.86);
  const wordmarkOpacity = useSharedValue(reducedMotion ? 1 : 0);
  const wordmarkTranslateY = useSharedValue(reducedMotion ? 0 : 12);
  const accentOpacity = useSharedValue(reducedMotion ? 1 : 0);

  useEffect(() => {
    return () => {
      cancelAnimation(overlayOpacity);
      cancelAnimation(markOpacity);
      cancelAnimation(markScale);
      cancelAnimation(ringOpacity);
      cancelAnimation(ringScale);
      cancelAnimation(wordmarkOpacity);
      cancelAnimation(wordmarkTranslateY);
      cancelAnimation(accentOpacity);
    };
  }, [
    accentOpacity,
    markOpacity,
    markScale,
    overlayOpacity,
    ringOpacity,
    ringScale,
    wordmarkOpacity,
    wordmarkTranslateY,
  ]);

  // Check persistence flag once on mount (never blocks SplashScreen.hideAsync).
  useEffect(() => {
    if (isSSR) return;
    let active = true;

    readIntroSeen()
      .then((seen) => {
        if (!active) return;
        if (seen) {
          setStatus('done');
        } else {
          setStatus('playing');
          // Mark seen immediately so crashes or force-quits do not trap the user.
          writeIntroSeen().catch(() => {
            // Storage errors are already handled inside writeIntroSeen; swallow mock rejections.
          });
        }
      })
      .catch(() => {
        if (!active) return;
        setStatus('done');
      });

    return () => {
      active = false;
    };
  }, [isSSR]);

  // Run animation sequence once both ready & confirmed first launch.
  useEffect(() => {
    if (status !== 'playing' || !ready || startedRef.current) {
      return;
    }
    startedRef.current = true;

    const complete = () => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      setStatus('done');
      onFinishRef.current?.();
    };

    if (reducedMotion) {
      setExiting(true);
      finishTimerRef.current = setTimeout(complete, REDUCED_MOTION_TIMEOUT_MS);
      return;
    }

    const easeOut = Easing.out(Easing.cubic);
    const easeInOut = Easing.inOut(Easing.ease);

    markOpacity.value = withTiming(1, { duration: Motion.slow + 60, easing: easeOut });
    markScale.value = withTiming(1, { duration: Motion.slow + 100, easing: easeOut });

    ringOpacity.value = withDelay(
      140,
      withTiming(0.55, { duration: Motion.slow, easing: easeOut })
    );
    ringScale.value = withDelay(
      140,
      withTiming(1, { duration: Motion.slow + 40, easing: easeOut })
    );

    wordmarkOpacity.value = withDelay(
      240,
      withTiming(1, { duration: Motion.slow + 40, easing: easeOut })
    );
    wordmarkTranslateY.value = withDelay(
      240,
      withTiming(0, { duration: Motion.slow + 40, easing: easeOut })
    );

    accentOpacity.value = withDelay(
      320,
      withTiming(1, { duration: Motion.base + 80, easing: easeOut })
    );

    overlayOpacity.value = withDelay(
      EXIT_START_MS,
      withTiming(0, { duration: EXIT_DURATION_MS, easing: easeInOut })
    );

    exitTimerRef.current = setTimeout(() => {
      setExiting(true);
    }, EXIT_START_MS);

    finishTimerRef.current = setTimeout(complete, FALLBACK_TIMEOUT_MS);
  }, [
    status,
    ready,
    reducedMotion,
    overlayOpacity,
    markOpacity,
    markScale,
    ringOpacity,
    ringScale,
    wordmarkOpacity,
    wordmarkTranslateY,
    accentOpacity,
  ]);

  const overlayStyle = useAnimatedStyle(() => ({
    opacity: overlayOpacity.value,
  }));

  const markStyle = useAnimatedStyle(() => ({
    opacity: markOpacity.value,
    transform: [{ scale: markScale.value }],
  }));

  const ringStyle = useAnimatedStyle(() => ({
    opacity: ringOpacity.value,
    transform: [{ scale: ringScale.value }],
  }));

  const wordmarkStyle = useAnimatedStyle(() => ({
    opacity: wordmarkOpacity.value,
    transform: [{ translateY: wordmarkTranslateY.value }],
  }));

  const accentStyle = useAnimatedStyle(() => ({
    opacity: accentOpacity.value,
  }));

  if (status !== 'playing') {
    return null;
  }

  return (
    <Animated.View
      testID="first-launch-intro-overlay"
      pointerEvents={exiting ? 'none' : 'auto'}
      accessibilityLabel="Welcome to ArtisanConnect Ethiopia"
      accessibilityViewIsModal
      style={[styles.overlay, overlayStyle]}>
      <View style={styles.centerContent}>
        <View style={styles.emblemStage}>
          <Animated.View
            testID="first-launch-intro-ring"
            style={[styles.goldRing, ringStyle]}
            importantForAccessibility="no"
          />
          <Animated.View style={markStyle}>
            <ArtisanConnectLogo
              testID="first-launch-intro-mark"
              variant="mark-only"
              size={88}
              tone="on-brand"
            />
          </Animated.View>
        </View>

        <Animated.View style={[styles.wordmarkBlock, wordmarkStyle]}>
          <Text style={styles.brandTitle}>
            Artisan<Text style={styles.brandAccent}>Connect</Text>
          </Text>
          <Text style={styles.brandSubtitle}>ETHIOPIA</Text>
          <Text style={styles.tagline}>Connecting People, Supporting Artisans.</Text>
        </Animated.View>

        <Animated.View style={[styles.stripWrap, accentStyle]}>
          <TibebAccentStrip height={8} variant="on-brand" />
        </Animated.View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: Palette.forestGreen,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1000,
    paddingHorizontal: Spacing.xl,
  },
  centerContent: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    maxWidth: 320,
    gap: Spacing.lg,
  },
  emblemStage: {
    width: 132,
    height: 132,
    alignItems: 'center',
    justifyContent: 'center',
  },
  goldRing: {
    position: 'absolute',
    width: 124,
    height: 124,
    borderRadius: 62,
    borderWidth: 1.5,
    borderColor: '#D9A752',
  },
  wordmarkBlock: {
    alignItems: 'center',
    gap: 4,
  },
  brandTitle: {
    fontFamily: FontFamilies.headingBold,
    fontSize: 32,
    lineHeight: 38,
    color: Palette.warmIvory,
    letterSpacing: -0.3,
    textAlign: 'center',
  },
  brandAccent: {
    color: '#E39A77',
  },
  brandSubtitle: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 3.4,
    color: '#E6C27A',
    textAlign: 'center',
  },
  tagline: {
    fontFamily: FontFamilies.bodyRegular,
    fontSize: 12.5,
    lineHeight: 18,
    color: 'rgba(247, 243, 234, 0.82)',
    textAlign: 'center',
    marginTop: Spacing.xs,
  },
  stripWrap: {
    width: 180,
    marginTop: Spacing.xs,
  },
});
