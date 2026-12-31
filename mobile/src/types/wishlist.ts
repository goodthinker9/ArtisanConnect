export interface WishlistItemRecord {
  product_id: string;
  name: string;
  artisan_name: string;
  price_etb: number;
  image_url: string | null;
  image_alt: string | null;
  in_stock: boolean;
  saved_at: string;
}

export interface WishlistResult {
  items: WishlistItemRecord[];
  unavailable_product_ids: string[];
  product_ids: string[];
}

export interface AddWishlistItemResult {
  product_id: string;
  added: boolean;
}

export interface RemoveWishlistItemResult {
  removed_product_id: string;
  removed: boolean;
}
