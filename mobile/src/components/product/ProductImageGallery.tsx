import { ImageSource } from 'expo-image';
import React, { ComponentRef, useRef, useState } from 'react';
import {
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { SafeImage } from '@/components/home/SafeImage';
import { FontFamilies, MaxContentWidth, Palette, Radius, Spacing } from '@/constants/theme';
import { useThemeColors } from '@/context/ThemeContext';

export interface CatalogGalleryImage {
  id: string;
  source: ImageSource | string;
  alt: string;
}

interface ProductImageGalleryProps {
  images: CatalogGalleryImage[];
  productName: string;
}

export function ProductImageGallery({ images, productName }: ProductImageGalleryProps) {
  const colors = useThemeColors();
  const { width: windowWidth } = useWindowDimensions();
  const [containerWidth, setContainerWidth] = useState(
    Math.min(windowWidth, MaxContentWidth)
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);

  const handleLayout = (event: LayoutChangeEvent) => {
    const measured = event.nativeEvent.layout.width;
    if (measured > 0 && Math.abs(measured - containerWidth) > 1) {
      setContainerWidth(measured);
    }
  };

  const handleScrollEnd = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (containerWidth <= 0) return;
    const offsetX = event.nativeEvent.contentOffset.x;
    const nextIndex = Math.round(offsetX / containerWidth);
    if (nextIndex >= 0 && nextIndex < images.length) {
      setActiveIndex(nextIndex);
    }
  };

  const scrollToSlide = (index: number) => {
    setActiveIndex(index);
    scrollRef.current?.scrollTo({ x: index * containerWidth, animated: true });
  };

  if (images.length === 0) {
    return (
      <View style={[styles.container, { backgroundColor: colors.backgroundSelected }]} onLayout={handleLayout}>
        <View style={[styles.slide, { width: containerWidth, height: containerWidth, backgroundColor: colors.backgroundSelected }]}>
          <SafeImage
            source=""
            alt={`${productName} image unavailable`}
            style={styles.image}
            fallbackLabel={productName}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.backgroundSelected }]} onLayout={handleLayout}>
      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={handleScrollEnd}
        scrollEventThrottle={16}
        style={{ width: containerWidth, height: containerWidth }}>
        {images.map((item) => (
          <View
            key={item.id}
            style={[styles.slide, { width: containerWidth, height: containerWidth, backgroundColor: colors.backgroundSelected }]}>
            <SafeImage
              source={item.source}
              alt={item.alt}
              style={styles.image}
              fallbackLabel={productName}
              showLoadingIndicator
            />
          </View>
        ))}
      </ScrollView>

      {images.length > 1 ? (
        <>
          <View style={styles.counterPill} pointerEvents="none">
            <Text style={styles.counterText}>
              {activeIndex + 1} / {images.length}
            </Text>
          </View>

          <View style={styles.dotsRow}>
            {images.map((item, idx) => {
              const isActive = idx === activeIndex;
              return (
                <Pressable
                  key={item.id}
                  onPress={() => scrollToSlide(idx)}
                  hitSlop={6}
                  style={[styles.dot, isActive && styles.dotActive]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isActive }}
                  accessibilityLabel={`View image ${idx + 1} of ${images.length}`}
                />
              );
            })}
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    backgroundColor: Palette.surfaceMuted,
    position: 'relative',
  },
  slide: {
    backgroundColor: Palette.surfaceMuted,
  },
  image: {
    width: '100%',
    height: '100%',
  },
  counterPill: {
    position: 'absolute',
    right: Spacing.md,
    bottom: Spacing.md,
    backgroundColor: 'rgba(41, 40, 36, 0.78)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  counterText: {
    fontFamily: FontFamilies.bodySemiBold,
    fontSize: 11.5,
    color: Palette.surface,
  },
  dotsRow: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: Spacing.md,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 7,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(247, 243, 234, 0.65)',
    borderWidth: 1,
    borderColor: 'rgba(41, 40, 36, 0.25)',
  },
  dotActive: {
    width: 20,
    backgroundColor: Palette.terracotta,
    borderColor: Palette.surface,
  },
});
