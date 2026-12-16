import { ApiError, apiClient, resolveMediaUrl } from '../../../shared/api/apiClient';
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

export interface ProductReview {
  id: string;
  name: string;
  date: string;
  rating: number;
  text: string;
  images: string[];
}

export function mapReviewRow(r: ProductReviewRow): ProductReview {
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

export interface MyProductReviewState {
  canReview: boolean;
  reason: 'NOT_PURCHASED' | null;
  review: ProductReviewRow | null;
}

const FALLBACK_IMAGE = 'https://cdn-icons-png.flaticon.com/512/3194/3194591.png';
let storeReviewsRouteUnavailable = false;

export function resetStoreReviewsRouteProbe(): void {
  storeReviewsRouteUnavailable = false;
}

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

  async getStoreReviews(storeId: string, limit = 10): Promise<ProductReviewsPageResponse> {
    if (!storeReviewsRouteUnavailable) {
      try {
        return await apiClient.get<ProductReviewsPageResponse>(
          `/stores/${encodeURIComponent(storeId)}/reviews?limit=${limit}`,
          { anonymous: true, silentStatuses: [404] },
        );
      } catch (error) {
        // Live server may not have GET /stores/:id/reviews deployed yet (404); aggregate from the store's products instead.
        if (!(error instanceof ApiError) || error.status !== 404) {
          throw error;
        }
        if (/cannot get /i.test(error.message)) {
          storeReviewsRouteUnavailable = true;
        }
      }
    }

    const productsPage = await apiClient
        .get<{ data: MarketProductRow[] }>(
          `/stores/${encodeURIComponent(storeId)}/products?limit=6`,
          { anonymous: true },
        )
        .catch(() => ({ data: [] as MarketProductRow[] }));

      const productIds = (productsPage.data || []).map((p) => p.id).filter(Boolean);
      if (productIds.length === 0) {
        return {
          data: [],
          meta: { total: 0, page: 1, limit, pages: 0 },
          summary: { average: 0, count: 0 },
        };
      }

      const reviewPages = await Promise.allSettled(
        productIds.map((pid) => productDetailApi.getProductReviews(pid, 5)),
      );

      const allReviews: ProductReviewRow[] = [];
      let weightedSum = 0;
      let totalCount = 0;
      for (const res of reviewPages) {
        if (res.status !== 'fulfilled') continue;
        allReviews.push(...(res.value.data || []));
        if (res.value.summary?.count) {
          weightedSum += res.value.summary.average * res.value.summary.count;
          totalCount += res.value.summary.count;
        }
      }

      allReviews.sort((a, b) => {
        const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return tb - ta;
      });

      const sliced = allReviews.slice(0, limit);
      const count = totalCount || allReviews.length;
      const average =
        count > 0
          ? Number(
              (
                (weightedSum || allReviews.reduce((acc, r) => acc + r.rating, 0)) /
                count
              ).toFixed(1),
            )
          : 0;

      return {
        data: sliced,
        meta: {
          total: allReviews.length,
          page: 1,
          limit,
          pages: allReviews.length > 0 ? Math.ceil(allReviews.length / limit) : 0,
        },
        summary: { average, count },
      };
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

  getMyReview(productId: string): Promise<MyProductReviewState> {
    return apiClient.get<MyProductReviewState>(
      `/products/${encodeURIComponent(productId)}/reviews/mine`,
    );
  },

  createReview(
    productId: string,
    payload: { rating: number; comment?: string | null },
  ): Promise<ProductReviewRow> {
    const body: { rating: number; comment?: string | null } = { rating: payload.rating };
    if (payload.comment !== undefined) {
      body.comment = payload.comment;
    }
    return apiClient.post<ProductReviewRow>(
      `/products/${encodeURIComponent(productId)}/reviews`,
      body,
    );
  },

  updateMyReview(
    productId: string,
    payload: { rating?: number; comment?: string | null },
  ): Promise<ProductReviewRow> {
    const body: { rating?: number; comment?: string | null } = {};
    if (payload.rating !== undefined) {
      body.rating = payload.rating;
    }
    if (payload.comment !== undefined) {
      body.comment = payload.comment;
    }
    return apiClient.patch<ProductReviewRow>(
      `/products/${encodeURIComponent(productId)}/reviews/mine`,
      body,
    );
  },
};
