import React from 'react';

import { PlaceholderTabScreen } from '@/components/home/PlaceholderTabScreen';

export default function ExploreScreen() {
  return (
    <PlaceholderTabScreen
      title="Explore"
      subtitle="Explore Ethiopian Crafts"
      description="Full catalog browsing, regional filters, and craft collections are prepared here for a future task."
      icon="compass-outline"
      plannedFeatures={[
        'Browse all 8 Ethiopian craft categories',
        'Filter by region, price in ETB, and craft technique',
        'Discover verified artisan workshops',
      ]}
    />
  );
}
