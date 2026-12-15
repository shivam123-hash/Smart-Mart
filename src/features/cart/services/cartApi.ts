import { apiClient, resolveMediaUrl } from '../../../shared/api/apiClient';

export type PaymentMethod = 'online' | 'cod';
export type CartLineFlag = 'price_changed' | 'out_of_stock' | 'reduced_qty' | 'unavailable';
// Adjust this union to match exactly what your backend returns.
export type PaymentResolutionStatus = 'paid' | 'cancelled' | 'failed' | 'pending';

export interface CartLine {
  productId: string;
  name: string;
  image: string | null;
  price: number; // integer paise
  currentPrice: number; // integer paise
  qty: number;
  lineTotal: number; // integer paise
  availableQty: number;
  flags: CartLineFlag[];
}

export interface CartPricing {
  itemsSubtotal: number;
  deliveryFee: number;
  taxes: number;
  grandTotal: number;
}

export interface ParkedCartSummary {
  id: string;
  vendorId: string;
  storeName: string;
  itemCount: number;
  updatedAt: string;
}

export interface CartView {
  id: string | null;
  vendorId: string | null;
  store: {
    id: string;
    slug: string;
    storeName: string;
    isOpen: boolean;
  } | null;
  status: string | null;
  items: CartLine[];
  itemCount: number;
  pricing: CartPricing;
  hasIssues: boolean;
  parkedCarts: ParkedCartSummary[];
}

export interface AddItemResult {
  cart: CartView;
  parked: ParkedCartSummary | null;
}

export interface CheckoutIssue {
  code: string;
  message: string;
  productId?: string;
}

export interface CheckoutQuote {
  vendorId: string;
  store: {
    id: string;
    storeName: string;
    slug: string;
    isOpen: boolean;
  };
  items: CartLine[];
  pricing: {
    itemsSubtotal: number;
    deliveryFee: number;
    taxes?: number;
    discount?: number;
    grandTotal: number;
  };
  coupon: { code: string; discount: number } | null;
  couponProblem: { code?: string; message?: string } | null;
  address: {
    id: string;
    label?: string;
    line1: string;
    line2?: string | null;
    city: string;
    state?: string;
    pincode: string;
    phone?: string;
    location?: { lat: number; lng: number };
  } | null;
  delivery: {
    serviceable: boolean;
    distanceKm: number | null;
    radiusKm: number;
  };
  payment: {
    cod: { available: boolean; reason: string | null };
    online: { available: boolean; reason: string | null };
  };
  issues: CheckoutIssue[];
  checkoutReady: boolean;
}

export interface PlacedOrderResponse {
  order: {
    id: string;
    orderNo: string;
    status: string;
  };
  deliveryOtp: string;
  payment: {
    method: PaymentMethod;
    status: string;
    next: 'pay_on_delivery' | 'gateway';
  };
  gatewayOrder: {
    providerOrderId: string;
    amount: number;
    currency: 'INR';
    keyId: string;
  } | null;
}

export function generateIdempotencyKey(prefix = 'checkout'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now()}-${rand}`;
}

export function resolveCartImage(image: string | null): string {
  return resolveMediaUrl(image) || 'https://cdn-icons-png.flaticon.com/512/3194/3194591.png';
}

const DEBUG_API = typeof __DEV__ !== 'undefined' && __DEV__;

// Logs the request, the full response (or the error) of every cart/checkout call.
async function traced<T>(label: string, request: () => Promise<T>, payload?: unknown): Promise<T> {
  if (DEBUG_API) {
    console.log(`[cartApi] → ${label}`, payload === undefined ? '' : JSON.stringify(payload));
  }
  try {
    const response = await request();
    if (DEBUG_API) {
      console.log(`[cartApi] ← ${label}`, JSON.stringify(response, null, 2));
    }
    return response;
  } catch (error) {
    if (DEBUG_API) {
      console.log(`[cartApi] ✗ ${label}`, error);
    }
    throw error;
  }
}

export const cartApi = {
  getCart(vendorId?: string): Promise<CartView> {
    const query = vendorId ? `?vendorId=${encodeURIComponent(vendorId)}` : '';
    return traced('GET /cart', () => apiClient.get<CartView>(`/cart${query}`), { vendorId });
  },

  addItem(input: { vendorId: string; productId: string; qty?: number }): Promise<AddItemResult> {
    const body = {
      vendorId: input.vendorId,
      productId: input.productId,
      qty: input.qty ?? 1,
    };
    return traced('POST /cart/items', () => apiClient.post<AddItemResult>('/cart/items', body), body);
  },

  updateItem(productId: string, qty: number): Promise<CartView> {
    return traced(
      'PATCH /cart/items/:id',
      () => apiClient.patch<CartView>(`/cart/items/${encodeURIComponent(productId)}`, { qty }),
      { productId, qty },
    );
  },

  removeItem(productId: string): Promise<CartView> {
    return traced(
      'DELETE /cart/items/:id',
      () => apiClient.delete<CartView>(`/cart/items/${encodeURIComponent(productId)}`),
      { productId },
    );
  },

  clearCart(): Promise<CartView> {
    return traced('DELETE /cart', () => apiClient.delete<CartView>('/cart'));
  },

  parkCart(vendorId?: string): Promise<{ parked: ParkedCartSummary | null; cart: CartView }> {
    const body = { ...(vendorId ? { vendorId } : {}) };
    return traced(
      'POST /cart/park',
      () => apiClient.post<{ parked: ParkedCartSummary | null; cart: CartView }>('/cart/park', body),
      body,
    );
  },

  validateCheckout(input: {
    vendorId: string;
    addressId?: string;
    couponCode?: string;
    paymentMethod?: PaymentMethod;
  }): Promise<CheckoutQuote> {
    return traced(
      'POST /checkout/validate',
      () => apiClient.post<CheckoutQuote>('/checkout/validate', input),
      input,
    );
  },

  placeOrder(input: {
    vendorId: string;
    addressId: string;
    paymentMethod: PaymentMethod;
    couponCode?: string;
    idempotencyKey?: string;
  }): Promise<PlacedOrderResponse> {
    const { idempotencyKey, ...body } = input;
    const key = idempotencyKey || generateIdempotencyKey('checkout');
    return traced(
      'POST /checkout',
      () =>
        apiClient.post<PlacedOrderResponse>('/checkout', body, {
          headers: { 'Idempotency-Key': key },
        }),
      { ...body, idempotencyKey: key },
    );
  },

  verifyPayment(
    orderId: string,
    input: {
      providerOrderId: string;
      providerPaymentId: string;
      signature: string;
    },
  ): Promise<{ status: PaymentResolutionStatus }> {
    return traced(
      'POST /payments/:id/verify',
      () =>
        apiClient.post<{ status: PaymentResolutionStatus }>(
          `/payments/${encodeURIComponent(orderId)}/verify`,
          input,
        ),
      { orderId, ...input },
    );
  },

  cancelPayment(orderId: string): Promise<{ status: PaymentResolutionStatus }> {
    return traced(
      'POST /payments/:id/cancel',
      () =>
        apiClient.post<{ status: PaymentResolutionStatus }>(
          `/payments/${encodeURIComponent(orderId)}/cancel`,
          {},
        ),
      { orderId },
    );
  },
};