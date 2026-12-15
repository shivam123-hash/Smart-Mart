import {
  ApiError,
  getApiErrorMessage,
  setAccessToken,
  setApiBaseUrl,
  setWebBaseUrl,
} from '../../../shared/api/apiClient';
import { cartApi, generateIdempotencyKey, resolveCartImage } from './cartApi';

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

  it('encodes vendorId and productId in request URLs', async () => {
    const fetchMock = jest.fn().mockResolvedValue(mockJsonResponse(200, emptyCart));
    globalThis.fetch = fetchMock;

    await cartApi.getCart('vendor/1 &x');
    expect(fetchMock.mock.calls[0][0]).toContain('/cart?vendorId=vendor%2F1%20%26x');

    await cartApi.updateItem('prod/1', 2);
    expect(fetchMock.mock.calls[1][0]).toContain('/cart/items/prod%2F1');

    await cartApi.removeItem('prod/1');
    expect(fetchMock.mock.calls[2][0]).toContain('/cart/items/prod%2F1');
  });

  it('defaults addItem quantity to 1', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValue(mockJsonResponse(200, { cart: emptyCart, parked: null }));
    globalThis.fetch = fetchMock;

    await cartApi.addItem({ vendorId: 'v1', productId: 'p1' });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toEqual({ vendorId: 'v1', productId: 'p1', qty: 1 });
  });

  it('generates unique idempotency keys with the given prefix', () => {
    const a = generateIdempotencyKey('checkout');
    const b = generateIdempotencyKey('checkout');
    expect(a).toMatch(/^checkout-\d+-[a-z0-9]+$/);
    expect(a).not.toBe(b);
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

  it('generates an Idempotency-Key when placeOrder is called without one', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      mockJsonResponse(201, {
        order: { id: 'o2', orderNo: 'TK-1002', status: 'placed' },
        deliveryOtp: '1111',
        payment: { method: 'cod', status: 'pending', next: 'pay_on_delivery' },
        gatewayOrder: null,
      }),
    );
    globalThis.fetch = fetchMock;

    await cartApi.placeOrder({ vendorId: 'v1', addressId: 'a1', paymentMethod: 'cod' });

    const headers = fetchMock.mock.calls[0][1].headers;
    expect(headers['Idempotency-Key']).toMatch(/^checkout-/);
    // The key must be a header, never part of the JSON body.
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).not.toHaveProperty('idempotencyKey');
  });

  it('surfaces server error details for placeOrder and validateCheckout', async () => {
    globalThis.fetch = jest
      .fn()
      .mockResolvedValueOnce(mockJsonResponse(409, { detail: 'Only 1 left in stock.' }))
      .mockResolvedValueOnce(
        mockJsonResponse(422, { detail: 'Address is outside the delivery radius.' }),
      );

    await expect(
      cartApi.placeOrder({ vendorId: 'v1', addressId: 'a1', paymentMethod: 'online' }),
    ).rejects.toMatchObject({ status: 409, message: 'Only 1 left in stock.' });

    await expect(
      cartApi.validateCheckout({ vendorId: 'v1', addressId: 'a1' }),
    ).rejects.toMatchObject({
      status: 422,
      message: 'Address is outside the delivery radius.',
    });
  });
});