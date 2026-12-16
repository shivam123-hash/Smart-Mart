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

export const homeApi = {
  getStores(limit = 10): Promise<PaginatedResponse<StoreRow>> {
    return apiClient.get<PaginatedResponse<StoreRow>>(`/stores?limit=${limit}`, {
      anonymous: true,
    });
  },

  getMarketProducts(limit = 12, aisleKey?: string): Promise<PaginatedResponse<MarketProductRow>> {
    const query = aisleKey
      ? `/products?limit=${limit}&aisleKey=${encodeURIComponent(aisleKey)}`
      : `/products?limit=${limit}`;
    return apiClient.get<PaginatedResponse<MarketProductRow>>(query, {
      anonymous: true,
    });
  },

  searchProducts(params: {
    q?: string;
    aisleKey?: string;
    page?: number;
    limit?: number;
  }): Promise<PaginatedResponse<MarketProductRow>> {
    const qs = new URLSearchParams();
    if (params.q && params.q.trim().length > 0) qs.set('q', params.q.trim());
    if (params.aisleKey && params.aisleKey !== 'All') {
      qs.set('aisleKey', params.aisleKey.toLowerCase());
    }
    if (params.page) qs.set('page', String(params.page));
    qs.set('limit', String(params.limit ?? 50));
    return apiClient.get<PaginatedResponse<MarketProductRow>>(
      `/products?${qs.toString()}`,
      { anonymous: true },
    );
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