import { setAccessToken, setApiBaseUrl, setWebBaseUrl } from '../../../shared/api/apiClient';
import { mapWishlistRowToCard, wishlistApi } from './wishlistApi';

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

describe('wishlistApi', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    setApiBaseUrl('http://49.13.70.253:9988/api/v1');
    setWebBaseUrl('http://49.13.70.253:9989');
    setAccessToken('customer-token');
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('maps WishlistRow to WishlistCardItem with resolved image and prices', () => {
    const card = mapWishlistRowToCard({
      productId: 'p1',
      addedAt: '2026-12-08T10:00:00.000Z',
      available: true,
      unavailableReason: null,
      name: 'Kashmiri Apple',
      image: '/products/apple.jpg',
      product: {
        id: 'p1',
        name: 'Kashmiri Apple',
        slug: 'kashmiri-apple',
        brand: null,
        images: ['/products/apple.jpg'],
        unit: 'kg',
        unitValue: 1,
        mrp: 21900,
        price: 18900,
        discountPct: 14,
        categoryId: 'c1',
        aisleKey: 'fruits',
        inStock: true,
        availableQty: 12,
        ratingAvg: 4.8,
        ratingCount: 5,
        isActive: true,
      },
      store: {
        id: 's1',
        slug: 'green-basket',
        storeName: 'Green Basket',
        isOpen: true,
      },
    });

    expect(card).toMatchObject({
      id: 'p1',
      name: 'Kashmiri Apple',
      size: '1 kg',
      price: '₹189',
      originalPrice: '₹219',
      image: 'http://49.13.70.253:9989/products/apple.jpg',
      available: true,
    });
  });

  it('fetches wishlist, adds favorite, and removes favorite', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        mockJsonResponse(200, [
          {
            productId: 'p1',
            addedAt: '2026-12-08T10:00:00.000Z',
            available: true,
            unavailableReason: null,
            name: 'Apple',
            image: '/products/apple.jpg',
            product: null,
            store: null,
          },
        ]),
      )
      .mockResolvedValueOnce(mockJsonResponse(200, { productId: 'p2', saved: true }))
      .mockResolvedValueOnce(mockJsonResponse(200, { productId: 'p2', saved: false }));

    globalThis.fetch = fetchMock;

    const list = await wishlistApi.getWishlist();
    expect(list).toHaveLength(1);
    expect(list[0].productId).toBe('p1');

    const added = await wishlistApi.addFavorite('p2');
    expect(added).toEqual({ productId: 'p2', saved: true });

    const removed = await wishlistApi.removeFavorite('p2');
    expect(removed).toEqual({ productId: 'p2', saved: false });
    expect(fetchMock.mock.calls[1][0]).toBe('http://49.13.70.253:9988/api/v1/wishlist/p2');
    expect(fetchMock.mock.calls[2][1]).toMatchObject({ method: 'DELETE' });
  });
});
