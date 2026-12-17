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
  useSafeAreaInsets: () => ({ top: 0, bottom: 16, left: 0, right: 0 }),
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
import { authApi } from '../auth/services/authApi';
import { addressApi } from '../account/services/addressApi';
import { homeApi } from '../home/services/homeApi';
import { cartApi } from './services/cartApi';
import { CartProvider, useCart } from './context/CartContext';
import { CartSkeleton, SkeletonBox } from './components/CartSkeleton';
import CartScreen from './screens/CartScreen';

describe('Smart-Mart Cart Modules (A-Z)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    jest.spyOn(addressApi, 'listAddresses').mockResolvedValue([
      {
        id: 'addr-1',
        label: 'Home',
        line1: '12 Mandi Road',
        city: 'Pune',
        pincode: '411001',
        lat: 18.52,
        lng: 73.85,
        phone: '9876543210',
        isDefault: true,
      },
    ]);
    jest.spyOn(homeApi, 'getPublicCoupons').mockResolvedValue({
      data: [
        {
          code: 'SAVE10',
          type: 'flat',
          value: 1000,
          minOrder: 10000,
          maxDiscount: null,
          description: 'Flat ₹10 off',
          validTo: '2026-12-31T00:00:00Z',
          scope: 'platform',
        },
      ],
      meta: { total: 1, page: 1, limit: 20, pages: 1 },
    } as any);
  });

  afterEach(() => {
    act(() => {
      jest.runOnlyPendingTimers();
    });
    jest.useRealTimers();
  });

  it('renders CartSkeleton and tests guest + authenticated CartContext operations', async () => {
    let cartCtx: ReturnType<typeof useCart> | null = null;
    let authCtx: ReturnType<typeof useAuth> | null = null;

    jest.spyOn(authApi, 'login').mockResolvedValue({
      accessToken: 'at-1',
      user: { id: 'u1', name: 'Aman', role: 'customer' },
    });
    jest.spyOn(cartApi, 'getCart').mockResolvedValue({
      id: 'c1',
      vendorId: 'v1',
      store: { id: 'v1', slug: 'green-basket', storeName: 'Green Basket', isOpen: true },
      status: 'active',
      items: [
        {
          productId: 'p1',
          name: 'Fresh Apple',
          size: '1 kg',
          price: 12000,
          originalPrice: 15000,
          image: '/products/apple.jpg',
          qty: 2,
        } as any,
      ],
      itemCount: 2,
      pricing: {
        itemsSubtotal: 24000,
        deliveryFee: 2000,
        freeDeliveryThresholdPaise: 19900,
        taxes: 1200,
        grandTotal: 27200,
      },
      hasIssues: false,
      parkedCarts: [],
    });
    jest.spyOn(cartApi, 'clearCart').mockResolvedValue({
      id: null,
      vendorId: null,
      store: null,
      status: null,
      items: [],
      itemCount: 0,
      pricing: { itemsSubtotal: 0, deliveryFee: 0, taxes: 0, grandTotal: 0 },
      hasIssues: false,
      parkedCarts: [],
    });

    const Harness = () => {
      cartCtx = useCart();
      authCtx = useAuth();
      return (
        <>
          <SkeletonBox width={80} height={16} />
          <CartSkeleton />
        </>
      );
    };

    await act(async () => {
      ReactTestRenderer.create(
        <LocalizationProvider>
          <FeedbackProvider>
            <AuthProvider>
              <CartProvider>
                <Harness />
              </CartProvider>
            </AuthProvider>
          </FeedbackProvider>
        </LocalizationProvider>,
      );
    });

    // Guest operations
    act(() => {
      cartCtx!.addProduct({
        id: 'p1',
        name: 'Apple',
        size: '1 kg',
        price: '₹120',
        originalPrice: '₹150',
        image: 'https://cdn.example.com/apple.jpg',
        vendorId: 'v1',
      });
    });
    expect(cartCtx!.itemCount).toBe(1);

    act(() => {
      cartCtx!.updateQuantity('p1', 1);
    });
    expect(cartCtx!.itemCount).toBe(2);

    act(() => {
      cartCtx!.removeProduct('p1');
    });
    expect(cartCtx!.itemCount).toBe(0);

    // Log in & sync server cart
    await act(async () => {
      await authCtx!.login('9876543210', 'Secret@123');
      await cartCtx!.refreshCart('v1');
    });
    expect(cartCtx!.serverPricing?.freeDeliveryThresholdPaise).toBe(19900);

    await act(async () => {
      cartCtx!.clearCart();
    });
    expect(cartApi.clearCart).toHaveBeenCalled();
  });

  it('renders CartScreen for empty state and populated cart with server free-delivery threshold', async () => {
    jest.spyOn(authApi, 'login').mockResolvedValue({
      accessToken: 'at-1',
      user: { id: 'u1', name: 'Aman', role: 'customer' },
    });
    jest.spyOn(cartApi, 'getCart').mockResolvedValue({
      id: 'c1',
      vendorId: 'v1',
      store: { id: 'v1', slug: 'green-basket', storeName: 'Green Basket', isOpen: true },
      status: 'active',
      items: [
        {
          productId: 'p1',
          name: 'Fresh Apple',
          size: '1 kg',
          price: 12000,
          originalPrice: 15000,
          image: '/products/apple.jpg',
          qty: 2,
        } as any,
      ],
      itemCount: 2,
      pricing: {
        itemsSubtotal: 24000,
        deliveryFee: 0,
        freeDeliveryThresholdPaise: 19900,
        taxes: 1200,
        grandTotal: 25200,
      },
      hasIssues: false,
      parkedCarts: [],
    });
    jest.spyOn(homeApi, 'getAddresses').mockResolvedValue([
      {
        id: 'addr-1',
        label: 'Home',
        line1: '12 Mandi Road',
        city: 'Pune',
        pincode: '411001',
        lat: 18.52,
        lng: 73.85,
        phone: '9876543210',
        isDefault: true,
      },
    ] as any);
    jest.spyOn(homeApi, 'getPublicSettings').mockResolvedValue({
      platformName: 'SmartMartKart',
      supportEmail: 'support@tokri.app',
      supportPhone: '9999999999',
      deliveryFeePaise: 2900,
      freeDeliveryThresholdPaise: 29900,
      serviceRadiusKm: 8,
    } as any);
    jest.spyOn(cartApi, 'validateCheckout').mockResolvedValue({
      vendorId: 'v1',
      itemsSubtotal: 24000,
      deliveryFee: 0,
      taxes: 1200,
      discount: 1000,
      grandTotal: 24200,
      coupon: { code: 'SAVE10', discount: 1000 },
    } as any);

    let authCtx: ReturnType<typeof useAuth> | null = null;
    const AuthTrigger = () => {
      authCtx = useAuth();
      return null;
    };

    let tree!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = ReactTestRenderer.create(
        <LocalizationProvider>
          <FeedbackProvider>
            <AuthProvider>
              <CartProvider>
                <SharedTransitionProvider>
                  <AuthTrigger />
                  <CartScreen navigation={mockNavigation} route={{ params: { initialCoupon: 'SAVE10' } }} />
                </SharedTransitionProvider>
              </CartProvider>
            </AuthProvider>
          </FeedbackProvider>
        </LocalizationProvider>,
      );
    });

    // Trigger authenticated populated cart
    await act(async () => {
      await authCtx!.login('9876543210', 'Secret@123');
      jest.advanceTimersByTime(400);
    });

    expect(tree.root).toBeTruthy();
    await act(async () => {
      jest.runOnlyPendingTimers();
      tree.unmount();
    });
  });
});
