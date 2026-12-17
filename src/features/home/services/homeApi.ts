import { apiClient, resolveMediaUrl } from '../../../shared/api/apiClient';

export interface PaginatedResponse<T> {
  data: T[];
  meta: {
    total: number;
    page: number;
    limit: number;
    pages: number;
  };
}

export interface StoreRow {
  id: string;
  slug: string;
  storeName: string;
  description: string | null;
  logoUrl: string | null;
  bannerUrl: string | null;
  city: string;
  location: { lat: number; lng: number };
  isOpen: boolean;
  rating: number;
  serviceRadiusKm: number;
  codEnabled: boolean;
  distanceKm: number | null;
}

export interface MarketProductRow {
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
  store?: {
    id: string;
    slug: string;
    storeName: string;
    distanceKm: number | null;
  };
}

export interface CategoryRow {
  id: string;
  name: string;
  slug: string;
  imageUrl: string | null;
  sortOrder: number;
  productCount: number;
}

export interface AisleGroup {
  aisleKey: string;
  categories: CategoryRow[];
  productCount: number;
}

export interface CustomerAddress {
  id: string;
  label?: string;
  line1: string;
  line2?: string | null;
  city: string;
  state?: string;
  pincode: string;
  location?: { lat: number; lng: number };
  phone?: string;
  isDefault?: boolean;
}

export interface CustomerOrderSummary {
  id: string;
  orderNo: string;
  status: string;
  placedAt?: string;
  itemCount?: number;
  grandTotal?: number;
  store?: { id: string; storeName: string; slug: string } | null;
  preview?: string[];
  items?: {
    productId: string;
    name: string;
    unit?: string;
    qty: number;
    price: number;
    image?: string;
  }[];
}

export function formatPaiseToRupees(paise: number): string {
  const rupees = paise / 100;
  return Number.isInteger(rupees) ? `₹${rupees}` : `₹${rupees.toFixed(2)}`;
}

const FALLBACK_PRODUCT_IMAGE = 'https://cdn-icons-png.flaticon.com/512/3194/3194591.png';

const AISLE_IMAGE_MAP: Record<string, string> = {
  fruits: '/products/apple.jpg',
  vegetables: '/products/tomato.jpg',
  dairy: '/products/milk.jpg',
  bakery: '/products/bread.jpg',
  beverages: '/products/juice.jpg',
  snacks: '/products/namkeen.jpg',
  staples: '/products/atta.jpg',
  frozen: '/products/icecream.jpg',
  electronics: '/products/bulb.jpg',
};

export function getCategoryImage(
  aisleKey?: string | null,
  slug?: string | null,
  imageUrl?: string | null,
): string {
  const direct = resolveMediaUrl(imageUrl);
  if (direct) {
    return direct;
  }
  const key = (aisleKey || '').toLowerCase();
  if (key && AISLE_IMAGE_MAP[key]) {
    return resolveMediaUrl(AISLE_IMAGE_MAP[key]) || FALLBACK_PRODUCT_IMAGE;
  }
  const normalizedSlug = (slug || '').toLowerCase();
  const matchedKey = Object.keys(AISLE_IMAGE_MAP).find((k) => normalizedSlug.includes(k));
  if (matchedKey) {
    return resolveMediaUrl(AISLE_IMAGE_MAP[matchedKey]) || FALLBACK_PRODUCT_IMAGE;
  }
  return resolveMediaUrl('/products/apple.jpg') || FALLBACK_PRODUCT_IMAGE;
}

export function mapMarketProductToCard(product: MarketProductRow) {
  const resolvedImages = (product.images ?? [])
    .map((img) => resolveMediaUrl(img))
    .filter((img): img is string => Boolean(img));

  return {
    id: product.id,
    name: product.name,
    size: `${product.unitValue} ${product.unit}`.trim(),
    price: formatPaiseToRupees(product.price),
    originalPrice: formatPaiseToRupees(product.mrp),
    image: resolvedImages[0] || FALLBACK_PRODUCT_IMAGE,
    images: resolvedImages.length > 0 ? resolvedImages : [FALLBACK_PRODUCT_IMAGE],
    aisleKey: product.aisleKey ?? undefined,
    discountPct: product.discountPct,
    inStock: product.inStock,
    availableQty: product.availableQty,
    store: product.store,
  };
}

export interface PopularSearchTerm {
  term: string;
  count: number;
}

export interface PopularSearchesResponse {
  windowDays: number;
  terms: PopularSearchTerm[];
}

export type BannerLinkType = 'store' | 'category' | 'product' | 'coupon' | 'url' | 'none';
export type BannerPlacement = 'home' | 'cart' | 'store';

export interface PublicBanner {
  id: string;
  title: string;
  subtitle: string | null;
  imageUrl: string;
  ctaLabel: string | null;
  link: {
    type: BannerLinkType;
    value: string | null;
    storeSlug?: string | null;
    aisleKey?: string | null;
  };
  placement: BannerPlacement;
  vendorId: string | null;
  validTo: string | null;
}

export interface PublicCoupon {
  code: string;
  type: 'flat' | 'percent';
  value: number;
  minOrder: number;
  maxDiscount: number | null;
  description: string | null;
  validTo: string;
  scope: 'platform' | 'store';
  vendorId: string | null;
}

export interface PublicSettings {
  platformName: string;
  supportEmail: string;
  supportPhone: string;
  deliveryFeePaise: number;
  freeDeliveryThresholdPaise: number;
  serviceRadiusKm: number;
}

export const homeApi = {
  getStores(
    limit = 10,
    coords?: { lat: number; lng: number } | null,
  ): Promise<PaginatedResponse<StoreRow>> {
    const qs = new URLSearchParams();
    qs.set('limit', String(limit));
    if (coords) {
      qs.set('lat', String(coords.lat));
      qs.set('lng', String(coords.lng));
    }
    return apiClient.get<PaginatedResponse<StoreRow>>(`/stores?${qs.toString()}`, {
      anonymous: true,
    });
  },

  getMarketProducts(
    limit = 12,
    aisleKey?: string,
    coords?: { lat: number; lng: number } | null,
  ): Promise<PaginatedResponse<MarketProductRow>> {
    const qs = new URLSearchParams();
    qs.set('limit', String(limit));
    if (aisleKey) qs.set('aisleKey', aisleKey);
    if (coords) {
      qs.set('lat', String(coords.lat));
      qs.set('lng', String(coords.lng));
    }
    return apiClient.get<PaginatedResponse<MarketProductRow>>(
      `/products?${qs.toString()}`,
      { anonymous: true },
    );
  },

  getStoreProducts(
    storeId: string,
    params: {
      q?: string;
      aisleKey?: string;
      category?: string;
      minPrice?: number;
      maxPrice?: number;
      inStockOnly?: boolean;
      sort?: string;
      page?: number;
      limit?: number;
    } = {},
  ): Promise<PaginatedResponse<MarketProductRow>> {
    const qs = new URLSearchParams();
    if (params.q?.trim()) qs.set('q', params.q.trim());
    if (params.aisleKey && params.aisleKey !== 'All') {
      qs.set('aisleKey', params.aisleKey.toLowerCase());
    }
    if (params.category) qs.set('category', params.category);
    if (params.minPrice !== undefined) qs.set('minPrice', String(params.minPrice));
    if (params.maxPrice !== undefined) qs.set('maxPrice', String(params.maxPrice));
    if (params.inStockOnly !== undefined) qs.set('inStockOnly', String(params.inStockOnly));
    if (params.sort) qs.set('sort', params.sort);
    if (params.page) qs.set('page', String(params.page));
    qs.set('limit', String(params.limit ?? 50));
    return apiClient.get<PaginatedResponse<MarketProductRow>>(
      `/stores/${encodeURIComponent(storeId)}/products?${qs.toString()}`,
      { anonymous: true },
    );
  },

  searchProducts(params: {
    q?: string;
    aisleKey?: string;
    minPrice?: number;
    maxPrice?: number;
    inStockOnly?: boolean;
    sort?: string;
    lat?: number;
    lng?: number;
    page?: number;
    limit?: number;
  }): Promise<PaginatedResponse<MarketProductRow>> {
    const qs = new URLSearchParams();
    if (params.q && params.q.trim().length > 0) qs.set('q', params.q.trim());
    if (params.aisleKey && params.aisleKey !== 'All') {
      qs.set('aisleKey', params.aisleKey.toLowerCase());
    }
    if (params.minPrice !== undefined) qs.set('minPrice', String(params.minPrice));
    if (params.maxPrice !== undefined) qs.set('maxPrice', String(params.maxPrice));
    if (params.inStockOnly !== undefined) qs.set('inStockOnly', String(params.inStockOnly));
    if (params.sort) qs.set('sort', params.sort);
    if (params.lat !== undefined && params.lng !== undefined) {
      qs.set('lat', String(params.lat));
      qs.set('lng', String(params.lng));
    }
    if (params.page) qs.set('page', String(params.page));
    qs.set('limit', String(params.limit ?? 50));
    return apiClient.get<PaginatedResponse<MarketProductRow>>(
      `/products?${qs.toString()}`,
      { anonymous: true },
    );
  },

  getPublicCoupons(vendorId?: string): Promise<PaginatedResponse<PublicCoupon>> {
    const qs = new URLSearchParams();
    if (vendorId) qs.set('vendorId', vendorId);
    qs.set('limit', '20');
    return apiClient.get<PaginatedResponse<PublicCoupon>>(
      `/coupons?${qs.toString()}`,
      { anonymous: true },
    );
  },

  getBanners(params?: {
    placement?: BannerPlacement;
    vendorId?: string;
    limit?: number;
  }): Promise<PaginatedResponse<PublicBanner>> {
    const qs = new URLSearchParams();
    if (params?.placement) qs.set('placement', params.placement);
    if (params?.vendorId) qs.set('vendorId', params.vendorId);
    if (params?.limit) qs.set('limit', String(params.limit));
    const query = qs.toString();
    return apiClient.get<PaginatedResponse<PublicBanner>>(
      `/banners${query ? `?${query}` : ''}`,
      { anonymous: true },
    );
  },

  getPublicSettings(): Promise<PublicSettings> {
    return apiClient.get<PublicSettings>('/settings/public', { anonymous: true });
  },

  getStoreCategories(storeId: string): Promise<AisleGroup[]> {
    return apiClient.get<AisleGroup[]>(`/stores/${storeId}/categories`, {
      anonymous: true,
    });
  },

  getAddresses(): Promise<CustomerAddress[]> {
    return apiClient.get<CustomerAddress[]>('/addresses');
  },

  getRecentOrders(limit = 5): Promise<PaginatedResponse<CustomerOrderSummary>> {
    return apiClient.get<PaginatedResponse<CustomerOrderSummary>>(`/orders?limit=${limit}`);
  },

  getPopularSearches(): Promise<PopularSearchesResponse> {
    return apiClient.get<PopularSearchesResponse>('/search/popular', {
      anonymous: true,
    });
  },
};