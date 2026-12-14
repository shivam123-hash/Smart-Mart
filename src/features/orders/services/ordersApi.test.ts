import { setAccessToken, setApiBaseUrl, setWebBaseUrl } from '../../../shared/api/apiClient';
import {
  formatOrderStatusLabel,
  getOrderStatusGroup,
  mapOrderSummaryToCard,
  ordersApi,
  resolveOrderItemImage,
} from './ordersApi';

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

describe('ordersApi', () => {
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

  it('maps OrderSummary and resolves order item images', () => {
    const card = mapOrderSummaryToCard({
      id: 'ord-mongo-1',
      orderNo: 'TK-1001',
      status: 'out_for_delivery',
      placedAt: '2026-12-09T09:00:00.000Z',
      itemCount: 3,
      grandTotal: 42500,
      payment: { method: 'online', status: 'paid' },
      store: { id: 's1', storeName: 'Green Basket', slug: 'green-basket' },
      preview: ['Apple', 'Milk'],
    });

    expect(card).toMatchObject({
      id: 'TK-1001',
      orderId: 'ord-mongo-1',
      status: 'On the way',
      statusColor: '#4A90E2',
      items: 3,
      total: '₹425',
      products: 'Apple, Milk',
    });

    expect(resolveOrderItemImage('/products/apple.jpg')).toBe(
      'http://49.13.70.253:9989/products/apple.jpg',
    );
    expect(getOrderStatusGroup('ready_for_pickup')).toBe('ongoing');
    expect(getOrderStatusGroup('processing')).toBe('ongoing');
    expect(formatOrderStatusLabel('rejected').label).toBe('Rejected');
    expect(formatOrderStatusLabel('unexpected_state').label).toBe('Status unavailable');
  });

  it('lists orders, fetches detail, tracks, previews reorder, rates, and cancels', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          data: [{ id: 'o1', orderNo: 'TK-1001', status: 'delivered', placedAt: '2026-12-09T08:00:00.000Z', itemCount: 2, grandTotal: 10000, payment: { method: 'cod', status: 'paid' }, store: null, preview: ['Milk'] }],
          meta: { total: 1, page: 1, limit: 20, pages: 1 },
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, { id: 'o1', orderNo: 'TK-1001', status: 'delivered', canCancel: false, items: [] }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          orderId: 'o1',
          orderNo: 'TK-1001',
          status: 'out_for_delivery',
          eta: { minutes: 12 },
          vendor: { id: 'v1', name: 'Green Basket', location: { lat: 28.61, lng: 77.2 } },
          drop: { location: { lat: 28.62, lng: 77.21 }, line1: '221B Baker St', city: 'Delhi', pincode: '110001' },
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, { orderId: 'o1', orderNo: 'TK-1001', store: null, lines: [], addableCount: 0 }),
      )
      .mockResolvedValueOnce(mockJsonResponse(201, { storeRating: 5 }))
      .mockResolvedValueOnce(mockJsonResponse(200, {
        orderId: 'o1',
        status: 'cancelled',
        payment: { method: 'cod', status: 'pending' },
        statusHistory: [],
        cancellation: { by: 'customer', reason: 'Ordered by mistake', at: '2026-12-09T08:30:00.000Z' },
      }));

    globalThis.fetch = fetchMock;

    const list = await ordersApi.listOrders({
      page: 1,
      limit: 20,
      status: ['delivered', 'cancelled'],
    });
    expect(list.data[0].orderNo).toBe('TK-1001');
    expect(list.meta.pages).toBe(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://49.13.70.253:9988/api/v1/orders?page=1&limit=20&status=delivered%2Ccancelled',
    );

    const detail = await ordersApi.getOrderDetail('o1');
    expect(detail.orderNo).toBe('TK-1001');

    const track = await ordersApi.trackOrder('o1');
    expect(track.status).toBe('out_for_delivery');
    expect(track.drop?.city).toBe('Delhi');
    expect(track.vendor?.name).toBe('Green Basket');

    const reorder = await ordersApi.getReorderPreview('o1');
    expect(reorder.orderId).toBe('o1');

    await ordersApi.rateOrder('o1', { storeRating: 5, comment: 'Great!' });
    const cancelled = await ordersApi.cancelOrder('o1', 'Ordered by mistake');
    expect(cancelled.status).toBe('cancelled');
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });
});
