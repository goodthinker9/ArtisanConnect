import { Pagination } from '@/types/artisan';

export type { Pagination };

export type ProductStatus =
  | 'draft'
  | 'pending'
  | 'published'
  | 'rejected'
  | 'archived';

export interface ProductCategory {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  icon_name: string | null;
  display_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ProductCategorySummary {
  id: string;
  name: string;
  slug: string;
}

export interface ArtisanProductVariant {
  id: string;
  title: string;
  price_etb: number;
  stock_quantity: number;
  is_default: boolean;
  is_available: boolean;
}

export interface ArtisanProductImage {
  id: string;
  image_url: string;
  alt_text: string;
  mime_type: string | null;
  file_size_bytes: number | null;
  display_order: number;
  is_primary: boolean;
  created_at: string;
}

export interface UploadProductImageFile {
  uri: string;
  name: string;
  size?: number | null;
  mimeType: string;
}

export interface UploadProductImageMetadata {
  alt_text?: string;
  is_primary?: boolean;
}

export interface ArtisanProductImageMutationData {
  image: ArtisanProductImage;
  images: ArtisanProductImage[];
}

export interface DeleteArtisanProductImageData {
  deleted_image_id: string;
  promoted_primary_image_id: string | null;
  images: ArtisanProductImage[];
}

export interface ArtisanProduct {
  id: string;
  artisan_profile_id: string;
  category_id: string;
  name: string;
  slug: string;
  description: string;
  base_price_etb: number;
  materials: string[];
  craftsmanship: string | null;
  origin_region: string;
  specifications: string[];
  is_handmade: boolean;
  status: ProductStatus;
  rejection_reason: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  category: ProductCategorySummary;
  default_variant: ArtisanProductVariant | null;
  images: ArtisanProductImage[];
}

export interface CreateArtisanProductInput {
  category_id: string;
  name: string;
  description: string;
  base_price_etb: number;
  materials?: string[];
  craftsmanship?: string | null;
  origin_region: string;
  specifications?: string[];
  is_handmade?: boolean;
  stock_quantity?: number;
}

export interface UpdateArtisanProductInput {
  category_id?: string;
  name?: string;
  description?: string;
  base_price_etb?: number;
  materials?: string[];
  craftsmanship?: string | null;
  origin_region?: string;
  specifications?: string[];
  is_handmade?: boolean;
  stock_quantity?: number;
}

export interface UpdateArtisanProductStockInput {
  stock_quantity: number;
}

export interface ArtisanProductStockData {
  product: ArtisanProduct;
  variant: ArtisanProductVariant | null;
}

export interface CategoryListData {
  categories: ProductCategory[];
  pagination: Pagination;
}

export interface ArtisanProductListData {
  products: ArtisanProduct[];
  pagination: Pagination;
}

// =========================================================
// Public Product Catalog Types (Customer Browsing)
// =========================================================

export type PublicProductSort = 'newest' | 'price_asc' | 'price_desc' | 'newest_images_first';

export interface PublicProductCategory {
  id: string;
  name: string;
  slug: string;
}

export interface PublicProductArtisanSummary {
  id: string;
  business_name: string;
  slug: string;
  region: string;
  city: string;
  profile_image_url: string | null;
  is_accepting_orders: boolean;
}

export interface PublicProductArtisanDetail extends PublicProductArtisanSummary {
  craft_specialty: string;
  bio: string | null;
}

export interface PublicProductPrimaryImage {
  id: string;
  image_url: string;
  alt_text: string;
}

export interface PublicProductImage extends PublicProductPrimaryImage {
  display_order: number;
  is_primary: boolean;
}

export interface PublicProductOptionValue {
  id: string;
  value: string;
  display_order: number;
}

export interface PublicProductOption {
  id: string;
  name: string;
  is_required: boolean;
  display_order: number;
  values: PublicProductOptionValue[];
}

export interface PublicProductVariant {
  id: string;
  title: string;
  price_etb: number;
  stock_quantity: number;
  is_default: boolean;
  is_available: boolean;
}

export interface PublicProductDetailVariant extends PublicProductVariant {
  option_value_ids: string[];
}

export interface PublicProductSummary {
  id: string;
  name: string;
  slug: string;
  base_price_etb: number;
  origin_region: string;
  is_handmade: boolean;
  published_at: string | null;
  category: PublicProductCategory;
  artisan: PublicProductArtisanSummary;
  primary_image: PublicProductPrimaryImage | null;
  images: PublicProductImage[];
  default_variant: PublicProductVariant | null;
  in_stock: boolean;
}

export interface PublicProductDetail {
  id: string;
  name: string;
  slug: string;
  description: string;
  base_price_etb: number;
  materials: unknown[];
  craftsmanship: string | null;
  origin_region: string;
  specifications: unknown[];
  is_handmade: boolean;
  published_at: string | null;
  created_at: string;
  category: PublicProductCategory;
  artisan: PublicProductArtisanDetail;
  images: PublicProductImage[];
  options: PublicProductOption[];
  variants: PublicProductDetailVariant[];
  default_variant: PublicProductDetailVariant | null;
}

export interface PublicProductQueryParams {
  page?: number;
  limit?: number;
  search?: string;
  category_id?: string;
  artisan_profile_id?: string;
  min_price?: number;
  max_price?: number;
  sort?: PublicProductSort;
}

export interface PublicProductListData {
  products: PublicProductSummary[];
  pagination: Pagination;
}

export interface PublicProductDetailData {
  product: PublicProductDetail;
}

// Clean aliases matching customer catalog naming conventions
export type Category = ProductCategory;
export type Product = PublicProductSummary;
export type ProductImage = PublicProductImage;
export type ProductVariant = PublicProductDetailVariant;
export type ProductOption = PublicProductOption;
export type ProductOptionValue = PublicProductOptionValue;
export type ProductQueryParams = PublicProductQueryParams;
export type ProductListResponse = PublicProductListData;
export type ProductDetailResponse = PublicProductDetailData;
