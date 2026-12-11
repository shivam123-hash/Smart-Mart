import { apiClient, resolveMediaUrl } from '../../../shared/api/apiClient';
import { formatPaiseToRupees } from '../../home/services/homeApi';

export interface OrderSummary {
  id: string;
  orderNo: string;
  status: string;
  placedAt: string;
  itemCount: number;
  grandTotal: number;
  payment: { method: string; status: string };
  store: { id: string; storeName: string; slug: string } | null;
  preview: string[];
}

export interface OrderItemView {
  productId: string;
  name: string;
  image: string | null;
  unit: string;
  price: number;
  qty: number;
  lineTotal: number;
  fulfilled: boolean;
}

export interface OrderDetail extends OrderSummary {
  items: OrderItemView[];
  pricing: {
    itemsSubtotal: number;
    discount: number;
    deliveryFee: number;
    taxes: number;
    grandTotal: number;
  };
  address: {
    label: string | null;
    line1: string;
    line2: string | null;
    city: string;
    state?: string | null;
    pincode: string;
    location: { lat: number; lng: number };
    phone: string;
  };
  statusHistory: {
    from: string | null;
    to: string;
    byRole: string | null;
    reason: string | null;
    at: string;
  }[];
  cancellation: {
    by: string | null;
    reason: string | null;
    at: string | null;
  } | null;
  canCancel: boolean;
  acceptedAt: string | null;
  deliveredAt: string | null;
  rating: {
    storeRating: number;
    riderRating?: number | null;
    comment?: string | null;
  } | null;
}

export interface PaginatedOrders {
  data: OrderSummary[];
  meta: {
    total: number;
    page: number;
    limit: number;
    pages: number;
  };
}

export interface ReorderPreviewLine {
  productId: string;
  name: string;
  image: string | null;
  unit?: string;
  orderedQty: number;
  availableQty: number;
  addableQty: number;
  available: boolean;
  product?: {
    id: string;
    price: number;
    mrp?: number;
    images?: string[];
  } | null;
}

export interface ReorderPreview {
  orderId: string;
  orderNo: string;
  store: { id: string; storeName: string; slug: string; isOpen: boolean } | null;
  lines: ReorderPreviewLine[];
  addableCount: number;
}

export interface TrackView {
  orderId?: string;
  orderNo?: string;
  status: string;
  eta?: { minutes?: number; text?: string; basis?: string } | null;
  vendor?: {
    id: string;
    name: string;
    location: { lat: number; lng: number } | null;
  } | null;
  drop?: {
    location: { lat: number; lng: number };
    line1: string;
    city: string;
    pincode: string;
  } | null;
  rider?: {
    name?: string;
    phone?: string;
    vehicleType?: string;
    location?: { lat: number; lng: number };
    lastSeenAt?: string;
  } | null;
  statusHistory?: OrderDetail['statusHistory'];
}

export interface MappedOrderCard {
  id: string;
  orderId: string;
  orderNo: string;
  rawStatus: string;
  date: string;
  status: string;
  statusColor: string;
  items: number;
  total: string;
  image: string;
  products: string;
  storeName?: string;
}

const FALLBACK_ORDER_IMAGE = 'https://cdn-icons-png.flaticon.com/512/2553/2553691.png';

export function formatOrderStatusLabel(rawStatus: string): { label: string; color: string } {
  const s = rawStatus.toLowerCase();
  if (s === 'delivered') {
    return { label: 'Delivered', color: '#258B3E' };
  }
  if (s === 'cancelled' || s === 'rejected') {
    return { label: 'Cancelled', color: '#ff4d4f' };
  }
  if (s === 'assigned' || s === 'picked_up' || s === 'out_for_delivery') {
    return { label: 'On the way', color: '#4A90E2' };
  }
  return { label: 'Processing', color: '#F39C12' };
}

export function mapOrderSummaryToCard(summary: OrderSummary): MappedOrderCard {
  const { label, color } = formatOrderStatusLabel(summary.status);
  const placedDate = new Date(summary.placedAt);
  const formattedDate = Number.isNaN(placedDate.getTime())
    ? summary.placedAt
    : placedDate.toLocaleString();

  return {
    id: summary.orderNo || summary.id,
    orderId: summary.id,
    orderNo: summary.orderNo,
    rawStatus: summary.status,
    date: formattedDate,
    status: label,
    statusColor: color,
    items: summary.itemCount,
    total: formatPaiseToRupees(summary.grandTotal),
    image: resolveOrderItemImage(summary.preview?.[0]),
    products: summary.preview?.join(', ') || summary.store?.storeName || 'Order items',
    storeName: summary.store?.storeName,
  };
}

export function resolveOrderItemImage(image: string | null | undefined): string {
  return resolveMediaUrl(image) || FALLBACK_ORDER_IMAGE;
}

export const ordersApi = {
  listOrders(params?: {
    page?: number;
    limit?: number;
    status?: string[];
  }): Promise<PaginatedOrders> {
    const query = new URLSearchParams();
    if (params?.page) query.set('page', String(params.page));
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.status?.length) query.set('status', params.status.join(','));
    const qs = query.toString();
    return apiClient.get<PaginatedOrders>(`/orders${qs ? `?${qs}` : ''}`);
  },

  getOrderDetail(orderId: string): Promise<OrderDetail> {
    return apiClient.get<OrderDetail>(`/orders/${encodeURIComponent(orderId)}`);
  },

  cancelOrder(orderId: string, reason: string): Promise<OrderDetail> {
    return apiClient.post<OrderDetail>(`/orders/${encodeURIComponent(orderId)}/cancel`, {
      reason: reason.trim(),
    });
  },

  trackOrder(orderId: string): Promise<TrackView> {
    return apiClient.get<TrackView>(`/orders/${encodeURIComponent(orderId)}/track`);
  },

  getReorderPreview(orderId: string): Promise<ReorderPreview> {
    return apiClient.get<ReorderPreview>(
      `/orders/${encodeURIComponent(orderId)}/reorder-preview`,
    );
  },

  rateOrder(
    orderId: string,
    payload: {
      storeRating: number;
      riderRating?: number | null;
      comment?: string | null;
    },
  ): Promise<unknown> {
    return apiClient.post(`/orders/${encodeURIComponent(orderId)}/rating`, payload);
  },
};
