import React from 'react';

import { PlaceholderTabScreen } from '@/components/home/PlaceholderTabScreen';

export default function OrdersScreen() {
  return (
    <PlaceholderTabScreen
      title="Orders"
      subtitle="Order Tracking Coming Soon"
      description="Order history, delivery updates, and ETB payment checkout are reserved for a later implementation phase."
      icon="receipt-outline"
      plannedFeatures={[
        'Active and past craft order tracking',
        'Chapa payment integration (pending API setup)',
        'Direct artisan order status updates',
      ]}
    />
  );
}
