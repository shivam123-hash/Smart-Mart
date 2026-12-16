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
});
