import { Platform } from 'react-native';

export const Palette = {
  terracotta: '#B85C38',
  terracottaDark: '#964627',
  terracottaSoft: '#F3E3DA',
  forestGreen: '#244A3D',
  forestGreenDark: '#19352B',
  forestGreenSoft: '#E4ECE8',
  warmIvory: '#F7F3EA',
  surface: '#FFFFFF',
  surfaceMuted: '#EFE9DC',
  charcoal: '#292824',
  textSecondary: '#666259',
  textMuted: '#8B867C',
  border: '#E4DDD0',
  gold: '#C7933B',
  error: '#B33A3A',
} as const;

export const Colors = {
  light: {
    text: Palette.charcoal,
    background: Palette.warmIvory,
    backgroundElement: Palette.surface,
    backgroundSelected: Palette.terracottaSoft,
    surfaceElevated: '#FFFFFF',
    textSecondary: Palette.textSecondary,
    accent: Palette.terracotta,
    secondaryAccent: Palette.forestGreen,
    border: Palette.border,
    error: Palette.error,
    errorSoft: '#FBEAEA',
    success: Palette.forestGreen,
    successSoft: Palette.forestGreenSoft,
    warning: '#9A6B1A',
    warningSoft: '#F7EEDB',
    gold: Palette.gold,
  },
  dark: {
    text: '#F4EFE4',
    background: '#171512',
    backgroundElement: '#24201A',
    backgroundSelected: '#2F2A23',
    surfaceElevated: '#2B261F',
    textSecondary: '#C8C0B2',
    accent: '#D47A56',
    secondaryAccent: '#6FA08F',
    border: '#3A342C',
    error: '#E07A7A',
    errorSoft: '#3A2322',
    success: '#6FA08F',
    successSoft: '#1E2E28',
    warning: '#D9A752',
    warningSoft: '#352A18',
    gold: '#D9A752',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light;

export const FontFamilies = {
  headingBold: 'PlayfairDisplay_700Bold',
  headingSemiBold: 'PlayfairDisplay_600SemiBold',
  bodyRegular: 'Inter_400Regular',
  bodyMedium: 'Inter_500Medium',
  bodySemiBold: 'Inter_600SemiBold',
  bodyBold: 'Inter_700Bold',
} as const;

export const Fonts = Platform.select({
  ios: {
    sans: FontFamilies.bodyRegular,
    serif: FontFamilies.headingSemiBold,
    rounded: FontFamilies.bodyMedium,
    mono: 'ui-monospace',
  },
  default: {
    sans: FontFamilies.bodyRegular,
    serif: FontFamilies.headingSemiBold,
    rounded: FontFamilies.bodyMedium,
    mono: 'monospace',
  },
  web: {
    sans: `${FontFamilies.bodyRegular}, system-ui, sans-serif`,
    serif: `${FontFamilies.headingSemiBold}, Georgia, serif`,
    rounded: `${FontFamilies.bodyMedium}, system-ui, sans-serif`,
    mono: 'monospace',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 48,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const Radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  pill: 999,
} as const;

export const CardShadow = Platform.select({
  ios: {
    shadowColor: '#292824',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
  },
  android: {
    elevation: 2,
  },
  default: {
    shadowColor: '#292824',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
  },
});

export const Motion = {
  fast: 140,
  base: 240,
  slow: 360,
  staggerStep: 38,
  maxStaggerIndex: 6,
  pressScale: 0.97,
  pressSpring: {
    damping: 18,
    stiffness: 340,
    mass: 0.8,
  },
  popSpring: {
    damping: 12,
    stiffness: 320,
    mass: 0.7,
  },
} as const;

export const Elevation = {
  subtle: Platform.select({
    ios: {
      shadowColor: '#292824',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.04,
      shadowRadius: 4,
    },
    android: { elevation: 1 },
    default: {
      shadowColor: '#292824',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.04,
      shadowRadius: 4,
    },
  }),
  card: CardShadow,
  floating: Platform.select({
    ios: {
      shadowColor: '#292824',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.12,
      shadowRadius: 20,
    },
    android: { elevation: 6 },
    default: {
      shadowColor: '#292824',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.12,
      shadowRadius: 20,
    },
  }),
} as const;

export const BottomTabInset = Platform.select({ ios: 68, android: 72, default: 72 });
export const MaxContentWidth = 800;
