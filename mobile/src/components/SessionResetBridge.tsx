import { useEffect, useRef } from 'react';

import { useAuth } from '@/context/AuthContext';
import { useCart } from '@/context/CartContext';
import { useFavorites } from '@/context/FavoritesContext';

/**
 * Keeps cart and wishlist data scoped to the current account:
 * - Guest cart is preserved when a guest signs in for the first time.
 * - Cart and wishlist are cleared on logout.
 * - Cart and wishlist are cleared when a different account signs in.
 */
export function SessionResetBridge() {
  const { isAuthenticated, user } = useAuth();
  const { clearCart } = useCart();
  const { clearFavorites } = useFavorites();
  const lastUserIdRef = useRef<string | null>(null);

  const currentUserId = isAuthenticated && user ? user.id : null;

  useEffect(() => {
    const previousUserId = lastUserIdRef.current;

    if (currentUserId) {
      if (previousUserId && previousUserId !== currentUserId) {
        clearCart();
        clearFavorites();
      }
      lastUserIdRef.current = currentUserId;
      return;
    }

    if (previousUserId) {
      clearCart();
      clearFavorites();
      lastUserIdRef.current = null;
    }
  }, [clearCart, clearFavorites, currentUserId]);

  return null;
}
