import { io, type Socket } from 'socket.io-client';
import { getAccessToken, getApiBaseUrl, refreshAccessToken } from '../api/apiClient';

export type OrderSocketEvent =
  | 'order.created'
  | 'order.accepted'
  | 'order.status_changed'
  | 'delivery.location_updated'
  | 'payment.updated';

export type UserSocketEvent =
  | 'delivery.assigned'
  | 'notification.created'
  | 'wallet.updated'
  | 'wallet.low_balance'
  | 'kyc.status_changed'
  | 'team.message';

type Listener = (payload: any) => void;

class RealtimeSocketClient {
  private socket: Socket | null = null;
  private currentToken: string | null = null;
  private listeners = new Map<string, Set<Listener>>();
  private subscribedOrders = new Set<string>();
  private refreshingAuth = false;

  private getSocketBaseUrl(): string {
    return getApiBaseUrl().replace(/\/api\/v1\/?$/, '');
  }

  connect(tokenOverride?: string | null): Socket | null {
    const token = tokenOverride ?? getAccessToken();
    if (!token) {
      this.disconnect();
      return null;
    }

    if (this.socket && this.currentToken === token) {
      if (!this.socket.connected) {
        this.socket.connect();
      }
      return this.socket;
    }

    this.teardownSocket();
    this.currentToken = token;

    const socket = io(this.getSocketBaseUrl(), {
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      auth: { token },
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 2000,
    });

    socket.on('connect', () => {
      for (const orderId of this.subscribedOrders) {
        socket.emit('order:subscribe', { orderId });
      }
    });

    socket.on('auth_error', async () => {
      if (this.refreshingAuth) return;
      this.refreshingAuth = true;
      try {
        const nextToken = await refreshAccessToken();
        if (nextToken) {
          this.connect(nextToken);
        } else {
          this.disconnect();
        }
      } finally {
        this.refreshingAuth = false;
      }
    });

    socket.onAny((eventName, payload) => {
      const handlers = this.listeners.get(eventName);
      if (!handlers) return;
      for (const handler of handlers) {
        try {
          handler(payload);
        } catch (err) {
          if (__DEV__) {
            console.warn(`[realtimeSocket] listener error on ${eventName}`, err);
          }
        }
      }
    });

    this.socket = socket;
    return socket;
  }

  private teardownSocket(): void {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
    this.currentToken = null;
  }

  disconnect(): void {
    this.subscribedOrders.clear();
    this.teardownSocket();
  }

  on(event: OrderSocketEvent | UserSocketEvent, handler: Listener): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(handler);
    return () => {
      set?.delete(handler);
      if (set && set.size === 0) {
        this.listeners.delete(event);
      }
    };
  }

  subscribeOrder(orderId: string): void {
    if (!orderId) return;
    this.subscribedOrders.add(orderId);
    if (this.socket?.connected) {
      this.socket.emit('order:subscribe', { orderId });
    } else if (getAccessToken()) {
      this.connect();
    }
  }

  unsubscribeOrder(orderId: string): void {
    if (!orderId) return;
    this.subscribedOrders.delete(orderId);
    if (this.socket?.connected) {
      this.socket.emit('order:unsubscribe', { orderId });
    }
  }

  sendRiderHeartbeat(): void {
    if (this.socket?.connected) {
      this.socket.emit('rider:heartbeat');
    } else if (getAccessToken()) {
      this.connect();
    }
  }
}

export const realtimeSocket = new RealtimeSocketClient();
