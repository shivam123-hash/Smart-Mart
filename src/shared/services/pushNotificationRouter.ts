import { PermissionsAndroid, Platform } from 'react-native';

export interface PushNotificationPayload {
  type?: string;
  notificationId?: string;
  orderId?: string;
}

export interface RouteTarget {
  name: string;
  params?: Record<string, unknown>;
}

/** Requests Android 13+ runtime notification permission when needed. */
export async function requestNotificationPermissionIfNeeded(): Promise<boolean> {
  if (Platform.OS !== 'android' || Platform.Version < 33) {
    return true;
  }
  try {
    const result = await PermissionsAndroid.request(
      'android.permission.POST_NOTIFICATIONS' as any,
    );
    return result === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

/** Maps a Tokri FCM/notification data payload (`data.type`, `data.notificationId`) to a React Navigation target. */
export function resolvePushRouteTarget(
  data?: PushNotificationPayload | null,
  activeRole?: string | null,
): RouteTarget | null {
  const type = String(data?.type || '').toLowerCase();
  if (!type) return null;

  if (type === 'delivery_offer' || type === 'delivery_assigned' || type === 'kyc_status_changed' || type === 'wallet_low_balance') {
    return { name: 'DeliveryNavigation' };
  }

  if (type.startsWith('order_') || type === 'delivery_location_updated' || type === 'payment_updated') {
    if (activeRole === 'delivery') {
      return { name: 'DeliveryNavigation' };
    }
    if (data?.orderId) {
      return { name: 'OrderDetailsScreen', params: { orderId: data.orderId } };
    }
    return { name: 'MyOrdersScreen' };
  }

  return { name: 'NotificationsScreen' };
}
