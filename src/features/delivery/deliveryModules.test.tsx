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

jest.mock('react-native-image-picker', () => ({
  launchImageLibrary: jest.fn(),
  launchCamera: jest.fn(),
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
import { AuthProvider, useAuth } from '../auth/context/AuthContext';
import { authApi } from '../auth/services/authApi';
import { deliveryApi } from './services/deliveryApi';
import DeliveryOrderDetailsScreen from './screens/DeliveryOrderDetailsScreen';
import DeliveryVehicleDocumentsScreen from './screens/DeliveryVehicleDocumentsScreen';
import EarningsScreen from './screens/EarningsScreen';
import PayoutHistoryScreen from './screens/PayoutHistoryScreen';

describe('Smart-Mart Delivery Modules (A-Z)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    jest.spyOn(authApi, 'login').mockResolvedValue({
      accessToken: 'at-1',
      user: { id: 'r1', name: 'Jatin', role: 'delivery' },
    });
    jest.spyOn(deliveryApi, 'getProfile').mockResolvedValue({
      id: 'r1',
      name: 'Jatin',
      phone: '9876500001',
      vehicleType: 'motorcycle',
      vehicleNumber: 'MH12AB1234',
      kycStatus: 'verified',
      isAvailable: true,
    } as any);
    jest.spyOn(deliveryApi, 'getKyc').mockResolvedValue({
      kycStatus: 'verified',
      documents: {},
    } as any);
    jest.spyOn(deliveryApi, 'getEarnings').mockResolvedValue({
      totalEarnedPaise: 54000,
      deliveriesCount: 12,
      days: [],
      breakdown: [],
    } as any);
    jest.spyOn(deliveryApi, 'getWalletSummary').mockResolvedValue({
      balancePaise: 120000,
      codCashInHandPaise: 45000,
      withdrawablePaise: 75000,
      lifetimeWithdrawnPaise: 200000,
      minBalancePaise: 0,
      status: 'active',
    } as any);
    jest.spyOn(deliveryApi, 'getPayoutAccount').mockResolvedValue({
      method: 'upi',
      upiId: 'jatin@upi',
      holderName: 'Jatin',
    } as any);
    jest.spyOn(deliveryApi, 'getWithdrawalSummary').mockResolvedValue({
      withdrawablePaise: 75000,
      blockedReason: null,
      minWithdrawalPaise: 10000,
    } as any);
    jest.spyOn(deliveryApi, 'getWithdrawals').mockResolvedValue({
      data: [{ id: 'w1', amountPaise: 50000, status: 'paid', createdAt: '2026-12-15T10:00:00Z' }],
      meta: { total: 1, page: 1, limit: 20, pages: 1 },
    } as any);
    jest.spyOn(deliveryApi, 'getCodSummary').mockResolvedValue({
      cashInHandPaise: 45000,
      remittablePaise: 45000,
      pendingRemittancePaise: 0,
    } as any);
    jest.spyOn(deliveryApi, 'getCodRemittances').mockResolvedValue({
      data: [],
      meta: { total: 0, page: 1, limit: 20, pages: 0 },
    } as any);
    jest.spyOn(deliveryApi, 'getWalletTransactions').mockResolvedValue({
      data: [],
      meta: { total: 0, page: 1, limit: 20, pages: 0 },
    } as any);
  });

  afterEach(() => {
    act(() => {
      jest.runOnlyPendingTimers();
    });
    jest.useRealTimers();
  });

  it('renders DeliveryOrderDetailsScreen, DeliveryVehicleDocumentsScreen, EarningsScreen, and PayoutHistoryScreen', async () => {
    let authCtx: ReturnType<typeof useAuth> | null = null;
    const AuthTrigger = () => {
      authCtx = useAuth();
      return null;
    };

    const routeOrder = {
      orderId: 'TK-2001',
      backendOrderId: 'o1',
      rawStatus: 'assigned',
      customer: 'Aman',
      customerPhone: '9876543210',
      pickup: 'Green Basket',
      dropoff: '12 Mandi Rd',
      distance: '1.8 km',
      eta: '10 mins',
      earning: '₹45',
      pickupCode: '4821',
      pickupHandover: { required: true, verifiedAt: null },
      codAmountPaise: 25000,
      status: 'Active' as const,
      time: 'Now',
    };

    let tree!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = ReactTestRenderer.create(
        <LocalizationProvider>
          <FeedbackProvider>
            <AuthProvider>
              <AuthTrigger />
              <DeliveryOrderDetailsScreen
                navigation={mockNavigation}
                route={{ params: { order: routeOrder } }}
              />
              <DeliveryVehicleDocumentsScreen navigation={mockNavigation} />
              <EarningsScreen navigation={mockNavigation} />
              <PayoutHistoryScreen navigation={mockNavigation} />
            </AuthProvider>
          </FeedbackProvider>
        </LocalizationProvider>,
      );
    });

    await act(async () => {
      await authCtx!.login('9876500001', 'Secret@123');
      jest.advanceTimersByTime(500);
    });

    expect(tree.root).toBeTruthy();
    expect(deliveryApi.getPayoutAccount).toHaveBeenCalled();
    expect(deliveryApi.getCodSummary).toHaveBeenCalled();

    await act(async () => {
      jest.runOnlyPendingTimers();
      tree.unmount();
    });
  });
});
