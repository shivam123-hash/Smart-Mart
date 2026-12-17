/**
 * Sample React Native App
 * https://github.com/facebook/react-native
 *
 * @format
 */

import { useEffect, useRef } from 'react';
import { BackHandler, Platform, StatusBar } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  createNavigationContainerRef,
  DefaultTheme,
  NavigationContainer,
  ParamListBase,
  StackActions,
} from '@react-navigation/native';
import RootNavigation from './src/app/navigation/RootNavigation';
import { LocalizationProvider } from './src/shared/i18n/LocalizationProvider';
import { CartProvider } from './src/features/cart/context/CartContext';
import { WishlistProvider } from './src/features/catalog/context/WishlistContext';
import { BiometricLockProvider } from './src/features/auth/biometrics/BiometricLockProvider';
import { AuthProvider } from './src/features/auth/context/AuthContext';
import { FeedbackProvider, useFeedback } from './src/shared/components/feedback/FeedbackProvider';
import { isAuthenticatedNavigation } from './src/features/auth/biometrics/authenticatedNavigation';
import { useBiometricLock } from './src/features/auth/biometrics/BiometricLockProvider';
import {
  SharedTransitionProvider,
  SharedTransitionOverlay,
  useSharedTransition,
} from './src/shared/components/sharedTransition';

const navigationRef = createNavigationContainerRef<ParamListBase>();

const NAVIGATION_THEME = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: '#f8f9fa',
    card: '#ffffff',
  },
};

function App() {
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" />
      <LocalizationProvider>
        <FeedbackProvider>
          <AuthProvider>
            <BiometricLockProvider>
              <WishlistProvider>
                <CartProvider>
                  <SharedTransitionProvider>
                    <AppNavigation />
                  </SharedTransitionProvider>
                </CartProvider>
              </WishlistProvider>
            </BiometricLockProvider>
          </AuthProvider>
        </FeedbackProvider>
      </LocalizationProvider>
    </SafeAreaProvider>
  );
}

function AppNavigation() {
  const { activeItem, isOverlayVisible, hideProduct, showProduct } = useSharedTransition();
  const { setAuthenticated } = useBiometricLock();
  const { showToast } = useFeedback();
  const overlayReturnRouteKey = useRef<string | null>(null);
  const overlayReturnTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastBackPressRef = useRef<number>(0);

  useEffect(() => {
    if (Platform.OS !== 'android') {
      return;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isOverlayVisible) {
        return true;
      }
      if (navigationRef.isReady() && navigationRef.canGoBack()) {
        navigationRef.goBack();
        return true;
      }
      const now = Date.now();
      if (now - lastBackPressRef.current < 2000) {
        return false;
      }
      lastBackPressRef.current = now;
      showToast('Press back again to exit');
      return true;
    });
    return () => sub.remove();
  }, [isOverlayVisible, showToast]);

  const syncAuthenticationState = () => {
    const rootState = navigationRef.getRootState();
    setAuthenticated(
      isAuthenticatedNavigation(rootState?.routes.map((route) => route.name) ?? []),
    );
  };

  const handleNavigationStateChange = () => {
    syncAuthenticationState();
    const currentRouteKey = navigationRef.getCurrentRoute()?.key;
    if (overlayReturnRouteKey.current === currentRouteKey && !overlayReturnTimer.current) {
      const returnRouteKey = currentRouteKey;
      overlayReturnTimer.current = setTimeout(() => {
        overlayReturnTimer.current = null;
        if (
          navigationRef.getCurrentRoute()?.key === returnRouteKey &&
          overlayReturnRouteKey.current === returnRouteKey
        ) {
          overlayReturnRouteKey.current = null;
          if (activeItem) {
            showProduct();
          }
        }
      }, Platform.OS === 'android' ? 300 : 0);
    } else if (
      overlayReturnTimer.current &&
      currentRouteKey !== overlayReturnRouteKey.current
    ) {
      clearTimeout(overlayReturnTimer.current);
      overlayReturnTimer.current = null;
      overlayReturnRouteKey.current = null;
    }
  };

  const pushWithOverlayHidden = (routeName: string, params?: ParamListBase[string]) => {
    if (overlayReturnTimer.current) {
      clearTimeout(overlayReturnTimer.current);
      overlayReturnTimer.current = null;
    }
    overlayReturnRouteKey.current = activeItem
      ? navigationRef.getCurrentRoute()?.key ?? null
      : null;
    hideProduct();
    navigationRef.dispatch(StackActions.push(routeName, params));
  };

  return (
    <>
      <NavigationContainer
        ref={navigationRef}
        theme={NAVIGATION_THEME}
        onReady={syncAuthenticationState}
        onStateChange={handleNavigationStateChange}
      >
        <RootNavigation />
      </NavigationContainer>
      <SharedTransitionOverlay
        onNavigateToCart={() => pushWithOverlayHidden('CartScreen')}
        onNavigateToShop={(shop) => pushWithOverlayHidden('ShopDetailsScreen', { shop })}
        onNavigateToReviews={(item) =>
          pushWithOverlayHidden('ReviewsScreen', { item })
        }
      />
    </>
  );
}

export default App;
