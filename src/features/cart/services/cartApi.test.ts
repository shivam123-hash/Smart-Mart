import {
  ApiError,
  getApiErrorMessage,
  setAccessToken,
  setApiBaseUrl,
  setWebBaseUrl,
} from '../../../shared/api/apiClient';
import { cartApi, resolveCartImage } from './cartApi';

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

describe('cartApi', () => {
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

  it('resolves cart item image URLs', () => {
    expect(resolveCartImage('/products/apple.jpg')).toBe(
      'http://49.13.70.253:9989/products/apple.jpg',
    );
  });

  it('turns network and server errors into useful customer messages', async () => {
    expect(
      getApiErrorMessage(new TypeError('Network request failed')),
    ).toBe('Could not connect to the service. Check your internet connection and try again.');
    expect(getApiErrorMessage(new ApiError('Internal Server Error', 500))).toBe(
      'The service is temporarily unavailable. Please try again shortly.',
    );

    globalThis.fetch = jest.fn().mockRejectedValue(new TypeError('Network request failed'));
    await expect(cartApi.getCart()).rejects.toMatchObject({
      message: 'Could not connect to the service. Check your internet connection and try again.',
      code: 'NETWORK_ERROR',
    });

    globalThis.fetch = jest.fn().mockResolvedValue(
      mockJsonResponse(409, { detail: 'Only 2 left in stock.' }),
    );
    await expect(cartApi.getCart()).rejects.toMatchObject({
      message: 'Only 2 left in stock.',
      status: 409,
    });
  });

  it('performs full cart CRUD and park operations', async () => {
    const emptyCart = {
      id: null,
      vendorId: null,
      store: null,
      status: null,
      items: [],
      itemCount: 0,
      pricing: { itemsSubtotal: 0, deliveryFee: 0, taxes: 0, grandTotal: 0 },
      hasIssues: false,
      parkedCarts: [],
    };

    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(mockJsonResponse(200, emptyCart))
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          cart: { ...emptyCart, id: 'c1', vendorId: 'v1', itemCount: 1 },
          parked: null,
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, { ...emptyCart, id: 'c1', vendorId: 'v1', itemCount: 3 }),
      )
      .mockResolvedValueOnce(mockJsonResponse(200, emptyCart))
      .mockResolvedValueOnce(mockJsonResponse(200, { parked: null, cart: emptyCart }))
      .mockResolvedValueOnce(mockJsonResponse(200, emptyCart));

    globalThis.fetch = fetchMock;

    const cart = await cartApi.getCart();
    expect(cart.itemCount).toBe(0);

    const added = await cartApi.addItem({ vendorId: 'v1', productId: 'p1', qty: 1 });
    expect(added.cart.itemCount).toBe(1);

    const updated = await cartApi.updateItem('p1', 3);
    expect(updated.itemCount).toBe(3);

    await cartApi.removeItem('p1');
    await cartApi.parkCart('v1');
    await cartApi.clearCart();

    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it('validates checkout, places order with Idempotency-Key, and verifies payment', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          vendorId: 'v1',
          checkoutReady: true,
          issues: [],
          address: {
            id: 'addr-1',
            label: 'Home',
            line1: '221B Baker St',
            city: 'Delhi',
            pincode: '110001',
          },
          pricing: { itemsSubtotal: 18900, deliveryFee: 2000, grandTotal: 20900 },
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(201, {
          order: { id: 'o1', orderNo: 'TK-1001', status: 'placed' },
          deliveryOtp: '4821',
          payment: { method: 'online', status: 'pending', next: 'gateway' },
          gatewayOrder: {
            providerOrderId: 'order_rzp_1',
            amount: 20900,
            currency: 'INR',
            keyId: 'rzp_test_123',
          },
        }),
      )
      .mockResolvedValueOnce(mockJsonResponse(200, { status: 'paid' }))
      .mockResolvedValueOnce(mockJsonResponse(200, { status: 'cancelled' }));

    globalThis.fetch = fetchMock;

    const quote = await cartApi.validateCheckout({
      vendorId: 'v1',
      addressId: 'addr-1',
      couponCode: 'SAVE10',
      paymentMethod: 'online',
    });
    expect(quote.checkoutReady).toBe(true);

    const placed = await cartApi.placeOrder({
      vendorId: 'v1',
      addressId: 'addr-1',
      paymentMethod: 'online',
      idempotencyKey: 'checkout-test-key-123',
    });
    expect(placed.deliveryOtp).toBe('4821');
    expect(fetchMock.mock.calls[1][1]).toMatchObject({
      headers: expect.objectContaining({ 'Idempotency-Key': 'checkout-test-key-123' }),
    });

    const verified = await cartApi.verifyPayment('o1', {
      providerOrderId: 'order_rzp_1',
      providerPaymentId: 'pay_rzp_1',
      signature: 'sig_123',
    });
    expect(verified.status).toBe('paid');

    const cancelled = await cartApi.cancelPayment('o1');
    expect(cancelled.status).toBe('cancelled');
    expect(fetchMock.mock.calls[3][0]).toContain('/payments/o1/cancel');
  });
});
