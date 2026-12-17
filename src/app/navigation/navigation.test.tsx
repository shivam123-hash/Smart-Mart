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
  SafeAreaView: ({ children }: any) => children,
}));

const mockNav = {
  navigate: jest.fn(),
  replace: jest.fn(),
  goBack: jest.fn(),
  reset: jest.fn(),
  addListener: jest.fn(() => jest.fn()),
};

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNav,
  useFocusEffect: jest.fn(),
}));

jest.mock('@react-navigation/bottom-tabs', () => {
  const mockReact = require('react');
  return {
    createBottomTabNavigator: () => ({
      Navigator: ({ children, tabBar }: any) => {
        const childArr = mockReact.Children.toArray(children) as any[];
        const state: any = {
          index: 0,
          routes: childArr.map((c: any, idx: number) => ({ key: `tab-${idx}`, name: c.props.name })),
        };
        const descriptors: any = {};
        state.routes.forEach((r: any, idx: number) => {
          const opts = childArr[idx].props.options;
          descriptors[r.key] = {
            options: typeof opts === 'function' ? opts({ navigation: mockNav }) : opts || {},
          };
        });
        return mockReact.createElement(
          mockReact.Fragment,
          null,
          ...childArr.map((c: any, idx: number) => {
            const Comp = c.props.component;
            return Comp ? mockReact.createElement(Comp, { key: idx, navigation: mockNav, route: { params: {} } }) : null;
          }),
          tabBar
            ? tabBar({
                state,
                descriptors,
                navigation: { emit: jest.fn(() => ({ defaultPrevented: false })), navigate: jest.fn() },
                insets: { top: 0, bottom: 16, left: 0, right: 0 },
              })
            : null,
        );
      },
      Screen: () => null,
    }),
  };
});

jest.mock('@react-navigation/native-stack', () => {
  const mockReact = require('react');
  return {
    createNativeStackNavigator: () => ({
      Navigator: ({ children }: any) => {
        const first = (mockReact.Children.toArray(children) as any[])[0];
        const Comp = first?.props?.component;
        return Comp ? mockReact.createElement(Comp, { navigation: mockNav, route: { params: {} } }) : null;
      },
      Screen: () => null,
    }),
  };
});

import { LocalizationProvider } from '../../shared/i18n/LocalizationProvider';
import { FeedbackProvider } from '../../shared/components/feedback/FeedbackProvider';
import {
  SharedTransitionProvider,
  SharedTransitionOverlay,
  useSharedTransition,
} from '../../shared/components/sharedTransition';
import { AuthProvider, useAuth } from '../../features/auth/context/AuthContext';
import { WishlistProvider } from '../../features/catalog/context/WishlistContext';
import { CartProvider } from '../../features/cart/context/CartContext';
import { authApi } from '../../features/auth/services/authApi';
import { homeApi } from '../../features/home/services/homeApi';
import { ordersApi } from '../../features/orders/services/ordersApi';
import { deliveryApi } from '../../features/delivery/services/deliveryApi';
import AnimatedTabIcon from './AnimatedTabIcon';
import FloatingPillTabBar from './FloatingPillTabBar';
import MainNavigation from './MainNavigation';
import DeliveryNavigation from './DeliveryNavigation';
import RootNavigation from './RootNavigation';

describe('Smart-Mart Navigation & Overlay Modules', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    jest.spyOn(authApi, 'login').mockResolvedValue({
      accessToken: 'at-1',
      user: { id: 'r1', name: 'Jatin', role: 'delivery' },
    });
    jest.spyOn(homeApi, 'getStores').mockResolvedValue({ data: [], meta: { total: 0, page: 1, limit: 10, pages: 0 } } as any);
    jest.spyOn(homeApi, 'searchProducts').mockResolvedValue({ data: [], meta: { total: 0, page: 1, limit: 20, pages: 0 } } as any);
    jest.spyOn(homeApi, 'getBanners').mockResolvedValue({ data: [], meta: { total: 0, page: 1, limit: 10, pages: 0 } } as any);
    jest.spyOn(homeApi, 'getPublicCoupons').mockResolvedValue({ data: [], meta: { total: 0, page: 1, limit: 20, pages: 0 } } as any);
    jest.spyOn(homeApi, 'getPublicSettings').mockResolvedValue({} as any);
    jest.spyOn(homeApi, 'getAddresses').mockResolvedValue([]);
    jest.spyOn(homeApi, 'getRecentOrders').mockResolvedValue({ data: [], meta: { total: 0, page: 1, limit: 10, pages: 0 } } as any);
    jest.spyOn(ordersApi, 'listOrders').mockResolvedValue({ data: [], meta: { total: 0, page: 1, limit: 20, pages: 0 } } as any);
    jest.spyOn(deliveryApi, 'getProfile').mockResolvedValue({
      id: 'r1',
      name: 'Jatin',
      vehicleType: 'motorcycle',
      kycStatus: 'verified',
      isAvailable: true,
      today: { deliveries: 4, earningsPaise: 32000 },
    } as any);
    jest.spyOn(deliveryApi, 'getOffers').mockResolvedValue([]);
    jest.spyOn(deliveryApi, 'getActiveOrder').mockResolvedValue({
      id: 'o1',
      orderNo: 'TK-900',
      status: 'assigned',
      pickupCode: '4821',
      pickupHandover: { required: true, verifiedAt: null },
      customer: { name: 'Aman', phone: '9876543210' },
      vendor: { storeName: 'Green Basket', address: 'Market Rd' },
      address: { line1: '12 Mandi Rd', city: 'Pune', pincode: '411001' },
      pricing: { deliveryFee: 3000, grandTotal: 25000 },
      items: [],
    } as any);
    jest.spyOn(deliveryApi, 'getHistory').mockResolvedValue({
      data: [],
      meta: { total: 0, page: 1, limit: 20, pages: 0 },
    } as any);
    jest.spyOn(deliveryApi, 'getEarnings').mockResolvedValue({
      totalEarnedPaise: 50000,
      deliveriesCount: 5,
    } as any);
    jest.spyOn(deliveryApi, 'getWalletSummary').mockResolvedValue({
      balancePaise: 100000,
      codCashInHandPaise: 20000,
      withdrawablePaise: 80000,
      lifetimeWithdrawnPaise: 0,
      minBalancePaise: 0,
    } as any);
    jest.spyOn(deliveryApi, 'getKyc').mockResolvedValue({ kycStatus: 'verified' } as any);
  });

  afterEach(() => {
    act(() => {
      jest.runOnlyPendingTimers();
    });
    jest.useRealTimers();
  });

  it('renders AnimatedTabIcon and FloatingPillTabBar cleanly', async () => {
    let tree!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = ReactTestRenderer.create(
        <AnimatedTabIcon name="home" color="#258B3E" size={22} focused badgeCount={3} />,
      );
    });
    await act(async () => {
      tree.update(
        <AnimatedTabIcon name="home" color="#666" size={22} focused={false} badgeCount={120} />,
      );
    });

    const emit = jest.fn(() => ({ defaultPrevented: false }));
    const navigate = jest.fn();
    let barTree!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      barTree = ReactTestRenderer.create(
        <FloatingPillTabBar
          state={{
            index: 0,
            routes: [
              { key: 'home-1', name: 'Home' },
              { key: 'cart-1', name: 'Cart' },
            ],
          } as any}
          descriptors={{
            'home-1': { options: { title: 'Home' } },
            'cart-1': { options: { title: 'Cart' } },
          } as any}
          navigation={{ emit, navigate } as any}
          insets={{ top: 0, bottom: 16, left: 0, right: 0 }}
          getIconName={(name) => (name === 'Home' ? 'home' : 'shopping-bag')}
          getBadgeCount={(name) => (name === 'Cart' ? 2 : undefined)}
        />,
      );
    });

    const pressables = barTree.root.findAll((n) => typeof n.props.onPress === 'function');
    act(() => {
      pressables[pressables.length - 1].props.onPress();
    });
    expect(navigate).toHaveBeenCalled();
  });

  it('renders RootNavigation, MainNavigation, DeliveryNavigation, and SharedTransitionOverlay', async () => {
    let authCtx: ReturnType<typeof useAuth> | null = null;
    let transitionCtx: ReturnType<typeof useSharedTransition> | null = null;
    const Trigger = () => {
      authCtx = useAuth();
      transitionCtx = useSharedTransition();
      return null;
    };

    let tree!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = ReactTestRenderer.create(
        <LocalizationProvider>
          <FeedbackProvider>
            <AuthProvider>
              <WishlistProvider>
                <CartProvider>
                  <SharedTransitionProvider>
                    <Trigger />
                    <RootNavigation />
                    <MainNavigation />
                    <DeliveryNavigation />
                    <SharedTransitionOverlay
                      onNavigateToCart={jest.fn()}
                      onNavigateToShop={jest.fn()}
                      onNavigateToReviews={jest.fn()}
                    />
                  </SharedTransitionProvider>
                </CartProvider>
              </WishlistProvider>
            </AuthProvider>
          </FeedbackProvider>
        </LocalizationProvider>,
      );
    });

    await act(async () => {
      await authCtx!.login('9876500001', 'Secret@123');
      transitionCtx!.openProduct(
        {
          id: 'p1',
          name: 'Fresh Milk 1L',
          size: '1 L',
          price: '₹60',
          originalPrice: '₹65',
          image: 'https://cdn.example.com/milk.jpg',
          vendorId: 's1',
        },
        { x: 10, y: 20, width: 150, height: 200 },
      );
      jest.advanceTimersByTime(500);
    });

    expect(tree.root).toBeTruthy();

    await act(async () => {
      jest.runOnlyPendingTimers();
      tree.unmount();
    });
  });
});
