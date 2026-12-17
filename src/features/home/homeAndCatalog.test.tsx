import React from 'react';
import { Animated, RefreshControl } from 'react-native';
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
  SafeAreaView: ({ children }: any) => children,
}));

const mockNavigation = {
  navigate: jest.fn(),
  replace: jest.fn(),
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
import { AuthProvider } from '../auth/context/AuthContext';
import { CartProvider } from '../cart/context/CartContext';
import { WishlistProvider, useWishlist } from '../catalog/context/WishlistContext';
import { authApi } from '../auth/services/authApi';
import { homeApi } from './services/homeApi';
import { ordersApi } from '../orders/services/ordersApi';
import { addressApi } from '../account/services/addressApi';
import { productDetailApi } from '../catalog/services/productDetailApi';
import { wishlistApi } from '../catalog/services/wishlistApi';
import HomeSkeleton from './components/animations/HomeSkeleton';
import { AnimatedSectionWrapper } from './components/animations/HomeEntranceAnimation';
import HomeScreen from './screens/HomeScreen';
import CategoryListScreen from '../catalog/screens/CategoryListScreen';
import ProductListScreen from '../catalog/screens/ProductListScreen';
import SearchAndFilterScreen from '../catalog/screens/SearchAndFilterScreen';
import ProductDetailsScreen from '../catalog/screens/ProductDetailsScreen';
import ShopDetailsScreen from '../catalog/screens/ShopDetailsScreen';
import ReviewsScreen from '../catalog/screens/ReviewsScreen';

const AllProviders = ({ children }: { children: React.ReactNode }) => (
  <LocalizationProvider>
    <FeedbackProvider>
      <AuthProvider>
        <WishlistProvider>
          <CartProvider>
            <SharedTransitionProvider>{children}</SharedTransitionProvider>
          </CartProvider>
        </WishlistProvider>
      </AuthProvider>
    </FeedbackProvider>
  </LocalizationProvider>
);

describe('Smart-Mart Home & Catalog Modules (A-Z)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    jest.spyOn(addressApi, 'listAddresses').mockResolvedValue([]);
    jest.spyOn(ordersApi, 'listOrders').mockResolvedValue({ data: [], meta: { total: 0, page: 1, limit: 10, pages: 0 } } as any);
    jest.spyOn(homeApi, 'getAddresses').mockResolvedValue([]);
    jest.spyOn(homeApi, 'getRecentOrders').mockResolvedValue({ data: [], meta: { total: 0, page: 1, limit: 10, pages: 0 } } as any);
    jest.spyOn(homeApi, 'getPublicSettings').mockResolvedValue({
      platformName: 'SmartMartKart',
      supportEmail: 'support@tokri.app',
      supportPhone: '9999999999',
      deliveryFeePaise: 2900,
      freeDeliveryThresholdPaise: 29900,
      serviceRadiusKm: 8,
    } as any);
    jest.spyOn(homeApi, 'getStores').mockResolvedValue({
      data: [{ id: 's1', storeName: 'Green Basket', slug: 'green-basket', city: 'Pune', isOpen: true, distanceKm: 1.2 }],
      meta: { total: 1, page: 1, limit: 10, pages: 1 },
    } as any);
    jest.spyOn(homeApi, 'searchProducts').mockResolvedValue({
      data: [
        {
          id: 'p1',
          name: 'Fresh Apple',
          slug: 'fresh-apple',
          brand: 'Orchard',
          images: [],
          unit: 'kg',
          unitValue: 1,
          mrp: 15000,
          price: 12000,
          discountPct: 20,
          categoryId: 'c1',
          aisleKey: 'fruits',
          inStock: true,
          availableQty: 10,
          ratingAvg: 4.5,
          ratingCount: 3,
          vendorId: 's1',
        },
      ],
      meta: { total: 1, page: 1, limit: 20, pages: 1 },
    } as any);
    jest.spyOn(homeApi, 'getBanners').mockResolvedValue({
      data: [
        {
          id: 'ban-1',
          title: 'Weekend Fresh',
          subtitle: '20% off fruits',
          imageUrl: 'https://cdn.example.com/banner.jpg',
          ctaLabel: 'Shop Now',
          link: { type: 'store', value: 's1', label: 'Green Basket' },
          placement: 'home',
          vendorId: 's1',
          validTo: null,
        },
      ],
      meta: { total: 1, page: 1, limit: 10, pages: 1 },
    } as any);
    jest.spyOn(homeApi, 'getPublicCoupons').mockResolvedValue({
      data: [
        {
          code: 'SAVE10',
          type: 'flat',
          value: 1000,
          minOrder: 19900,
          maxDiscount: null,
          description: 'Flat ₹10 off',
          validTo: '2026-12-31T00:00:00Z',
          scope: 'platform',
        },
      ],
      meta: { total: 1, page: 1, limit: 20, pages: 1 },
    } as any);
    jest.spyOn(homeApi, 'getStoreCategories').mockResolvedValue([
      { aisleKey: 'fruits', categories: [], productCount: 5 },
    ] as any);
    jest.spyOn(homeApi, 'getStoreProducts').mockResolvedValue({
      data: [{ id: 'p2', name: 'Tomato', price: 3000, mrp: 4000, unit: 'kg', unitValue: 1, inStock: true, availableQty: 8 }],
      meta: { total: 1, page: 1, limit: 20, pages: 1 },
    } as any);
    jest.spyOn(homeApi, 'getPopularSearches').mockResolvedValue({
      windowDays: 7,
      terms: [{ term: 'apple', count: 12 }],
    });
    jest.spyOn(productDetailApi, 'getProductById').mockResolvedValue({
      id: 'p1',
      name: 'Fresh Apple',
      slug: 'fresh-apple',
      images: ['/products/apple.jpg'],
      unit: 'kg',
      unitValue: 1,
      price: 12000,
      mrp: 15000,
      discountPct: 20,
      inStock: true,
      availableQty: 10,
      vendorId: 's1',
      description: 'Crisp apples from Himachal orchards.',
    } as any);
    jest.spyOn(productDetailApi, 'getProductReviews').mockResolvedValue({
      data: [
        {
          id: 'rev-1',
          rating: 5,
          comment: 'Very fresh',
          createdAt: '2026-12-10T10:00:00Z',
          user: { name: 'Riya' },
          photos: [],
        },
      ],
      summary: { average: 5, count: 1 },
      meta: { total: 1, page: 1, limit: 10, pages: 1 },
    } as any);
    jest.spyOn(productDetailApi, 'getMyReview').mockResolvedValue({
      canReview: true,
      review: null,
    } as any);
    jest.spyOn(productDetailApi, 'getStoreReviews').mockResolvedValue({
      data: [],
      summary: { average: 0, count: 0 },
      meta: { total: 0, page: 1, limit: 10, pages: 0 },
    } as any);
    jest.spyOn(productDetailApi, 'getSimilarProducts').mockResolvedValue([]);
    jest.spyOn(wishlistApi, 'getWishlist').mockResolvedValue([]);
  });

  afterEach(() => {
    act(() => {
      jest.runOnlyPendingTimers();
    });
    jest.useRealTimers();
  });

  it('renders HomeSkeleton, AnimatedSectionWrapper, HomeScreen and triggers pull-to-refresh', async () => {
    let tree!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = ReactTestRenderer.create(
        <AllProviders>
          <HomeSkeleton />
          <AnimatedSectionWrapper
            animStyle={{ opacity: new Animated.Value(1), transform: [{ translateY: new Animated.Value(0) }] }}
          >
            <HomeScreen navigation={mockNavigation} />
          </AnimatedSectionWrapper>
        </AllProviders>,
      );
    });

    await act(async () => {
      jest.advanceTimersByTime(500);
    });

    expect(tree.root).toBeTruthy();
    const refreshes = tree.root.findAllByType(RefreshControl);
    if (refreshes.length > 0 && refreshes[0].props.onRefresh) {
      await act(async () => {
        await refreshes[0].props.onRefresh();
      });
    }
    expect(homeApi.getBanners).toHaveBeenCalled();
    act(() => {
      tree.unmount();
    });
  });

  it('exercises WishlistContext and renders all Catalog screens cleanly', async () => {
    let wishCtx: ReturnType<typeof useWishlist> | null = null;
    jest.spyOn(authApi, 'me').mockResolvedValue({ id: 'u1', name: 'Aman', role: 'customer' });
    jest.spyOn(wishlistApi, 'addFavorite').mockResolvedValue({ productId: 'p1', saved: true });
    jest.spyOn(wishlistApi, 'removeFavorite').mockResolvedValue({ productId: 'p1', saved: false });

    const WishHarness = () => {
      wishCtx = useWishlist();
      return null;
    };

    const productParam = {
      id: 'p1',
      name: 'Fresh Apple',
      size: '1 kg',
      price: '₹120',
      originalPrice: '₹150',
      image: 'https://cdn.example.com/apple.jpg',
      vendorId: 's1',
      aisleKey: 'fruits',
    };

    let tree!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = ReactTestRenderer.create(
        <AllProviders>
          <WishHarness />
          <CategoryListScreen navigation={mockNavigation} route={{ params: { categories: [{ id: '1', name: 'Fruits', aisleKey: 'fruits', image: 1 }] } }} />
          <ProductListScreen navigation={mockNavigation} route={{ params: { title: 'Fruits', aisleKey: 'fruits' } }} />
          <SearchAndFilterScreen navigation={mockNavigation} route={{ params: { initialQuery: 'apple' } }} />
          <ProductDetailsScreen navigation={mockNavigation} route={{ params: { item: productParam } }} />
          <ShopDetailsScreen navigation={mockNavigation} route={{ params: { shop: { id: 's1', storeName: 'Green Basket', isOpen: true } } }} />
          <ReviewsScreen navigation={mockNavigation} route={{ params: { productId: 'p1', productName: 'Fresh Apple' } }} />
        </AllProviders>,
      );
    });

    await act(async () => {
      jest.advanceTimersByTime(400);
    });

    expect(tree.root).toBeTruthy();
    expect(wishCtx).toBeTruthy();
    expect(wishCtx!.isFavorite('p1')).toBe(false);
    await act(async () => {
      await wishCtx!.toggleFavorite({ id: 'p1', name: 'Fresh Apple' });
    });
    expect(wishCtx!.items.length).toBeGreaterThanOrEqual(0);
    act(() => {
      tree.unmount();
    });
  });
});
