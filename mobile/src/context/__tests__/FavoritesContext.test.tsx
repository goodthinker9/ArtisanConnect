/// <reference types="jest" />
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { Pressable, Text, View } from 'react-native';

import { FavoritesProvider, useFavorites } from '@/context/FavoritesContext';
import { useAuth } from '@/context/AuthContext';
import {
  addWishlistItem,
  listWishlist,
  removeWishlistItem,
} from '@/services/wishlistApi';

jest.mock('@/context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/services/wishlistApi', () => ({
  ...jest.requireActual('@/services/wishlistApi'),
  listWishlist: jest.fn(),
  addWishlistItem: jest.fn(),
  removeWishlistItem: jest.fn(),
}));

const mockedUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockedListWishlist = listWishlist as jest.MockedFunction<typeof listWishlist>;
const mockedAddWishlistItem = addWishlistItem as jest.MockedFunction<typeof addWishlistItem>;
const mockedRemoveWishlistItem = removeWishlistItem as jest.MockedFunction<
  typeof removeWishlistItem
>;

const PROD_1 = '11111111-1111-4111-8111-111111111111';
const PROD_2 = '22222222-2222-4222-8222-222222222222';
const PROD_3 = '33333333-3333-4333-8333-333333333333';

function Consumer() {
  const { favoriteIds, wishlistError, toggleFavorite, clearFavorites } = useFavorites();
  return (
    <View>
      <Text testID="fav-ids">{favoriteIds.join(',')}</Text>
      <Text testID="fav-error">{wishlistError ?? ''}</Text>
      <Pressable testID="toggle-1" onPress={() => toggleFavorite(PROD_1)} />
      <Pressable testID="toggle-2" onPress={() => toggleFavorite(PROD_2)} />
      <Pressable testID="clear" onPress={() => clearFavorites()} />
    </View>
  );
}

function setGuest() {
  mockedUseAuth.mockReturnValue({
    isAuthenticated: false,
    user: null,
    accessToken: null,
  } as any);
}

function setUser(id: string, token = `tok-${id}`) {
  mockedUseAuth.mockReturnValue({
    isAuthenticated: true,
    user: { id, role: 'customer', account_status: 'active' },
    accessToken: token,
  } as any);
}

beforeEach(() => {
  jest.resetAllMocks();
  setGuest();
});

afterEach(() => {
  cleanup();
});

describe('FavoritesContext', () => {
  it('supports guest in-memory toggles without calling the API', async () => {
    await render(
      <FavoritesProvider>
        <Consumer />
      </FavoritesProvider>
    );

    await act(async () => {
      fireEvent.press(screen.getByTestId('toggle-1'));
    });
    expect(screen.getByTestId('fav-ids').props.children).toBe(PROD_1);
    expect(mockedListWishlist).not.toHaveBeenCalled();
    expect(mockedAddWishlistItem).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.press(screen.getByTestId('toggle-1'));
    });
    expect(screen.getByTestId('fav-ids').props.children).toBe('');
  });

  it('merges guest favorites into authenticated wishlist without duplicates on sign-in', async () => {
    setGuest();
    mockedListWishlist
      .mockResolvedValueOnce({
        items: [],
        unavailable_product_ids: [],
        product_ids: [PROD_1],
      })
      .mockResolvedValueOnce({
        items: [],
        unavailable_product_ids: [],
        product_ids: [PROD_2, PROD_1],
      });
    mockedAddWishlistItem.mockResolvedValueOnce({ product_id: PROD_2, added: true });

    const { rerender } = await render(
      <FavoritesProvider>
        <Consumer />
      </FavoritesProvider>
    );

    // Guest hearts PROD_1 (already on server) and PROD_2 (new)
    await act(async () => {
      fireEvent.press(screen.getByTestId('toggle-1'));
      fireEvent.press(screen.getByTestId('toggle-2'));
    });

    // Sign in as user-a
    setUser('user-a');
    await rerender(
      <FavoritesProvider>
        <Consumer />
      </FavoritesProvider>
    );

    await waitFor(() =>
      expect(screen.getByTestId('fav-ids').props.children).toBe(`${PROD_2},${PROD_1}`)
    );
    expect(mockedAddWishlistItem).toHaveBeenCalledTimes(1);
    expect(mockedAddWishlistItem).toHaveBeenCalledWith(
      'tok-user-a',
      PROD_2,
      expect.any(AbortSignal)
    );
  });

  it('rolls back optimistic toggle on server failure and ignores rapid duplicate taps', async () => {
    setUser('user-a');
    mockedListWishlist.mockResolvedValueOnce({
      items: [],
      unavailable_product_ids: [],
      product_ids: [PROD_1],
    });
    let rejectRemove!: (err: Error) => void;
    mockedRemoveWishlistItem.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectRemove = reject;
        })
    );

    await render(
      <FavoritesProvider>
        <Consumer />
      </FavoritesProvider>
    );
    await waitFor(() => expect(screen.getByTestId('fav-ids').props.children).toBe(PROD_1));

    // Rapid double tap should only fire 1 DELETE request
    await act(async () => {
      fireEvent.press(screen.getByTestId('toggle-1'));
      fireEvent.press(screen.getByTestId('toggle-1'));
    });
    expect(mockedRemoveWishlistItem).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('fav-ids').props.children).toBe('');

    // Failure rolls back optimistic removal
    await act(async () => {
      rejectRemove(new Error('Network failed'));
    });
    await waitFor(() => {
      expect(screen.getByTestId('fav-ids').props.children).toBe(PROD_1);
      expect(screen.getByTestId('fav-error').props.children).toBe('Network failed');
    });
  });

  it('clears state on sign-out and isolates accounts on switch', async () => {
    setUser('user-a');
    mockedListWishlist
      .mockResolvedValueOnce({
        items: [],
        unavailable_product_ids: [],
        product_ids: [PROD_1],
      })
      .mockResolvedValueOnce({
        items: [],
        unavailable_product_ids: [],
        product_ids: [PROD_3],
      });

    const { rerender } = await render(
      <FavoritesProvider>
        <Consumer />
      </FavoritesProvider>
    );
    await waitFor(() => expect(screen.getByTestId('fav-ids').props.children).toBe(PROD_1));

    // Switch to user-b
    setUser('user-b');
    await rerender(
      <FavoritesProvider>
        <Consumer />
      </FavoritesProvider>
    );
    await waitFor(() => expect(screen.getByTestId('fav-ids').props.children).toBe(PROD_3));

    // Sign out clears everything
    setGuest();
    await rerender(
      <FavoritesProvider>
        <Consumer />
      </FavoritesProvider>
    );
    await waitFor(() => expect(screen.getByTestId('fav-ids').props.children).toBe(''));
  });
});
