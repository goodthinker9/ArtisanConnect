import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path, Polygon, Rect } from 'react-native-svg';

import { Palette } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';

/**
 * Subtle geometric Ethiopian Tibeb-inspired woven trim accent.
 */
export function TibebAccentStrip() {
  const colors = useThemeColors();
  const motifCount = 16;
  const motifWidth = 24;
  const totalWidth = motifCount * motifWidth;

  return (
    <View style={styles.container} importantForAccessibility="no-hide-descendants">
      <Svg
        width="100%"
        height={8}
        viewBox={`0 0 ${totalWidth} 8`}
        preserveAspectRatio="xMidYMid slice">
        <Rect x={0} y={0} width={totalWidth} height={8} fill={colors.background} />
        <Rect x={0} y={0} width={totalWidth} height={1} fill={colors.border} />
        {Array.from({ length: motifCount }).map((_, index) => {
          const x = index * motifWidth;
          return (
            <React.Fragment key={index}>
              <Polygon
                points={`${x + 12},1.5 ${x + 16},4 ${x + 12},6.5 ${x + 8},4`}
                fill={index % 2 === 0 ? Palette.forestGreen : Palette.terracotta}
              />
              <Path
                d={`M${x + 2} 4 L${x + 6} 4 M${x + 18} 4 L${x + 22} 4`}
                stroke={Palette.gold}
                strokeWidth={1.1}
                strokeLinecap="round"
              />
            </React.Fragment>
          );
        })}
        <Rect x={0} y={7} width={totalWidth} height={1} fill={colors.border} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    height: 8,
    overflow: 'hidden',
  },
});
