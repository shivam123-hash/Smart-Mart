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

jest.mock('react-native-biometrics', () =>
  jest.fn().mockImplementation(() => ({
    isSensorAvailable: jest.fn().mockResolvedValue({ available: true }),
    simplePrompt: jest.fn().mockResolvedValue({ success: true }),
  })),
);

const mockNavigation = {
  navigate: jest.fn(),
  replace: jest.fn(),
  goBack: jest.fn(),
  reset: jest.fn(),
  addListener: jest.fn(() => jest.fn()),
};

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
  useFocusEffect: jest.fn(),
}));

import { LocalizationProvider } from '../../shared/i18n/LocalizationProvider';
import { FeedbackProvider } from '../../shared/components/feedback/FeedbackProvider';
import { AuthProvider, useAuth } from '../auth/context/AuthContext';
import { BiometricLockProvider } from '../auth/biometrics/BiometricLockProvider';
import { CartProvider } from '../cart/context/CartContext';
import { authApi } from '../auth/services/authApi';
import { profileApi } from './services/profileApi';
import { addressApi } from './services/addressApi';
import { notificationsApi } from './services/notificationsApi';
import { supportApi } from '../support/services/supportApi';
import { homeApi } from '../home/services/homeApi';
import LogoutBottomSheet from './components/LogoutBottomSheet';
import ProfileScreen from './screens/ProfileScreen';
import EditProfileScreen from './screens/EditProfileScreen';
import AddressScreen from './screens/AddressScreen';
import AddEditAddressScreen from './screens/AddEditAddressScreen';
import NotificationsScreen from './screens/NotificationsScreen';
import SettingsScreen from './screens/SettingsScreen';
import HelpScreen from '../support/screens/HelpScreen';
import LiveChatScreen from '../support/screens/LiveChatScreen';
import PrivacyPolicyScreen from '../legal/screens/PrivacyPolicyScreen';
import TermsOfServiceScreen from '../legal/screens/TermsOfServiceScreen';

describe('Smart-Mart Account, Support, and Legal Modules (A-Z)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    jest.spyOn(authApi, 'login').mockResolvedValue({
      accessToken: 'at-1',
      user: { id: 'u1', name: 'Aman', role: 'customer', phone: '9876543210' },
    });
    jest.spyOn(profileApi, 'getProfile').mockResolvedValue({
      id: 'u1',
      name: 'Aman',
      role: 'customer',
      phone: '9876543210',
    } as any);
    jest.spyOn(addressApi, 'listAddresses').mockResolvedValue([
      {
        id: 'addr-1',
        label: 'Home',
        line1: '12 Mandi Rd',
        city: 'Pune',
        pincode: '411001',
        lat: 18.52,
        lng: 73.85,
        phone: '9876543210',
        isDefault: true,
      },
    ]);
    jest.spyOn(notificationsApi, 'listNotifications').mockResolvedValue({
      data: [],
      meta: { total: 0, page: 1, limit: 20, pages: 0 },
    } as any);
    jest.spyOn(notificationsApi, 'getUnreadCount').mockResolvedValue({ count: 0 } as any);
    jest.spyOn(notificationsApi, 'getPreferences').mockResolvedValue({
      push: true,
      email: true,
      sms: false,
      orderUpdates: true,
      offers: true,
    });
    jest.spyOn(supportApi, 'getFaqs').mockResolvedValue([
      { id: 'f1', category: 'orders', question: 'How to track?', answer: 'Open Orders tab.' },
    ] as any);
    jest.spyOn(supportApi, 'listTickets').mockResolvedValue({
      data: [],
      meta: { total: 0, page: 1, limit: 20, pages: 0 },
    } as any);
    jest.spyOn(homeApi, 'getPublicSettings').mockResolvedValue({
      platformName: 'SmartMartKart',
      supportEmail: 'support@tokri.app',
      supportPhone: '9999999999',
    } as any);
  });

  afterEach(() => {
    act(() => {
      jest.runOnlyPendingTimers();
    });
    jest.useRealTimers();
  });

  it('renders all Account, Support, and Legal screens cleanly', async () => {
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
              <BiometricLockProvider>
                <CartProvider>
                  <AuthTrigger />
                  <LogoutBottomSheet visible onClose={jest.fn()} onConfirm={jest.fn()} />
                  <ProfileScreen navigation={mockNavigation} />
                  <EditProfileScreen navigation={mockNavigation} />
                  <AddressScreen navigation={mockNavigation} route={{}} />
                  <AddEditAddressScreen navigation={mockNavigation} route={{ params: { mode: 'add' } }} />
                  <NotificationsScreen navigation={mockNavigation} />
                  <SettingsScreen navigation={mockNavigation} />
                  <HelpScreen navigation={mockNavigation} />
                  <LiveChatScreen navigation={mockNavigation} route={{}} />
                  <PrivacyPolicyScreen navigation={mockNavigation} />
                  <TermsOfServiceScreen navigation={mockNavigation} />
                </CartProvider>
              </BiometricLockProvider>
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

    await act(async () => {
      jest.runOnlyPendingTimers();
      tree.unmount();
    });
  });
});
