/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import { CatalogArtisanCardItem } from '@/components/home/ArtisanCard';
import { ArtisanSection } from '@/components/home/ArtisanSection';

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

jest.setTimeout(20000);

const SAMPLE_ARTISANS: CatalogArtisanCardItem[] = [
  {
    id: 'art-1',
    name: 'Shiro Meda',
    specialty: 'Handwoven Textiles',
    location: 'Addis Ababa, Addis Ababa',
    portrait: 'https://example.com/shiro-meda.jpg',
    portraitAlt: 'Shiro Meda workshop',
  },
  {
    id: 'art-2',
    name: 'Kechene Clay Collective',
    specialty: 'Pottery & Ceramics',
    location: 'Kechene, Addis Ababa',
    portrait: 'https://example.com/kechene.jpg',
    portraitAlt: 'Kechene Clay Collective workshop',
  },
  {
    id: 'art-3',
    name: 'Dorze Loom Guild',
    specialty: 'Traditional Clothing',
    location: 'Arba Minch, South Ethiopia',
    portrait: null,
    portraitAlt: 'Dorze Loom Guild workshop',
  },
];

describe('ArtisanSection', () => {
  it('renders nothing when artisans list is empty', async () => {
    await render(<ArtisanSection artisans={[]} onPressArtisan={jest.fn()} />);

    expect(screen.queryByText('Verified Ethiopian Artisans')).toBeNull();
    expect(screen.queryByTestId('artisan-horizontal-scroll')).toBeNull();
  });

  it('configures horizontal ScrollView with nested scroll and directional lock', async () => {
    await render(
      <ArtisanSection artisans={SAMPLE_ARTISANS} onPressArtisan={jest.fn()} />
    );

    const scrollView = screen.getByTestId('artisan-horizontal-scroll');
    expect(scrollView.props.horizontal).toBe(true);
    expect(scrollView.props.nestedScrollEnabled).toBe(true);
    expect(scrollView.props.directionalLockEnabled).toBe(true);
    expect(scrollView.props.showsHorizontalScrollIndicator).toBe(false);
  });

  it('renders multiple artisan cards and supports horizontal scroll events', async () => {
    await render(
      <ArtisanSection artisans={SAMPLE_ARTISANS} onPressArtisan={jest.fn()} />
    );

    expect(screen.getByText('Verified Ethiopian Artisans')).toBeTruthy();
    expect(screen.getByText('Shiro Meda')).toBeTruthy();
    expect(screen.getByText('Kechene Clay Collective')).toBeTruthy();
    // Third card has portrait=null, so SafeImage fallback also renders the name
    expect(screen.getAllByText('Dorze Loom Guild').length).toBeGreaterThanOrEqual(1);
    expect(
      screen.getByLabelText(
        'Dorze Loom Guild, Traditional Clothing, Arba Minch, South Ethiopia'
      )
    ).toBeTruthy();

    const scrollView = screen.getByTestId('artisan-horizontal-scroll');
    fireEvent.scroll(scrollView, {
      nativeEvent: {
        contentOffset: { x: 200, y: 0 },
        contentSize: { width: 566, height: 230 },
        layoutMeasurement: { width: 390, height: 230 },
      },
    });
  });

  it('calls onPressArtisan with the tapped artisan', async () => {
    const onPressArtisan = jest.fn();

    await render(
      <ArtisanSection artisans={SAMPLE_ARTISANS} onPressArtisan={onPressArtisan} />
    );

    await fireEvent.press(
      screen.getByLabelText(
        'Kechene Clay Collective, Pottery & Ceramics, Kechene, Addis Ababa'
      )
    );

    expect(onPressArtisan).toHaveBeenCalledTimes(1);
    expect(onPressArtisan).toHaveBeenCalledWith(SAMPLE_ARTISANS[1]);
  });
});
