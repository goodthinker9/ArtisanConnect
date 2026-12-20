import { useEffect, useRef } from 'react';

import { useAuth } from '@/context/AuthContext';
import { useCart } from '@/context/CartContext';
import { useFavorites } from '@/context/FavoritesContext';

/**
 * Keeps local cart and wishlist state scoped to the active account:
 * - Local cart memory and wishlist are cleared on logout.
 * - Local cart memory and wishlist are cleared when switching accounts.
 * - Never deletes the customer's persistent backend cart on logout/switch.
 */
export function SessionResetBridge() {
  const { isAuthenticated, user } = useAuth();
  const { resetLocalCart } = useCart();
  const { clearFavorites } = useFavorites();
  const lastUserIdRef = useRef<string | null>(null);

  const currentUserId = isAuthenticated && user ? user.id : null;

  useEffect(() => {
    const previousUserId = lastUserIdRef.current;

    if (currentUserId) {
      if (previousUserId && previousUserId !== currentUserId) {
        resetLocalCart();
        clearFavorites();
      }
      lastUserIdRef.current = currentUserId;
      return;
    }

    if (previousUserId) {
      resetLocalCart();
      clearFavorites();
      lastUserIdRef.current = null;
    }
  }, [clearFavorites, currentUserId, resetLocalCart]);

  return null;
}
