import { useContext } from 'react';

import { Colors } from '@/constants/theme';
import { ThemeContext } from '@/context/ThemeContext';
import { useColorScheme } from '@/hooks/use-color-scheme';

export function useTheme() {
  const context = useContext(ThemeContext);
  const systemScheme = useColorScheme();
  const resolvedTheme =
    context?.resolvedTheme ?? (systemScheme === 'dark' ? 'dark' : 'light');

  return Colors[resolvedTheme];
}