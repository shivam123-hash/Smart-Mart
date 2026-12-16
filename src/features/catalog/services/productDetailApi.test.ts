import { setAccessToken, setApiBaseUrl, setWebBaseUrl } from '../../../shared/api/apiClient';
import {
  mapDetailToCard,
  mapReviewRow,
  productDetailApi,
  resetStoreReviewsRouteProbe,
  resolveProductImages,
} from './productDetailApi';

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

describe('productDetailApi', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    setApiBaseUrl('http://49.13.70.253:9988/api/v1');
    setWebBaseUrl('http://49.13.70.253:9989');
    setAccessToken('customer-token');
    resetStoreReviewsRouteProbe();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('resolves product image arrays and maps product detail to card format', () => {
    expect(resolveProductImages(['/products/apple.jpg', '/products/mango.jpg'])).toEqual([
      'http://49.13.70.253:9989/products/apple.jpg',
      'http://49.13.70.253:9989/products/mango.jpg',
    ]);

    const mapped = mapDetailToCard({
      id: 'prod-1',
      name: 'Kashmiri Apple',
      slug: 'kashmiri-apple',
      brand: null,
      images: ['/products/apple.jpg'],
      unit: 'kg',
      unitValue: 1,
      mrp: 21900,
      price: 18900,
      discountPct: 14,
      categoryId: 'cat-1',
      aisleKey: 'fruits',
      inStock: true,
      availableQty: 20,
      ratingAvg: 4.7,
      ratingCount: 18,
      description: 'Crisp apples from Kashmir',
      sku: 'APL-1KG',
      category: { id: 'cat-1', name: 'Fresh Fruits', slug: 'fresh-fruits', aisleKey: 'fruits' },
      store: {
        id: 'store-1',
        slug: 'green-basket',
        storeName: 'Green Basket Kirana',
        isOpen: true,
        rating: 4.9,
      },
    });

    expect(mapped.price).toBe('₹189');
    expect(mapped.originalPrice).toBe('₹219');
    expect(mapped.discountPct).toBe(14);
    expect(mapped.image).toBe('http://49.13.70.253:9989/products/apple.jpg');
    expect(mapped.store.storeName).toBe('Green Basket Kirana');
  });

  it('fetches product detail, reviews, similar products, and toggles wishlist', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        mockJsonResponse(200, { id: 'prod-1', name: 'Apple', images: ['/products/apple.jpg'] }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          data: [{ id: 'r1', rating: 5, comment: 'Fresh!' }],
          meta: { total: 1, page: 1, limit: 10, pages: 1 },
          summary: { average: 5, count: 1 },
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          data: [
            { id: 'prod-1', name: 'Apple', images: ['/products/apple.jpg'], unit: 'kg', unitValue: 1, mrp: 20000, price: 18000 },
            { id: 'prod-2', name: 'Mango', images: ['/products/mango.jpg'], unit: 'kg', unitValue: 1, mrp: 40000, price: 35000 },
          ],
          meta: { total: 2, page: 1, limit: 8, pages: 1 },
        }),
      )
      .mockResolvedValueOnce(mockJsonResponse(200, [{ productId: 'prod-1' }]))
      .mockResolvedValueOnce(mockJsonResponse(201, { added: true }))
      .mockResolvedValueOnce(mockJsonResponse(200, { removed: true }));

    globalThis.fetch = fetchMock;

    const detail = await productDetailApi.getProductById('prod-1');
    expect(detail.id).toBe('prod-1');

    const reviews = await productDetailApi.getProductReviews('prod-1');
    expect(reviews.summary.average).toBe(5);
    expect(
      mapReviewRow({
        id: 'r1',
        rating: 5,
        comment: 'Fresh!',
        authorName: 'Asha K.',
        createdAt: '2026-12-01T10:00:00.000Z',
        verifiedPurchase: true,
      }),
    ).toMatchObject({
      id: 'r1',
      name: 'Asha K.',
      rating: 5,
      text: 'Fresh!',
      images: [],
    });

    const similar = await productDetailApi.getSimilarProducts('fruits', 'prod-1');
    expect(similar).toHaveLength(1);
    expect(similar[0].id).toBe('prod-2');

    const wishlist = await productDetailApi.getWishlist();
    expect(wishlist[0].productId).toBe('prod-1');

    await productDetailApi.addToWishlist('prod-2');
    await productDetailApi.removeFromWishlist('prod-2');
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it('fetches store reviews from the store review endpoint', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      mockJsonResponse(200, {
        data: [{ id: 'review-1', rating: 4, authorName: 'Asha K.' }],
        meta: { total: 1, page: 1, limit: 10, pages: 1 },
        summary: { average: 4, count: 1 },
      }),
    );
    globalThis.fetch = fetchMock;

    const page = await productDetailApi.getStoreReviews('store-1');

    expect(page.summary).toEqual({ average: 4, count: 1 });
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://49.13.70.253:9988/api/v1/stores/store-1/reviews?limit=10',
    );
  });

  it('checks my review eligibility, creates a review, and updates it', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          canReview: true,
          reason: null,
          review: null,
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(201, { id: 'rev-1', rating: 5, comment: 'Crisp apples!' }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, { id: 'rev-1', rating: 4, comment: 'Good quality' }),
      );
    globalThis.fetch = fetchMock;

    const state = await productDetailApi.getMyReview('prod-1');
    expect(state.canReview).toBe(true);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://49.13.70.253:9988/api/v1/products/prod-1/reviews/mine',
    );

    const created = await productDetailApi.createReview('prod-1', {
      rating: 5,
      comment: 'Crisp apples!',
    });
    expect(created.rating).toBe(5);
    expect(fetchMock.mock.calls[1][1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ rating: 5, comment: 'Crisp apples!' }),
    });

    const updated = await productDetailApi.updateMyReview('prod-1', {
      rating: 4,
      comment: 'Good quality',
    });
    expect(updated.rating).toBe(4);
    expect(fetchMock.mock.calls[2][1]).toMatchObject({
      method: 'PATCH',
      body: JSON.stringify({ rating: 4, comment: 'Good quality' }),
    });
  });

  it('falls back to product reviews cleanly and skips repeated 404 probes when store reviews route is missing', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        mockJsonResponse(404, {
          status: 404,
          detail: 'Cannot GET /api/v1/stores/store-1/reviews?limit=10',
        }),
      )
      .mockResolvedValueOnce(mockJsonResponse(200, { data: [] }))
      .mockResolvedValueOnce(mockJsonResponse(200, { data: [] }));
    globalThis.fetch = fetchMock;

    const first = await productDetailApi.getStoreReviews('store-1', 10);
    expect(first.data).toEqual([]);

    const second = await productDetailApi.getStoreReviews('store-1', 50);
    expect(second.data).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
