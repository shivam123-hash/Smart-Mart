import { apiClient, resolveMediaUrl } from '../../../shared/api/apiClient';
import { formatPaiseToRupees } from '../../home/services/homeApi';

export type WishlistUnavailableReason = 'deleted' | 'inactive' | 'store_unavailable';

export interface WishlistProductRow {
  id: string;
  name: string;
  slug: string;
  brand: string | null;
  images: string[];
  unit: string;
  unitValue: number;
  mrp: number;
  price: number;
  discountPct: number;
  categoryId: string;
  aisleKey: string | null;
  inStock: boolean;
  availableQty: number;
  ratingAvg: number;
  ratingCount: number;
  isActive: boolean;
}

export interface WishlistRow {
  productId: string;
  addedAt: string;
  available: boolean;
  unavailableReason: WishlistUnavailableReason | null;
  name: string;
  image: string | null;
  product: WishlistProductRow | null;
  store: {
    id: string;
    slug: string;
    storeName: string;
    isOpen: boolean;
  } | null;
}

export interface WishlistToggleResult {
  productId: string;
  saved: boolean;
}

export interface WishlistCardItem {
  id: string;
  name: string;
  size: string;
  price: string;
  originalPrice: string;
  image: string;
  images?: string[];
  available?: boolean;
  unavailableReason?: WishlistUnavailableReason | null;
  inStock?: boolean;
  availableQty?: number;
  store?: WishlistRow['store'];
}

const FALLBACK_IMAGE = 'https://cdn-icons-png.flaticon.com/512/3194/3194591.png';

export function mapWishlistRowToCard(row: WishlistRow): WishlistCardItem {
  const prod = row.product;
  const resolvedImages = (prod?.images ?? [])
    .map((uri) => resolveMediaUrl(uri))
    .filter((uri): uri is string => Boolean(uri));
  const fallbackUri = resolveMediaUrl(row.image) || FALLBACK_IMAGE;
  const primaryImage = resolvedImages[0] || fallbackUri;

  return {
    id: row.productId,
    name: row.name || prod?.name || 'Product',
    size: prod ? `${prod.unitValue} ${prod.unit}`.trim() : '',
    price: prod ? formatPaiseToRupees(prod.price) : '₹0',
    originalPrice: prod ? formatPaiseToRupees(prod.mrp) : '₹0',
    image: primaryImage,
    images: resolvedImages.length > 0 ? resolvedImages : [primaryImage],
    available: row.available,
    unavailableReason: row.unavailableReason,
    inStock: prod?.inStock ?? false,
    availableQty: prod?.availableQty ?? 0,
    store: row.store,
  };
}

export const wishlistApi = {
  getWishlist(): Promise<WishlistRow[]> {
    return apiClient.get<WishlistRow[]>('/wishlist');
  },

  addFavorite(productId: string): Promise<WishlistToggleResult> {
    return apiClient.post<WishlistToggleResult>(`/wishlist/${encodeURIComponent(productId)}`);
  },

  removeFavorite(productId: string): Promise<WishlistToggleResult> {
    return apiClient.delete<WishlistToggleResult>(`/wishlist/${encodeURIComponent(productId)}`);
  },
};
