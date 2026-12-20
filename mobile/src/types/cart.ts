export const MAX_CART_ITEM_QUANTITY = 100;

export interface CartSelectedOption {
  option_name: string;
  value: string;
}

export interface CustomerCartItem {
  id: string;
  product_variant_id: string;
  product_id: string | null;
  product_name: string | null;
  product_slug: string | null;
  category_id: string | null;
  category_name: string | null;
  artisan_profile_id: string | null;
  artisan_name: string | null;
  artisan_is_accepting_orders: boolean | null;
  variant_title: string | null;
  selected_options: CartSelectedOption[];
  primary_image_url: string | null;
  quantity: number;
  unit_price_etb: number | null;
  line_total_etb: number | null;
  stock_quantity: number | null;
  is_variant_available: boolean;
  is_purchasable: boolean;
  unavailable_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface CustomerCartView {
  id: string | null;
  status: 'active';
  currency: 'ETB';
  items: CustomerCartItem[];
  total_quantity: number;
  available_item_count: number;
  unavailable_item_count: number;
  subtotal_etb: number;
  has_unavailable_items: boolean;
}

export interface AddCartItemInput {
  product_variant_id: string;
  quantity: number;
}

export interface UpdateCartItemInput {
  quantity: number;
}

export interface AddCartItemData {
  item_id: string;
  cart: CustomerCartView;
}

export interface RemoveCartItemData {
  deleted_item_id: string;
  cart: CustomerCartView;
}

export interface ClearCartData {
  cleared: true;
  cart: CustomerCartView;
}
