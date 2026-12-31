import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path, Polygon, Rect } from 'react-native-svg';

import { Palette } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';

export interface TibebAccentStripProps {
  height?: number;
  variant?: 'auto' | 'on-brand';
}

/**
 * Subtle geometric Ethiopian Tibeb-inspired woven trim accent.
 */
export function TibebAccentStrip({ height = 8, variant = 'auto' }: TibebAccentStripProps) {
  const colors = useThemeColors();
  const isOnBrand = variant === 'on-brand';
  const motifCount = 16;
  const motifWidth = 24;
  const totalWidth = motifCount * motifWidth;

  const bgColor = isOnBrand ? 'transparent' : colors.background;
  const borderColor = isOnBrand ? 'rgba(217, 167, 82, 0.45)' : colors.border;
  const evenDiamondColor = isOnBrand ? Palette.warmIvory : colors.secondaryAccent;
  const oddDiamondColor = isOnBrand ? '#E08862' : Palette.terracotta;
  const threadColor = isOnBrand ? '#E6C27A' : Palette.gold;

  return (
    <View style={[styles.container, { height }]} importantForAccessibility="no-hide-descendants">
      <Svg
        width="100%"
        height={height}
        viewBox={`0 0 ${totalWidth} 8`}
        preserveAspectRatio="xMidYMid slice">
        <Rect x={0} y={0} width={totalWidth} height={8} fill={bgColor} />
        <Rect x={0} y={0} width={totalWidth} height={0.9} fill={borderColor} />
        {Array.from({ length: motifCount }).map((_, index) => {
          const x = index * motifWidth;
          return (
            <React.Fragment key={index}>
              <Polygon
                points={`${x + 12},1.4 ${x + 16},4 ${x + 12},6.6 ${x + 8},4`}
                fill={index % 2 === 0 ? evenDiamondColor : oddDiamondColor}
              />
              <Path
                d={`M${x + 2} 4 L${x + 6} 4 M${x + 18} 4 L${x + 22} 4`}
                stroke={threadColor}
                strokeWidth={1.1}
                strokeLinecap="round"
              />
            </React.Fragment>
          );
        })}
        <Rect x={0} y={7.1} width={totalWidth} height={0.9} fill={borderColor} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    overflow: 'hidden',
  },
});
