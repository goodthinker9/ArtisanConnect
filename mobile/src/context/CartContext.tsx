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
import {
  addCartItem,
  clearCustomerCart,
  EMPTY_CUSTOMER_CART,
  formatCartError,
  getCart,
  removeCartItem,
  updateCartItem,
} from '@/services/cartApi';
import {
  AddCartItemInput,
  CustomerCartItem,
  CustomerCartView,
  MAX_CART_ITEM_QUANTITY,
} from '@/types/cart';

export type SelectedVariations = Record<string, string>;

export interface CartProductVariationOption {
  id: string;
  label: string;
  available: boolean;
}

export interface CartProductVariationGroup {
  id: string;
  name: string;
  required: boolean;
  options: CartProductVariationOption[];
}

export interface CartMutationResult {
  ok: boolean;
  message: string;
  code?: string;
}

interface CartContextValue {
  cart: CustomerCartView;
  items: CustomerCartItem[];
  totalQuantity: number;
  availableItemCount: number;
  unavailableItemCount: number;
  hasUnavailableItems: boolean;
  subtotalEtb: number;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  clearingCart: boolean;
  isItemPending: (itemId: string) => boolean;
  refreshCart: (options?: { silent?: boolean }) => Promise<CustomerCartView | null>;
  addToCart: (input: AddCartItemInput) => Promise<CartMutationResult>;
  updateItemQuantity: (itemId: string, nextQuantity: number) => Promise<CartMutationResult>;
  removeItem: (itemId: string) => Promise<CartMutationResult>;
  clearCart: () => Promise<CartMutationResult>;
  resetLocalCart: () => void;
  getVariantQuantityInCart: (productVariantId: string) => number;
}

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const { isBootstrapping, isAuthenticated, user, accessToken } = useAuth();

  const activeCustomerId =
    !isBootstrapping && isAuthenticated && user?.role === 'customer' && accessToken
      ? user.id
      : null;

  const [cart, setCart] = useState<CustomerCartView>(EMPTY_CUSTOMER_CART);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [clearingCart, setClearingCart] = useState(false);
  const [pendingItemMap, setPendingItemMap] = useState<Record<string, boolean>>({});

  const mountedRef = useRef(true);
  const epochRef = useRef(0);
  const ownerUserIdRef = useRef<string | null>(null);
  const accessTokenRef = useRef<string | null>(accessToken);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const mutationControllersRef = useRef<Set<AbortController>>(new Set());
  const pendingItemsRef = useRef<Set<string>>(new Set());
  const clearingRef = useRef(false);
  const hasLoadedOnceRef = useRef(false);

  accessTokenRef.current = accessToken;

  const abortAllRequests = useCallback(() => {
    fetchAbortRef.current?.abort();
    fetchAbortRef.current = null;
    for (const controller of mutationControllersRef.current) {
      controller.abort();
    }
    mutationControllersRef.current.clear();
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortAllRequests();
    };
  }, [abortAllRequests]);

  const resetLocalCart = useCallback(() => {
    epochRef.current += 1;
    abortAllRequests();
    pendingItemsRef.current.clear();
    clearingRef.current = false;
    hasLoadedOnceRef.current = false;
    if (!mountedRef.current) return;
    setCart(EMPTY_CUSTOMER_CART);
    setLoading(false);
    setRefreshing(false);
    setError(null);
    setClearingCart(false);
    setPendingItemMap({});
  }, [abortAllRequests]);

  const fetchServerCart = useCallback(
    async (
      expectedCustomerId: string,
      options?: { isRefresh?: boolean; silent?: boolean }
    ): Promise<CustomerCartView | null> => {
      const token = accessTokenRef.current;
      if (!token || ownerUserIdRef.current !== expectedCustomerId) {
        return null;
      }

      fetchAbortRef.current?.abort();
      const controller = new AbortController();
      fetchAbortRef.current = controller;
      const capturedEpoch = epochRef.current;

      if (mountedRef.current) {
        if (!options?.silent) {
          setError(null);
          if (options?.isRefresh || hasLoadedOnceRef.current) {
            setRefreshing(true);
          } else {
            setLoading(true);
          }
        }
      }

      try {
        const serverCart = await getCart(token, controller.signal);
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          epochRef.current !== capturedEpoch ||
          ownerUserIdRef.current !== expectedCustomerId
        ) {
          return null;
        }
        hasLoadedOnceRef.current = true;
        setCart(serverCart);
        setError(null);
        return serverCart;
      } catch (err) {
        if (
          !mountedRef.current ||
          controller.signal.aborted ||
          epochRef.current !== capturedEpoch ||
          ownerUserIdRef.current !== expectedCustomerId
        ) {
          return null;
        }
        setError(formatCartError(err));
        return null;
      } finally {
        if (fetchAbortRef.current === controller) {
          fetchAbortRef.current = null;
        }
        if (
          mountedRef.current &&
          epochRef.current === capturedEpoch &&
          ownerUserIdRef.current === expectedCustomerId
        ) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    []
  );

  // Sync cart exclusively with the active customer identity. Never refetch on
  // background access-token rotation, and always wipe local memory immediately
  // on logout, role change, or account switch without touching the backend.
  useEffect(() => {
    ownerUserIdRef.current = activeCustomerId;
    resetLocalCart();

    if (!activeCustomerId) {
      return;
    }

    void fetchServerCart(activeCustomerId, { isRefresh: false });
  }, [activeCustomerId, fetchServerCart, resetLocalCart]);

  const refreshCart = useCallback(
    async (options?: { silent?: boolean }): Promise<CustomerCartView | null> => {
      const customerId = ownerUserIdRef.current;
      if (!customerId || !accessTokenRef.current) {
        return null;
      }
      return fetchServerCart(customerId, {
        isRefresh: hasLoadedOnceRef.current,
        silent: options?.silent,
      });
    },
    [fetchServerCart]
  );

  const registerMutationController = useCallback((): AbortController => {
    const controller = new AbortController();
    mutationControllersRef.current.add(controller);
    return controller;
  }, []);

  const releaseMutationController = useCallback((controller: AbortController) => {
    mutationControllersRef.current.delete(controller);
  }, []);

  const setItemPending = useCallback((itemId: string, pending: boolean) => {
    if (pending) {
      pendingItemsRef.current.add(itemId);
    } else {
      pendingItemsRef.current.delete(itemId);
    }
    if (!mountedRef.current) return;
    setPendingItemMap((prev) => {
      if (pending) {
        return { ...prev, [itemId]: true };
      }
      if (!prev[itemId]) return prev;
      const next = { ...prev };
      delete next[itemId];
      return next;
    });
  }, []);

  const addToCart = useCallback(
    async (input: AddCartItemInput): Promise<CartMutationResult> => {
      const customerId = ownerUserIdRef.current;
      const token = accessTokenRef.current;
      if (!customerId || !token) {
        return {
          ok: false,
          message: 'Please sign in with a customer account to add items to your cart.',
          code: 'CUSTOMER_AUTH_REQUIRED',
        };
      }

      if (!Number.isInteger(input.quantity) || input.quantity < 1) {
        return { ok: false, message: 'Quantity must be at least 1.' };
      }
      if (input.quantity > MAX_CART_ITEM_QUANTITY) {
        return {
          ok: false,
          message: `Quantity cannot exceed ${MAX_CART_ITEM_QUANTITY} per item.`,
        };
      }

      const controller = registerMutationController();
      const capturedEpoch = epochRef.current;

      try {
        const result = await addCartItem(token, input, controller.signal);
        if (
          mountedRef.current &&
          !controller.signal.aborted &&
          epochRef.current === capturedEpoch &&
          ownerUserIdRef.current === customerId
        ) {
          hasLoadedOnceRef.current = true;
          setCart(result.cart);
          setError(null);
        }
        return { ok: true, message: 'Product added to your cart.' };
      } catch (err) {
        if (controller.signal.aborted || epochRef.current !== capturedEpoch) {
          return { ok: false, message: 'Request cancelled.' };
        }
        return {
          ok: false,
          message: formatCartError(err),
          code: err instanceof ApiError ? err.code : undefined,
        };
      } finally {
        releaseMutationController(controller);
      }
    },
    [registerMutationController, releaseMutationController]
  );

  const updateItemQuantity = useCallback(
    async (itemId: string, nextQuantity: number): Promise<CartMutationResult> => {
      const customerId = ownerUserIdRef.current;
      const token = accessTokenRef.current;
      if (!customerId || !token) {
        return {
          ok: false,
          message: 'Please sign in with a customer account to update your cart.',
          code: 'CUSTOMER_AUTH_REQUIRED',
        };
      }

      if (!Number.isInteger(nextQuantity) || nextQuantity < 1) {
        return { ok: false, message: 'Quantity must be at least 1.' };
      }
      if (nextQuantity > MAX_CART_ITEM_QUANTITY) {
        return {
          ok: false,
          message: `Maximum quantity per item is ${MAX_CART_ITEM_QUANTITY}.`,
        };
      }
      if (clearingRef.current || pendingItemsRef.current.has(itemId)) {
        return { ok: false, message: 'Cart update already in progress.' };
      }

      setItemPending(itemId, true);
      const controller = registerMutationController();
      const capturedEpoch = epochRef.current;

      try {
        const serverCart = await updateCartItem(
          token,
          itemId,
          { quantity: nextQuantity },
          controller.signal
        );
        if (
          mountedRef.current &&
          !controller.signal.aborted &&
          epochRef.current === capturedEpoch &&
          ownerUserIdRef.current === customerId
        ) {
          hasLoadedOnceRef.current = true;
          setCart(serverCart);
          setError(null);
        }
        return { ok: true, message: 'Quantity updated.' };
      } catch (err) {
        if (controller.signal.aborted || epochRef.current !== capturedEpoch) {
          return { ok: false, message: 'Request cancelled.' };
        }
        return {
          ok: false,
          message: formatCartError(err),
          code: err instanceof ApiError ? err.code : undefined,
        };
      } finally {
        releaseMutationController(controller);
        if (epochRef.current === capturedEpoch) {
          setItemPending(itemId, false);
        }
      }
    },
    [registerMutationController, releaseMutationController, setItemPending]
  );

  const removeItem = useCallback(
    async (itemId: string): Promise<CartMutationResult> => {
      const customerId = ownerUserIdRef.current;
      const token = accessTokenRef.current;
      if (!customerId || !token) {
        return {
          ok: false,
          message: 'Please sign in with a customer account to update your cart.',
          code: 'CUSTOMER_AUTH_REQUIRED',
        };
      }

      if (clearingRef.current || pendingItemsRef.current.has(itemId)) {
        return { ok: false, message: 'Cart update already in progress.' };
      }

      setItemPending(itemId, true);
      const controller = registerMutationController();
      const capturedEpoch = epochRef.current;

      try {
        const result = await removeCartItem(token, itemId, controller.signal);
        if (
          mountedRef.current &&
          !controller.signal.aborted &&
          epochRef.current === capturedEpoch &&
          ownerUserIdRef.current === customerId
        ) {
          hasLoadedOnceRef.current = true;
          setCart(result.cart);
          setError(null);
        }
        return { ok: true, message: 'Item removed from your cart.' };
      } catch (err) {
        if (controller.signal.aborted || epochRef.current !== capturedEpoch) {
          return { ok: false, message: 'Request cancelled.' };
        }
        return {
          ok: false,
          message: formatCartError(err),
          code: err instanceof ApiError ? err.code : undefined,
        };
      } finally {
        releaseMutationController(controller);
        if (epochRef.current === capturedEpoch) {
          setItemPending(itemId, false);
        }
      }
    },
    [registerMutationController, releaseMutationController, setItemPending]
  );

  const clearCart = useCallback(async (): Promise<CartMutationResult> => {
    const customerId = ownerUserIdRef.current;
    const token = accessTokenRef.current;
    if (!customerId || !token) {
      return {
        ok: false,
        message: 'Please sign in with a customer account to clear your cart.',
        code: 'CUSTOMER_AUTH_REQUIRED',
      };
    }

    if (clearingRef.current) {
      return { ok: false, message: 'Clear cart is already in progress.' };
    }

    clearingRef.current = true;
    if (mountedRef.current) {
      setClearingCart(true);
    }
    const controller = registerMutationController();
    const capturedEpoch = epochRef.current;

    try {
      const result = await clearCustomerCart(token, controller.signal);
      if (
        mountedRef.current &&
        !controller.signal.aborted &&
        epochRef.current === capturedEpoch &&
        ownerUserIdRef.current === customerId
      ) {
        hasLoadedOnceRef.current = true;
        setCart(result.cart);
        setError(null);
      }
      return { ok: true, message: 'Your shopping cart has been cleared.' };
    } catch (err) {
      if (controller.signal.aborted || epochRef.current !== capturedEpoch) {
        return { ok: false, message: 'Request cancelled.' };
      }
      return {
        ok: false,
        message: formatCartError(err),
        code: err instanceof ApiError ? err.code : undefined,
      };
    } finally {
      releaseMutationController(controller);
      if (epochRef.current === capturedEpoch) {
        clearingRef.current = false;
        if (mountedRef.current) {
          setClearingCart(false);
        }
      }
    }
  }, [registerMutationController, releaseMutationController]);

  const isItemPending = useCallback(
    (itemId: string) => Boolean(pendingItemMap[itemId]),
    [pendingItemMap]
  );

  const getVariantQuantityInCart = useCallback(
    (productVariantId: string) =>
      cart.items.find((item) => item.product_variant_id === productVariantId)?.quantity ?? 0,
    [cart.items]
  );

  const value = useMemo<CartContextValue>(
    () => ({
      cart,
      items: cart.items,
      totalQuantity: cart.total_quantity,
      availableItemCount: cart.available_item_count,
      unavailableItemCount: cart.unavailable_item_count,
      hasUnavailableItems: cart.has_unavailable_items,
      subtotalEtb: cart.subtotal_etb,
      loading,
      refreshing,
      error,
      clearingCart,
      isItemPending,
      refreshCart,
      addToCart,
      updateItemQuantity,
      removeItem,
      clearCart,
      resetLocalCart,
      getVariantQuantityInCart,
    }),
    [
      addToCart,
      cart,
      clearCart,
      clearingCart,
      error,
      getVariantQuantityInCart,
      isItemPending,
      loading,
      refreshCart,
      refreshing,
      removeItem,
      resetLocalCart,
      updateItemQuantity,
    ]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart must be used inside a CartProvider');
  }
  return ctx;
}
