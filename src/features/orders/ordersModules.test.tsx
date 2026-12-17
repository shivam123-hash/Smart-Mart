import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn().mockResolvedValue(null),
    setItem: jest.fn().mockResolvedValue(undefined),
    removeItem: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('socket.io-client', () => ({
  io: jest.fn(() => ({
    connected: false,
    connect: jest.fn(),
    disconnect: jest.fn(),
    removeAllListeners: jest.fn(),
    on: jest.fn(),
    onAny: jest.fn(),
    emit: jest.fn(),
  })),
}));

jest.mock('@react-native-vector-icons/feather', () => 'Icon');
jest.mock('@react-native-vector-icons/ionicons', () => 'Ionicons');

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaProvider: ({ children }: any) => children,
}));

const mockNavigation = {
  navigate: jest.fn(),
  goBack: jest.fn(),
  addListener: jest.fn(() => jest.fn()),
};

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
  useFocusEffect: jest.fn(),
}));

import { LocalizationProvider } from '../../shared/i18n/LocalizationProvider';
import { FeedbackProvider } from '../../shared/components/feedback/FeedbackProvider';
import { SharedTransitionProvider } from '../../shared/components/sharedTransition';
import { AuthProvider, useAuth } from '../auth/context/AuthContext';
import { CartProvider } from '../cart/context/CartContext';
import { authApi } from '../auth/services/authApi';
import { ordersApi } from './services/ordersApi';
import RateOrderSheet from './components/RateOrderSheet';
import ReorderSheet from './components/ReorderSheet';
import MyOrdersScreen from './screens/MyOrdersScreen';
import OrderDetailsScreen from './screens/OrderDetailsScreen';
import TrackOrderScreen from './screens/TrackOrderScreen';

describe('Smart-Mart Orders Modules (A-Z)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    jest.spyOn(authApi, 'login').mockResolvedValue({
      accessToken: 'at-1',
      user: { id: 'u1', name: 'Aman', role: 'customer' },
    });
    jest.spyOn(ordersApi, 'listOrders').mockResolvedValue({
      data: [
        {
          id: 'o1',
          orderNo: 'TK-1001',
          status: 'delivered',
          placedAt: '2026-12-16T10:00:00Z',
          itemCount: 2,
          grandTotal: 25000,
          payment: { method: 'cod', status: 'paid' },
          store: { id: 's1', storeName: 'Green Basket', slug: 'green-basket' },
          preview: ['Apple'],
        },
      ],
      meta: { total: 1, page: 1, limit: 20, pages: 1 },
    } as any);
    jest.spyOn(ordersApi, 'getOrderDetail').mockResolvedValue({
      id: 'o1',
      orderNo: 'TK-1001',
      status: 'delivered',
      placedAt: '2026-12-16T10:00:00Z',
      itemCount: 1,
      grandTotal: 15000,
      payment: { method: 'cod', status: 'paid' },
      store: { id: 's1', storeName: 'Green Basket', slug: 'green-basket' },
      preview: [],
      items: [
        {
          productId: 'p1',
          name: 'Fresh Apple',
          image: null,
          unit: '1 kg',
          price: 12000,
          qty: 1,
          lineTotal: 12000,
          fulfilled: true,
        },
      ],
      pricing: {
        itemsSubtotal: 12000,
        discount: 0,
        deliveryFee: 2000,
        taxes: 1000,
        grandTotal: 15000,
      },
      address: {
        label: 'Home',
        line1: '12 Mandi Rd',
        line2: null,
        city: 'Pune',
        pincode: '411001',
        location: { lat: 18.52, lng: 73.85 },
        phone: '9876543210',
      },
      statusHistory: [{ from: 'placed', to: 'delivered', byRole: 'delivery', reason: null, at: '2026-12-16T11:00:00Z' }],
      cancellation: null,
      canCancel: false,
      acceptedAt: '2026-12-16T10:05:00Z',
      deliveredAt: '2026-12-16T11:00:00Z',
      rating: null,
    } as any);
    jest.spyOn(ordersApi, 'trackOrder').mockResolvedValue({
      orderId: 'o1',
      orderNo: 'TK-1001',
      status: 'out_for_delivery',
      etaMinutes: 12,
      rider: { name: 'Jatin', phone: '9876500000', location: { lat: 18.53, lng: 73.86 } },
      store: { storeName: 'Green Basket', address: 'Market St', location: { lat: 18.51, lng: 73.84 } },
      destination: { location: { lat: 18.52, lng: 73.85 } },
      statusHistory: [{ from: 'placed', to: 'out_for_delivery', byRole: 'delivery', reason: null, at: '2026-12-16T10:30:00Z' }],
    } as any);
  });

  afterEach(() => {
    act(() => {
      jest.runOnlyPendingTimers();
    });
    jest.useRealTimers();
  });

  it('renders RateOrderSheet, ReorderSheet, MyOrdersScreen, OrderDetailsScreen, and TrackOrderScreen', async () => {
    let authCtx: ReturnType<typeof useAuth> | null = null;
    const AuthTrigger = () => {
      authCtx = useAuth();
      return null;
    };

    const onRateSubmit = jest.fn();
    const onReorderConfirm = jest.fn();

    let tree!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = ReactTestRenderer.create(
        <LocalizationProvider>
          <FeedbackProvider>
            <AuthProvider>
              <CartProvider>
                <SharedTransitionProvider>
                  <AuthTrigger />
                  <RateOrderSheet visible onClose={jest.fn()} onSubmit={onRateSubmit} />
                  <ReorderSheet
                    visible
                    onClose={jest.fn()}
                    orderId="o1"
                    items={[{ id: 'p1', name: 'Apple', size: '1 kg', qty: 1, price: '₹120', image: '' }]}
                    onConfirm={onReorderConfirm}
                  />
                  <MyOrdersScreen navigation={mockNavigation} />
                  <OrderDetailsScreen navigation={mockNavigation} route={{ params: { orderId: 'o1' } }} />
                  <TrackOrderScreen navigation={mockNavigation} route={{ params: { orderId: 'o1' } }} />
                </SharedTransitionProvider>
              </CartProvider>
            </AuthProvider>
          </FeedbackProvider>
        </LocalizationProvider>,
      );
    });

    await act(async () => {
      await authCtx!.login('9876543210', 'Secret@123');
      jest.advanceTimersByTime(500);
    });

    expect(tree.root).toBeTruthy();
    expect(ordersApi.listOrders).toHaveBeenCalled();

    await act(async () => {
      jest.runOnlyPendingTimers();
      tree.unmount();
    });
  });
});
