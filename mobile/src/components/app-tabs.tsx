import { TabList, Tabs, TabSlot, TabTrigger } from 'expo-router/ui';
import React from 'react';
import { StyleSheet } from 'react-native';

import { BottomNavButton, BottomNavigation } from '@/components/home/BottomNavigation';
import { Palette } from '@/constants/theme';
import { useFavorites } from '@/context/FavoritesContext';
import { useThemeColors } from '@/context/ThemeContext';

export default function AppTabs() {
  const colors = useThemeColors();
  const { favoriteIds } = useFavorites();

  return (
    <Tabs style={[styles.root, { backgroundColor: colors.background }]}>
      <TabSlot style={styles.slot} />
      <TabList asChild>
        <BottomNavigation>
          <TabTrigger name="index" href="/" asChild>
            <BottomNavButton tabKey="home" label="Home" />
          </TabTrigger>
          <TabTrigger name="explore" href="/explore" asChild>
            <BottomNavButton tabKey="explore" label="Explore" />
          </TabTrigger>
          <TabTrigger name="wishlist" href="/wishlist" asChild>
            <BottomNavButton
              tabKey="wishlist"
              label="Wishlist"
              badgeCount={favoriteIds.length}
            />
          </TabTrigger>
          <TabTrigger name="orders" href="/orders" asChild>
            <BottomNavButton tabKey="orders" label="Orders" />
          </TabTrigger>
          <TabTrigger name="profile" href="/profile" asChild>
            <BottomNavButton tabKey="profile" label="Profile" />
          </TabTrigger>
        </BottomNavigation>
      </TabList>
    </Tabs>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Palette.warmIvory,
  },
  slot: {
    flex: 1,
  },
});
