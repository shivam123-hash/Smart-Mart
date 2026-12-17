import React from 'react';
import { Text, View } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';

const mockSocketInstance = {
  connected: false,
  connect: jest.fn(),
  disconnect: jest.fn(),
  removeAllListeners: jest.fn(),
  on: jest.fn(),
  onAny: jest.fn(),
  emit: jest.fn(),
};

jest.mock('socket.io-client', () => ({
  io: jest.fn(() => mockSocketInstance),
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn().mockResolvedValue(null),
    setItem: jest.fn().mockResolvedValue(undefined),
    removeItem: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('@react-native-vector-icons/feather', () => 'Icon');

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 8, bottom: 16, left: 0, right: 0 }),
  SafeAreaProvider: ({ children }: any) => children,
}));

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: jest.fn(),
    goBack: jest.fn(),
  }),
}));

import { PermissionsAndroid, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { io } from 'socket.io-client';
import {
  getCurrentDeviceLocation,
  requestLocationPermission,
} from './services/deviceLocation';
import {
  requestNotificationPermissionIfNeeded,
  resolvePushRouteTarget,
} from './services/pushNotificationRouter';
import { realtimeSocket } from './services/realtimeSocket';
import { useFocusCooldown } from './hooks/useFocusCooldown';
import { apiClient, setAccessToken } from './api/apiClient';
import { devicesApi } from '../features/account/services/devicesApi';
import { LocalizationProvider, useLocalization } from './i18n/LocalizationProvider';
import LocalizedText from './i18n/LocalizedText';
import LocalizedTextInput from './i18n/LocalizedTextInput';
import { FeedbackProvider, useFeedback } from './components/feedback/FeedbackProvider';
import { AnimatedCardEntrance } from './components/AnimatedCardEntrance';
import AnimatedTouchableOpacity from './components/AnimatedTouchableOpacity';
import BackButton from './components/BackButton';
import CustomButton from './components/CustomButton';
import CustomInput from './components/CustomInput';
import {
  ListRowsSkeleton,
  OrderListSkeleton,
  ProductGridSkeleton,
  ShimmerBox,
} from './components/ShimmerSkeleton';
import {
  SharedTransitionProvider,
  useSharedTransition,
} from './components/sharedTransition/SharedTransitionContext';
import ProductDetailPressable from './components/sharedTransition/ProductDetailPressable';

describe('Smart-Mart Shared Modules (A-Z)', () => {
  const originalPlatform = Platform.OS;
  const originalVersion = Platform.Version;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockSocketInstance.connected = false;
    mockSocketInstance.on.mockReset();
    mockSocketInstance.onAny.mockReset();
    setAccessToken(null);
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    Object.defineProperty(Platform, 'Version', { value: 33, configurable: true });
  });

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { value: originalPlatform, configurable: true });
    Object.defineProperty(Platform, 'Version', { value: originalVersion, configurable: true });
    act(() => {
      jest.runOnlyPendingTimers();
    });
    jest.useRealTimers();
    realtimeSocket.disconnect();
  });

  describe('deviceLocation', () => {
    it('returns true immediately on non-android platforms and checks PermissionsAndroid on android', async () => {
      expect(await requestLocationPermission()).toBe(true);

      Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
      const checkSpy = jest
        .spyOn(PermissionsAndroid, 'check')
        .mockResolvedValueOnce(true);
      expect(await requestLocationPermission()).toBe(true);
      checkSpy.mockRestore();

      const checkFalse = jest
        .spyOn(PermissionsAndroid, 'check')
        .mockResolvedValueOnce(false);
      const reqSpy = jest
        .spyOn(PermissionsAndroid, 'request')
        .mockResolvedValueOnce(PermissionsAndroid.RESULTS.GRANTED);
      expect(await requestLocationPermission()).toBe(true);

      checkFalse.mockResolvedValueOnce(false);
      reqSpy.mockRejectedValueOnce(new Error('perm err'));
      expect(await requestLocationPermission()).toBe(false);

      checkFalse.mockRestore();
      reqSpy.mockRestore();
    });

    it('resolves coordinates, handles geolocation failure and missing navigator', async () => {
      const origNav = (globalThis as any).navigator;
      (globalThis as any).navigator = {};
      expect(await getCurrentDeviceLocation(100)).toBeNull();

      (globalThis as any).navigator = {
        geolocation: {
          getCurrentPosition: (ok: any) =>
            ok({ coords: { latitude: 18.52, longitude: 73.85 } }),
        },
      };
      expect(await getCurrentDeviceLocation(100)).toEqual({ lat: 18.52, lng: 73.85 });

      (globalThis as any).navigator = {
        geolocation: {
          getCurrentPosition: (ok: any) =>
            ok({ coords: { latitude: Number.NaN, longitude: 73.85 } }),
        },
      };
      expect(await getCurrentDeviceLocation(100)).toBeNull();

      (globalThis as any).navigator = {
        geolocation: {
          getCurrentPosition: (_ok: any, err: any) => err(),
        },
      };
      expect(await getCurrentDeviceLocation(100)).toBeNull();

      (globalThis as any).navigator = origNav;
    });
  });

  describe('pushNotificationRouter', () => {
    it('handles notification permission and routes every payload category', async () => {
      expect(await requestNotificationPermissionIfNeeded()).toBe(true);

      Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
      Object.defineProperty(Platform, 'Version', { value: 33, configurable: true });
      const reqSpy = jest
        .spyOn(PermissionsAndroid, 'request')
        .mockResolvedValueOnce(PermissionsAndroid.RESULTS.GRANTED);
      expect(await requestNotificationPermissionIfNeeded()).toBe(true);
      reqSpy.mockRejectedValueOnce(new Error('denied'));
      expect(await requestNotificationPermissionIfNeeded()).toBe(false);
      reqSpy.mockRestore();

      expect(resolvePushRouteTarget(null)).toBeNull();
      expect(resolvePushRouteTarget({ type: 'delivery_offer' })).toEqual({
        name: 'DeliveryNavigation',
      });
      expect(
        resolvePushRouteTarget({ type: 'order_packed', orderId: 'o1' }, 'delivery'),
      ).toEqual({ name: 'DeliveryNavigation' });
      expect(
        resolvePushRouteTarget({ type: 'order_packed', orderId: 'o1' }, 'customer'),
      ).toEqual({ name: 'OrderDetailsScreen', params: { orderId: 'o1' } });
      expect(resolvePushRouteTarget({ type: 'payment_updated' }, 'customer')).toEqual({
        name: 'MyOrdersScreen',
      });
      expect(resolvePushRouteTarget({ type: 'promo_alert' })).toEqual({
        name: 'NotificationsScreen',
      });
    });
  });

  describe('realtimeSocket', () => {
    it('connects, subscribes, dispatches events, handles auth_error, and disconnects', async () => {
      expect(realtimeSocket.connect(null)).toBeNull();

      const sock = realtimeSocket.connect('tok-1');
      expect(sock).toBeTruthy();
      expect(io).toHaveBeenCalled();

      // Calling connect again with same token reconnects if disconnected
      realtimeSocket.connect('tok-1');
      expect(mockSocketInstance.connect).toHaveBeenCalled();

      const handler = jest.fn();
      const throwingHandler = jest.fn(() => {
        throw new Error('boom');
      });
      const off1 = realtimeSocket.on('order.created', handler);
      const off2 = realtimeSocket.on('order.created', throwingHandler);

      // Extract registered handlers
      const connectCb = mockSocketInstance.on.mock.calls.find((c) => c[0] === 'connect')?.[1];
      const authErrorCb = mockSocketInstance.on.mock.calls.find((c) => c[0] === 'auth_error')?.[1];
      const onAnyCb = mockSocketInstance.onAny.mock.calls[0]?.[0];

      realtimeSocket.subscribeOrder('ord-1');
      mockSocketInstance.connected = true;
      connectCb?.();
      expect(mockSocketInstance.emit).toHaveBeenCalledWith('order:subscribe', {
        orderId: 'ord-1',
      });

      onAnyCb?.('order.created', { id: 'ord-1' });
      expect(handler).toHaveBeenCalledWith({ id: 'ord-1' });

      realtimeSocket.sendRiderHeartbeat();
      expect(mockSocketInstance.emit).toHaveBeenCalledWith('rider:heartbeat');

      realtimeSocket.unsubscribeOrder('ord-1');
      expect(mockSocketInstance.emit).toHaveBeenCalledWith('order:unsubscribe', {
        orderId: 'ord-1',
      });

      await authErrorCb?.();
      off1();
      off2();
      realtimeSocket.disconnect();
      expect(mockSocketInstance.disconnect).toHaveBeenCalled();
    });
  });

  describe('devicesApi', () => {
    it('registers, unregisters, and syncs valid FCM tokens', async () => {
      const longToken = 'fcm-token-value-with-enough-length-123456';
      const postSpy = jest.spyOn(apiClient, 'post').mockResolvedValue(undefined as never);

      await devicesApi.registerDevice('short');
      expect(postSpy).not.toHaveBeenCalled();

      await devicesApi.registerDevice(longToken, 'android');
      expect(AsyncStorage.setItem).toHaveBeenCalled();
      expect(postSpy).toHaveBeenCalledWith('/devices/register', {
        token: longToken,
        platform: 'android',
      });

      (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce(longToken);
      await devicesApi.syncStoredDeviceIfPresent();
      expect(postSpy).toHaveBeenCalledWith('/devices/register', {
        token: longToken,
        platform: 'ios',
      });

      await devicesApi.unregisterDevice(longToken);
      expect(postSpy).toHaveBeenCalledWith('/devices/unregister', {
        token: longToken,
      });

      await devicesApi.setStoredToken(null);
      expect(AsyncStorage.removeItem).toHaveBeenCalled();
      postSpy.mockRestore();
    });
  });

  describe('useFocusCooldown', () => {
    it('throttles focus refetches within cooldown window and resets after duration', () => {
      let hookApi: ReturnType<typeof useFocusCooldown> | null = null;
      const Harness = () => {
        hookApi = useFocusCooldown(5000);
        return null;
      };
      act(() => {
        ReactTestRenderer.create(<Harness />);
      });
      expect(hookApi!.shouldFetchOnFocus()).toBe(true);
      hookApi!.markFetched();
      expect(hookApi!.shouldFetchOnFocus()).toBe(false);
      jest.advanceTimersByTime(5100);
      expect(hookApi!.shouldFetchOnFocus()).toBe(true);
    });
  });

  describe('i18n, FeedbackProvider, and Shared UI Components', () => {
    it('renders LocalizationProvider, LocalizedText, LocalizedTextInput, FeedbackProvider, buttons, inputs, and skeletons', async () => {
      let feedbackApi: ReturnType<typeof useFeedback> | null = null;
      let i18nApi: ReturnType<typeof useLocalization> | null = null;
      let transitionApi: ReturnType<typeof useSharedTransition> | null = null;

      const Probe = () => {
        feedbackApi = useFeedback();
        i18nApi = useLocalization();
        transitionApi = useSharedTransition();
        return (
          <View>
            <LocalizedText>  Home  </LocalizedText>
            <LocalizedText>{'   '}</LocalizedText>
            <LocalizedTextInput placeholder="Search" accessibilityLabel="Search input" />
            <AnimatedCardEntrance index={1}>
              <Text>Card</Text>
            </AnimatedCardEntrance>
            <AnimatedTouchableOpacity accessibilityLabel="Tap me" onPress={jest.fn()}>
              <Text>Touch</Text>
            </AnimatedTouchableOpacity>
            <BackButton onPress={jest.fn()} variant="hero" />
            <BackButton onPress={jest.fn()} variant="light" />
            <CustomButton title="Go" iconName="arrow-right" onPress={jest.fn()} isLoading />
            <CustomButton title="Normal" onPress={jest.fn()} />
            <CustomInput label="Phone" value="9876543210" iconName="phone" onChangeText={jest.fn()} />
            <ShimmerBox height={20} />
            <ProductGridSkeleton count={2} />
            <OrderListSkeleton count={2} />
            <ListRowsSkeleton count={2} />
            <ProductDetailPressable item={{ id: 'p1', name: 'Apple', price: 99, originalPrice: 120 }}>
              <Text>Product</Text>
            </ProductDetailPressable>
          </View>
        );
      };

      let renderer!: ReactTestRenderer.ReactTestRenderer;
      await act(async () => {
        renderer = ReactTestRenderer.create(
          <LocalizationProvider>
            <FeedbackProvider>
              <SharedTransitionProvider>
                <Probe />
              </SharedTransitionProvider>
            </FeedbackProvider>
          </LocalizationProvider>,
        );
      });

      expect(renderer.root).toBeTruthy();

      await act(async () => {
        await i18nApi!.setLanguage('hi');
      });
      expect(i18nApi!.language).toBe('hi');

      act(() => {
        feedbackApi!.showToast('Added', 'success');
        feedbackApi!.showDialog('Info', 'Message', 'Done');
      });

      act(() => {
        transitionApi!.openProduct({ id: 'p1' }, { x: 0, y: 0, width: 100, height: 100 });
        transitionApi!.hideProduct();
        transitionApi!.showProduct();
        transitionApi!.closeProduct();
      });
      expect(transitionApi!.activeItem).toBeNull();
    });
  });
});
