import { apiClient, resolveMediaUrl } from '../../../shared/api/apiClient';
import {
  formatPaiseToRupees,
  homeApi,
  mapMarketProductToCard,
  MarketProductRow,
} from '../../home/services/homeApi';

export interface ProductDetailResponse {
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
  description: string | null;
  sku: string;
  category: {
    id: string;
    name: string;
    slug: string;
    aisleKey: string;
  } | null;
  store: {
    id: string;
    slug: string;
    storeName: string;
    isOpen: boolean;
    rating: number;
  };
}

export interface ProductReviewRow {
  id: string;
  rating: number;
  comment?: string | null;
  title?: string | null;
  authorName?: string;
  customerName?: string;
  author?: { name?: string };
  createdAt?: string;
  editedAt?: string | null;
  verifiedPurchase?: boolean;
  images?: string[];
}

export function mapReviewRow(r: ProductReviewRow) {
  return {
    id: r.id,
    name: r.authorName || r.customerName || r.author?.name || 'Verified Buyer',
    rating: r.rating,
    date: r.createdAt ? new Date(r.createdAt).toLocaleDateString() : 'Recently',
    text: r.comment || r.title || '',
    images: (r.images ?? [])
      .map((img) => resolveMediaUrl(img))
      .filter((img): img is string => Boolean(img)),
  };
}

export interface ProductReviewsPageResponse {
  data: ProductReviewRow[];
  meta: {
    total: number;
    page: number;
    limit: number;
    pages: number;
  };
  summary: {
    average: number;
    count: number;
  };
}

export interface WishlistRow {
  id?: string;
  productId: string;
  available?: boolean;
}

const FALLBACK_IMAGE = 'https://cdn-icons-png.flaticon.com/512/3194/3194591.png';

export function resolveProductImages(images?: string[], fallback?: string): string[] {
  const resolved = (images ?? [])
    .map((uri) => resolveMediaUrl(uri))
    .filter((uri): uri is string => Boolean(uri));
  if (resolved.length > 0) {
    return resolved;
  }
  const single = resolveMediaUrl(fallback);
  return [single || FALLBACK_IMAGE];
}

export function mapDetailToCard(detail: ProductDetailResponse) {
  const images = resolveProductImages(detail.images);
  return {
    id: detail.id,
    name: detail.name,
    slug: detail.slug,
    brand: detail.brand ?? undefined,
    sku: detail.sku,
    size: `${detail.unitValue} ${detail.unit}`.trim(),
    price: formatPaiseToRupees(detail.price),
    originalPrice: formatPaiseToRupees(detail.mrp),
    image: images[0],
    images,
    description: detail.description ?? undefined,
    discountPct: detail.discountPct,
    inStock: detail.inStock,
    availableQty: detail.availableQty,
    ratingAvg: detail.ratingAvg,
    ratingCount: detail.ratingCount,
    category: detail.category ?? undefined,
    aisleKey: detail.category?.aisleKey ?? detail.aisleKey ?? undefined,
    store: detail.store,
  };
}

export const productDetailApi = {
  getProductById(productId: string): Promise<ProductDetailResponse> {
    return apiClient.get<ProductDetailResponse>(`/products/${encodeURIComponent(productId)}`, {
      anonymous: true,
    });
  },

  getProductReviews(productId: string, limit = 10): Promise<ProductReviewsPageResponse> {
    return apiClient.get<ProductReviewsPageResponse>(
      `/products/${encodeURIComponent(productId)}/reviews?limit=${limit}`,
      { anonymous: true },
    );
  },

  getStoreReviews(storeId: string, limit = 10): Promise<ProductReviewsPageResponse> {
    return apiClient.get<ProductReviewsPageResponse>(
      `/stores/${encodeURIComponent(storeId)}/reviews?limit=${limit}`,
      { anonymous: true },
    );
  },

  async getSimilarProducts(aisleKey: string, excludeId: string) {
    const res = await homeApi.getMarketProducts(8, aisleKey);
    return res.data
      .filter((p: MarketProductRow) => p.id !== excludeId)
      .slice(0, 4)
      .map(mapMarketProductToCard);
  },

  getWishlist(): Promise<WishlistRow[]> {
    return apiClient.get<WishlistRow[]>('/wishlist');
  },

  addToWishlist(productId: string): Promise<unknown> {
    return apiClient.post(`/wishlist/${encodeURIComponent(productId)}`);
  },

  removeFromWishlist(productId: string): Promise<unknown> {
    return apiClient.delete(`/wishlist/${encodeURIComponent(productId)}`);
  },
};
