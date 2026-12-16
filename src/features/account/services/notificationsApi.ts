import { apiClient } from '../../../shared/api/apiClient';

export interface NotificationRow {
  id: string;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  readAt: string | null;
  createdAt: string;
}

export interface PaginatedNotifications {
  data: NotificationRow[];
  meta: {
    total: number;
    page: number;
    limit: number;
    pages: number;
  };
}

export interface NotificationPreferences {
  push: boolean;
  email: boolean;
  sms: boolean;
  orderUpdates: boolean;
  offers: boolean;
}

export interface MappedNotification {
  id: string;
  type: 'order' | 'offer' | 'system';
  title: string;
  message: string;
  time: string;
  group: 'Today' | 'Earlier';
  read: boolean;
  icon: string;
  color: string;
  orderId?: string;
}

function normalizeNotificationType(rawType: string): 'order' | 'offer' | 'system' {
  const lower = rawType.toLowerCase();
  if (lower.includes('order') || lower.includes('delivery') || lower.includes('rider')) {
    return 'order';
  }
  if (lower.includes('offer') || lower.includes('promo') || lower.includes('coupon')) {
    return 'offer';
  }
  return 'system';
}

function isToday(isoDate: string): boolean {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return false;
  }
  const now = new Date();
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

function formatRelativeTime(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return 'Recently';
  }
  const diffMs = Date.now() - date.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  return date.toLocaleDateString();
}

export function mapNotificationRow(row: NotificationRow): MappedNotification {
  const type = normalizeNotificationType(row.type);
  const icon = type === 'order' ? 'truck' : type === 'offer' ? 'tag' : 'bell';
  const color = type === 'order' ? '#258B3E' : type === 'offer' ? '#F39C12' : '#4A90E2';
  const orderId =
    row.data && typeof row.data.orderId === 'string' ? row.data.orderId : undefined;

  return {
    id: row.id,
    type,
    title: row.title,
    message: row.body,
    time: formatRelativeTime(row.createdAt),
    group: isToday(row.createdAt) ? 'Today' : 'Earlier',
    read: row.readAt !== null,
    icon,
    color,
    orderId,
  };
}

export const notificationsApi = {
  listNotifications(params?: {
    page?: number;
    limit?: number;
    unreadOnly?: boolean;
    category?: 'order' | 'offer' | 'system';
  }): Promise<PaginatedNotifications> {
    const query = new URLSearchParams();
    if (params?.page) query.set('page', String(params.page));
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.unreadOnly !== undefined) {
      query.set('unreadOnly', params.unreadOnly ? 'true' : 'false');
    }
    if (params?.category) {
      query.set('category', params.category);
    }
    const qs = query.toString();
    return apiClient.get<PaginatedNotifications>(`/notifications${qs ? `?${qs}` : ''}`);
  },

  getUnreadCount(): Promise<{ count: number }> {
    return apiClient.get<{ count: number }>('/notifications/unread-count');
  },

  markRead(id: string): Promise<NotificationRow> {
    return apiClient.patch<NotificationRow>(`/notifications/${encodeURIComponent(id)}/read`);
  },

  markAllRead(): Promise<{ updated: number }> {
    return apiClient.post<{ updated: number }>('/notifications/read-all');
  },

  deleteNotification(id: string): Promise<{ deleted: true } | void> {
    return apiClient.delete<{ deleted: true } | void>(
      `/notifications/${encodeURIComponent(id)}`,
    );
  },

  clearAllNotifications(): Promise<{ deleted: number } | void> {
    return apiClient.delete<{ deleted: number } | void>('/notifications');
  },

  getPreferences(): Promise<NotificationPreferences> {
    return apiClient.get<NotificationPreferences>('/notifications/preferences');
  },

  updatePreferences(
    payload: Partial<NotificationPreferences>,
  ): Promise<NotificationPreferences> {
    const body: Partial<NotificationPreferences> = {};
    if (typeof payload.push === 'boolean') body.push = payload.push;
    if (typeof payload.email === 'boolean') body.email = payload.email;
    if (typeof payload.sms === 'boolean') body.sms = payload.sms;
    if (typeof payload.orderUpdates === 'boolean') body.orderUpdates = payload.orderUpdates;
    if (typeof payload.offers === 'boolean') body.offers = payload.offers;
    return apiClient.patch<NotificationPreferences>('/notifications/preferences', body);
  },
};
