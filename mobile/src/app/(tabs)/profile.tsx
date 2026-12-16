import React from 'react';

import { PlaceholderTabScreen } from '@/components/home/PlaceholderTabScreen';

export default function ProfileScreen() {
  return (
    <PlaceholderTabScreen
      title="Profile"
      subtitle="Account & Settings Coming Soon"
      description="Customer and artisan accounts, saved addresses, and notification preferences will be added when authentication is built."
      icon="person-outline"
      plannedFeatures={[
        'Role-based customer & artisan sign-in',
        'Saved delivery addresses across Ethiopia',
        'Push notification preferences via FCM',
      ]}
    />
  );
}
