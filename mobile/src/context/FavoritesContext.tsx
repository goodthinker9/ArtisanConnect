import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useAuth } from '@/context/AuthContext';
import { ApiError } from '@/lib/api';
import { isValidUuid } from '@/services/productsApi';
import {
  addWishlistItem,
  formatWishlistError,
  listWishlist,
  removeWishlistItem,
} from '@/services/wishlistApi';
import { WishlistItemRecord } from '@/types/wishlist';

interface FavoritesContextValue {
  favoriteIds: string[];
  wishlistItems: WishlistItemRecord[];
  unavailableProductIds: string[];
  wishlistLoading: boolean;
  wishlistError: string | null;
  isFavorite: (productId: string) => boolean;
  toggleFavorite: (productId: string) => void;
  clearFavorites: () => void;
  refreshWishlist: () => Promise<void>;
}

const FavoritesContext = createContext<FavoritesContextValue | null>(null);

export function FavoritesProvider({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, user, accessToken } = useAuth();
  const activeUserId = isAuthenticated && user && accessToken ? user.id : null;

  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [wishlistItems, setWishlistItems] = useState<WishlistItemRecord[]>([]);
  const [unavailableProductIds, setUnavailableProductIds] = useState<string[]>([]);
  const [wishlistLoading, setWishlistLoading] = useState(false);
  const [wishlistError, setWishlistError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const syncSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const activeUserIdRef = useRef<string | null>(activeUserId);
  const previousUserIdRef = useRef<string | null>(null);
  const accessTokenRef = useRef<string | null>(accessToken);
  const favoriteIdsRef = useRef<string[]>([]);
  const wishlistItemsRef = useRef<WishlistItemRecord[]>([]);
  const unavailableIdsRef = useRef<string[]>([]);
  const inFlightTogglesRef = useRef<Set<string>>(new Set());

  accessTokenRef.current = accessToken;
  activeUserIdRef.current = activeUserId;
  favoriteIdsRef.current = favoriteIds;
  wishlistItemsRef.current = wishlistItems;
  unavailableIdsRef.current = unavailableProductIds;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const applyServerWishlist = useCallback(
    (result: {
      product_ids: string[];
      items: WishlistItemRecord[];
      unavailable_product_ids: string[];
    }) => {
      setFavoriteIds(result.product_ids);
      setWishlistItems(result.items);
      setUnavailableProductIds(result.unavailable_product_ids);
    },
    []
  );

  const clearFavorites = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    syncSeqRef.current += 1;
    inFlightTogglesRef.current.clear();
    setFavoriteIds([]);
    setWishlistItems([]);
    setUnavailableProductIds([]);
    setWishlistError(null);
    setWishlistLoading(false);
  }, []);

  const hydrateFromServer = useCallback(
    async (
      expectedUserId: string,
      token: string,
      guestIdsToMerge: string[]
    ) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const seq = ++syncSeqRef.current;

      setWishlistLoading(true);
      setWishlistError(null);

      try {
        let serverWishlist = await listWishlist(token, controller.signal);
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          syncSeqRef.current !== seq ||
          activeUserIdRef.current !== expectedUserId
        ) {
          return;
        }

        const existingSet = new Set(serverWishlist.product_ids);
        const uniqueMergeIds = Array.from(new Set(guestIdsToMerge)).filter(
          (id) => isValidUuid(id) && !existingSet.has(id)
        );

        let mergedAny = false;
        if (uniqueMergeIds.length > 0) {
          for (const productId of uniqueMergeIds) {
            if (
              !mountedRef.current ||
              controller.signal.aborted ||
              syncSeqRef.current !== seq ||
              activeUserIdRef.current !== expectedUserId
            ) {
              return;
            }
            try {
              await addWishlistItem(token, productId, controller.signal);
              mergedAny = true;
            } catch (err) {
              // Skip unavailable/unpublished guest items cleanly during merge
              if (err instanceof ApiError && err.status === 404) {
                continue;
              }
              throw err;
            }
          }

          if (mergedAny) {
            serverWishlist = await listWishlist(token, controller.signal);
            if (
              !mountedRef.current ||
              controller.signal.aborted ||
              syncSeqRef.current !== seq ||
              activeUserIdRef.current !== expectedUserId
            ) {
              return;
            }
          }
        }

        applyServerWishlist(serverWishlist);
        setWishlistError(null);
      } catch (err) {
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          syncSeqRef.current !== seq ||
          activeUserIdRef.current !== expectedUserId
        ) {
          return;
        }
        setWishlistError(formatWishlistError(err, 'Could not load your wishlist.'));
      } finally {
        if (
          mountedRef.current &&
          syncSeqRef.current === seq &&
          activeUserIdRef.current === expectedUserId
        ) {
          setWishlistLoading(false);
        }
      }
    },
    [applyServerWishlist]
  );

  useEffect(() => {
    const previousUserId = previousUserIdRef.current;

    if (activeUserId && accessToken) {
      // Only merge guest favorites when transitioning from unauthenticated guest -> authenticated user.
      const guestIdsToMerge =
        previousUserId === null ? [...favoriteIdsRef.current] : [];

      if (previousUserId && previousUserId !== activeUserId) {
        // Switching accounts: clear previous account's data immediately before hydrating.
        inFlightTogglesRef.current.clear();
        setFavoriteIds([]);
        setWishlistItems([]);
        setUnavailableProductIds([]);
      }

      previousUserIdRef.current = activeUserId;
      void hydrateFromServer(activeUserId, accessToken, guestIdsToMerge);
      return;
    }

    if (previousUserId !== null) {
      // Signed out: clear account-specific state.
      clearFavorites();
      previousUserIdRef.current = null;
    }
  }, [accessToken, activeUserId, clearFavorites, hydrateFromServer]);

  const refreshWishlist = useCallback(async () => {
    const expectedUserId = activeUserIdRef.current;
    const token = accessTokenRef.current;
    if (!expectedUserId || !token) {
      return;
    }
    await hydrateFromServer(expectedUserId, token, []);
  }, [hydrateFromServer]);

  const toggleFavorite = useCallback(
    (productId: string) => {
      if (!productId) return;

      const expectedUserId = activeUserIdRef.current;
      const token = accessTokenRef.current;

      // Guest mode: keep favorites strictly in memory.
      if (!expectedUserId || !token) {
        setFavoriteIds((prev) =>
          prev.includes(productId)
            ? prev.filter((id) => id !== productId)
            : [...prev, productId]
        );
        return;
      }

      // Guard against rapid repeated taps on the same item while a mutation is in flight.
      if (inFlightTogglesRef.current.has(productId)) {
        return;
      }

      const capturedSeq = syncSeqRef.current;
      const prevIds = favoriteIdsRef.current;
      const prevItems = wishlistItemsRef.current;
      const prevUnavailable = unavailableIdsRef.current;
      const wasFavorite = prevIds.includes(productId);

      // Optimistic update
      setWishlistError(null);
      if (wasFavorite) {
        setFavoriteIds((prev) => prev.filter((id) => id !== productId));
        setWishlistItems((prev) => prev.filter((item) => item.product_id !== productId));
        setUnavailableProductIds((prev) => prev.filter((id) => id !== productId));
      } else {
        setFavoriteIds((prev) =>
          prev.includes(productId) ? prev : [productId, ...prev]
        );
      }

      inFlightTogglesRef.current.add(productId);

      const mutationPromise = wasFavorite
        ? removeWishlistItem(token, productId)
        : addWishlistItem(token, productId);

      void mutationPromise
        .then(() => {
          if (
            !mountedRef.current ||
            activeUserIdRef.current !== expectedUserId ||
            syncSeqRef.current !== capturedSeq
          ) {
            return;
          }
          // After a successful server add, keep hydrated items fresh when needed.
          if (!wasFavorite) {
            void listWishlist(token)
              .then((fresh) => {
                if (
                  mountedRef.current &&
                  activeUserIdRef.current === expectedUserId &&
                  syncSeqRef.current === capturedSeq
                ) {
                  applyServerWishlist(fresh);
                }
              })
              .catch(() => {});
          }
        })
        .catch((err) => {
          if (
            !mountedRef.current ||
            activeUserIdRef.current !== expectedUserId ||
            syncSeqRef.current !== capturedSeq
          ) {
            return;
          }
          // Roll back optimistic state on failure
          setFavoriteIds(prevIds);
          setWishlistItems(prevItems);
          setUnavailableProductIds(prevUnavailable);
          setWishlistError(formatWishlistError(err));
        })
        .finally(() => {
          inFlightTogglesRef.current.delete(productId);
        });
    },
    [applyServerWishlist]
  );

  const isFavorite = useCallback(
    (productId: string) => favoriteIds.includes(productId),
    [favoriteIds]
  );

  const value = useMemo(
    () => ({
      favoriteIds,
      wishlistItems,
      unavailableProductIds,
      wishlistLoading,
      wishlistError,
      isFavorite,
      toggleFavorite,
      clearFavorites,
      refreshWishlist,
    }),
    [
      favoriteIds,
      wishlistItems,
      unavailableProductIds,
      wishlistLoading,
      wishlistError,
      isFavorite,
      toggleFavorite,
      clearFavorites,
      refreshWishlist,
    ]
  );

  return (
    <FavoritesContext.Provider value={value}>
      {children}
    </FavoritesContext.Provider>
  );
}

export function useFavorites(): FavoritesContextValue {
  const ctx = useContext(FavoritesContext);
  if (!ctx) {
    throw new Error('useFavorites must be used inside a FavoritesProvider');
  }
  return ctx;
}
