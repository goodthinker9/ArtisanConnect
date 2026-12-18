import { ImageSource } from 'expo-image';
import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';

import { ProductItem } from '@/data/homeData';

export type SelectedVariations = Record<string, string>;

export interface CartItem {
  cartKey: string;
  productId: string;
  productName: string;
  priceEtb: number;
  image: ImageSource;
  artisanName: string;
  selectedVariations: SelectedVariations;
  quantity: number;
  maxStock: number;
}

export interface AddToCartResult {
  ok: boolean;
  message: string;
}

interface CartContextValue {
  items: CartItem[];
  totalQuantity: number;
  subtotalEtb: number;
  addToCart: (params: {
    product: ProductItem;
    selectedVariations: SelectedVariations;
    quantity: number;
  }) => AddToCartResult;
  updateItemQuantity: (cartKey: string, nextQuantity: number) => AddToCartResult;
  removeItem: (cartKey: string) => void;
  clearCart: () => void;
  getCartQuantityForSelection: (
    productId: string,
    selectedVariations: SelectedVariations
  ) => number;
}

const CartContext = createContext<CartContextValue | null>(null);

export function buildCartKey(
  productId: string,
  selectedVariations: SelectedVariations
): string {
  const normalized = Object.keys(selectedVariations)
    .sort()
    .map((key) => `${key}=${selectedVariations[key]}`)
    .join('&');
  return normalized ? `${productId}::${normalized}` : productId;
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);

  const totalQuantity = useMemo(
    () => items.reduce((sum, item) => sum + item.quantity, 0),
    [items]
  );

  const subtotalEtb = useMemo(
    () => items.reduce((sum, item) => sum + item.priceEtb * item.quantity, 0),
    [items]
  );

  const getCartQuantityForSelection = useCallback(
    (productId: string, selectedVariations: SelectedVariations) => {
      const key = buildCartKey(productId, selectedVariations);
      return items.find((item) => item.cartKey === key)?.quantity ?? 0;
    },
    [items]
  );

  const addToCart = useCallback(
    ({
      product,
      selectedVariations,
      quantity,
    }: {
      product: ProductItem;
      selectedVariations: SelectedVariations;
      quantity: number;
    }): AddToCartResult => {
      if (product.stockQuantity <= 0) {
        return {
          ok: false,
          message: 'This product is currently out of stock.',
        };
      }

      if (product.variationGroups && product.variationGroups.length > 0) {
        for (const group of product.variationGroups) {
          const chosenLabel = selectedVariations[group.id];
          if (group.required && !chosenLabel) {
            return {
              ok: false,
              message: `Please select ${group.name} before adding to cart.`,
            };
          }
          if (chosenLabel) {
            const option = group.options.find((opt) => opt.label === chosenLabel);
            if (!option || !option.available) {
              return {
                ok: false,
                message: `Selected ${group.name} option is unavailable.`,
              };
            }
          }
        }
      }

      if (!Number.isInteger(quantity) || quantity < 1) {
        return {
          ok: false,
          message: 'Quantity must be at least 1.',
        };
      }

      const cartKey = buildCartKey(product.id, selectedVariations);
      const existing = items.find((item) => item.cartKey === cartKey);
      const nextQuantity = (existing?.quantity ?? 0) + quantity;

      if (nextQuantity > product.stockQuantity) {
        const remaining = Math.max(0, product.stockQuantity - (existing?.quantity ?? 0));
        return {
          ok: false,
          message:
            remaining === 0
              ? `Maximum available stock (${product.stockQuantity}) is already in your cart.`
              : `Only ${remaining} more available in stock (${product.stockQuantity} total).`,
        };
      }

      setItems((prev) => {
        const index = prev.findIndex((item) => item.cartKey === cartKey);
        if (index >= 0) {
          return prev.map((item, idx) =>
            idx === index ? { ...item, quantity: item.quantity + quantity } : item
          );
        }

        const newItem: CartItem = {
          cartKey,
          productId: product.id,
          productName: product.name,
          priceEtb: product.priceEtb,
          image: product.image,
          artisanName: product.artisanName,
          selectedVariations: { ...selectedVariations },
          quantity,
          maxStock: product.stockQuantity,
        };
        return [...prev, newItem];
      });

      return {
        ok: true,
        message: 'Product added to your cart successfully.',
      };
    },
    [items]
  );

  const updateItemQuantity = useCallback(
    (cartKey: string, nextQuantity: number): AddToCartResult => {
      const target = items.find((item) => item.cartKey === cartKey);
      if (!target) {
        return { ok: false, message: 'Cart item not found.' };
      }
      if (!Number.isInteger(nextQuantity) || nextQuantity < 1) {
        return { ok: false, message: 'Quantity cannot be less than 1.' };
      }
      if (nextQuantity > target.maxStock) {
        return {
          ok: false,
          message: `Only ${target.maxStock} available in stock.`,
        };
      }

      setItems((prev) =>
        prev.map((item) =>
          item.cartKey === cartKey ? { ...item, quantity: nextQuantity } : item
        )
      );

      return { ok: true, message: 'Quantity updated.' };
    },
    [items]
  );

  const removeItem = useCallback((cartKey: string) => {
    setItems((prev) => prev.filter((item) => item.cartKey !== cartKey));
  }, []);

  const clearCart = useCallback(() => {
    setItems([]);
  }, []);

  const value = useMemo(
    () => ({
      items,
      totalQuantity,
      subtotalEtb,
      addToCart,
      updateItemQuantity,
      removeItem,
      clearCart,
      getCartQuantityForSelection,
    }),
    [
      items,
      totalQuantity,
      subtotalEtb,
      addToCart,
      updateItemQuantity,
      removeItem,
      clearCart,
      getCartQuantityForSelection,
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
