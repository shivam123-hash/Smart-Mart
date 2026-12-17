import { setAccessToken, setApiBaseUrl } from '../../../shared/api/apiClient';
import { formatPaiseToRupees, getCategoryImage, homeApi, mapMarketProductToCard } from './homeApi';

function mockJsonResponse(status: number, body?: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: () => 'application/json',
    },
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

describe('homeApi', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    setApiBaseUrl('http://49.13.70.253:9988/api/v1');
    setAccessToken('test-token');
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('formats paise to rupees and maps market products to cards', () => {
    expect(formatPaiseToRupees(1200)).toBe('₹12');
    expect(formatPaiseToRupees(4250)).toBe('₹42.50');

    const card = mapMarketProductToCard({
      id: 'p1',
      name: 'Fresh Milk',
      slug: 'fresh-milk',
      brand: 'Amul',
      images: ['https://example.com/milk.png'],
      unit: 'L',
      unitValue: 1,
      mrp: 6500,
      price: 6000,
      discountPct: 8,
      categoryId: 'c1',
      aisleKey: 'dairy',
      inStock: true,
      availableQty: 10,
      ratingAvg: 4.5,
      ratingCount: 12,
    });

    expect(card).toMatchObject({
      id: 'p1',
      name: 'Fresh Milk',
      size: '1 L',
      price: '₹60',
      originalPrice: '₹65',
      image: 'https://example.com/milk.png',
      images: ['https://example.com/milk.png'],
      aisleKey: 'dairy',
      discountPct: 8,
      inStock: true,
      availableQty: 10,
    });

    const relativeCard = mapMarketProductToCard({
      id: 'p2',
      name: 'Fresh Apples',
      slug: 'fresh-apples',
      brand: null,
      images: ['/products/apple.jpg'],
      unit: 'kg',
      unitValue: 1,
      mrp: 15000,
      price: 12000,
      discountPct: 20,
      categoryId: 'c1',
      aisleKey: 'produce',
      inStock: true,
      availableQty: 5,
      ratingAvg: 4.8,
      ratingCount: 3,
    });

    expect(relativeCard.image).toBe('http://49.13.70.253:9989/products/apple.jpg');
    expect(relativeCard.images).toEqual(['http://49.13.70.253:9989/products/apple.jpg']);

    expect(getCategoryImage('dairy', 'dairy-and-eggs', null)).toBe(
      'http://49.13.70.253:9989/products/milk.jpg',
    );
    expect(getCategoryImage(null, 'staples-and-grains', null)).toBe(
      'http://49.13.70.253:9989/products/atta.jpg',
    );
  });

  it('fetches stores, market products, and categories', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          data: [{ id: 's1', storeName: 'Green Basket' }],
          meta: { total: 1, page: 1, limit: 10, pages: 1 },
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          data: [{ id: 'p1', name: 'Apples' }],
          meta: { total: 1, page: 1, limit: 12, pages: 1 },
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, [{ aisleKey: 'produce', categories: [], productCount: 5 }]),
      );
    globalThis.fetch = fetchMock;

    const stores = await homeApi.getStores(10);
    const products = await homeApi.getMarketProducts(12);
    const categories = await homeApi.getStoreCategories('s1');

    expect(stores.data[0].id).toBe('s1');
    expect(stores.meta.pages).toBe(1);
    expect(products.data[0].name).toBe('Apples');
    expect(categories[0].aisleKey).toBe('produce');
  });

  it('searches products with query and aisleKey parameters', async () => {
    const fetchMock = jest.fn().mockResolvedValueOnce(
      mockJsonResponse(200, {
        data: [
          {
            id: 'p1',
            name: 'Fresh Apples',
            slug: 'fresh-apples',
            brand: null,
            images: [],
            unit: 'kg',
            unitValue: 1,
            mrp: 15000,
            price: 12000,
            discountPct: 20,
            categoryId: 'c1',
            aisleKey: 'fruits',
            inStock: true,
            availableQty: 10,
            ratingAvg: 4.5,
            ratingCount: 3,
          },
        ],
        meta: { total: 1, page: 1, limit: 20, pages: 1 },
      }),
    );
    globalThis.fetch = fetchMock;

    const res = await homeApi.searchProducts({ q: 'apple', aisleKey: 'Fruits', limit: 20 });
    expect(res.data).toHaveLength(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://49.13.70.253:9988/api/v1/products?q=apple&aisleKey=fruits&limit=20',
    );
  });

  it('fetches popular search terms from GET /search/popular', async () => {
    const fetchMock = jest.fn().mockResolvedValueOnce(
      mockJsonResponse(200, {
        windowDays: 7,
        terms: [
          { term: 'milk', count: 42 },
          { term: 'apples', count: 31 },
        ],
      }),
    );
    globalThis.fetch = fetchMock;

    const popular = await homeApi.getPopularSearches();
    expect(popular.windowDays).toBe(7);
    expect(popular.terms.map((t) => t.term)).toEqual(['milk', 'apples']);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://49.13.70.253:9988/api/v1/search/popular',
    );
  });

  it('fetches store products, public coupons, public settings, and filter params', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          data: [{ id: 'p2', name: 'Store Tomato', price: 3000 }],
          meta: { total: 1, page: 1, limit: 20, pages: 1 },
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          data: [
            {
              code: 'SAVE10',
              type: 'flat',
              value: 1000,
              minOrder: 19900,
              maxDiscount: null,
              description: 'Save ₹10',
              validTo: '2026-12-31T00:00:00Z',
              scope: 'platform',
            },
          ],
          meta: { total: 1, page: 1, limit: 20, pages: 1 },
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          platformName: 'SmartMartKart',
          supportEmail: 'support@smartmartkart.com',
          supportPhone: '1800123456',
          deliveryFeePaise: 2500,
          freeDeliveryThresholdPaise: 29900,
          serviceRadiusKm: 8,
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          data: [],
          meta: { total: 0, page: 1, limit: 20, pages: 0 },
        }),
      );
    globalThis.fetch = fetchMock;

    const storeProducts = await homeApi.getStoreProducts('s1', { inStockOnly: true, sort: 'price' });
    expect(storeProducts.data[0].id).toBe('p2');
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://49.13.70.253:9988/api/v1/stores/s1/products?inStockOnly=true&sort=price&limit=50',
    );

    const coupons = await homeApi.getPublicCoupons('s1');
    expect(coupons.data[0].code).toBe('SAVE10');

    const settings = await homeApi.getPublicSettings();
    expect(settings.freeDeliveryThresholdPaise).toBe(29900);

    await homeApi.searchProducts({
      q: 'milk',
      minPrice: 1000,
      maxPrice: 5000,
      inStockOnly: true,
      sort: '-price',
      lat: 12.97,
      lng: 77.59,
    });
    expect(fetchMock.mock.calls[3][0]).toContain('minPrice=1000');
    expect(fetchMock.mock.calls[3][0]).toContain('maxPrice=5000');
    expect(fetchMock.mock.calls[3][0]).toContain('inStockOnly=true');
    expect(fetchMock.mock.calls[3][0]).toContain('sort=-price');
  });

  it('fetches public promotional banners with placement and vendorId', async () => {
    const fetchMock = jest.fn().mockResolvedValueOnce(
      mockJsonResponse(200, {
        data: [
          {
            id: 'ban-1',
            title: 'Fresh Arrivals',
            subtitle: 'Weekend deals',
            imageUrl: 'https://cdn.example.com/banner.jpg',
            ctaLabel: 'Explore',
            link: { type: 'store', value: 'v1', storeSlug: 'fresh-mart' },
            placement: 'home',
            vendorId: 'v1',
            validTo: null,
          },
        ],
        meta: { total: 1, page: 1, limit: 10, pages: 1 },
      }),
    );
    globalThis.fetch = fetchMock;

    const banners = await homeApi.getBanners({ placement: 'home', vendorId: 'v1', limit: 10 });
    expect(banners.data[0].id).toBe('ban-1');
    expect(banners.data[0].link.storeSlug).toBe('fresh-mart');
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://49.13.70.253:9988/api/v1/banners?placement=home&vendorId=v1&limit=10',
    );
  });
});
