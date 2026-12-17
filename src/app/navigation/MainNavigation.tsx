import React, { useCallback } from 'react';
import {
  createBottomTabNavigator,
  BottomTabBarProps,
} from '@react-navigation/bottom-tabs';
import Icon from '@react-native-vector-icons/feather';
import FloatingPillTabBar from './FloatingPillTabBar';
import { SMOOTH_TAB_SCREEN_OPTIONS } from './tabTransitionConfig';
import { useCart } from '../../features/cart/context/CartContext';
import HomeScreen from '../../features/home/screens/HomeScreen';
import CartScreen from '../../features/cart/screens/CartScreen';
import ProductListScreen from '../../features/catalog/screens/ProductListScreen';
import ProfileScreen from '../../features/account/screens/ProfileScreen';

const Tab = createBottomTabNavigator();

const SAMPLE_FAVOURITES: any[] = [];

type FeatherIconName = React.ComponentProps<typeof Icon>['name'];

const getCustomerTabIcon = (routeName: string): FeatherIconName => {
  if (routeName === 'Home') return 'home';
  if (routeName === 'Favorites') return 'heart';
  if (routeName === 'Cart') return 'shopping-bag';
  return 'user';
};

const MainNavigation = () => {
  const { itemCount } = useCart();

  const renderTabBar = useCallback(
    (props: BottomTabBarProps) => (
      <FloatingPillTabBar
        {...props}
        getIconName={getCustomerTabIcon}
        getBadgeCount={(routeName) => (routeName === 'Cart' ? itemCount : undefined)}
      />
    ),
    [itemCount],
  );

  return (
    <Tab.Navigator
      backBehavior="history"
      detachInactiveScreens={false}
      tabBar={renderTabBar}
      screenOptions={{
        headerShown: false,
        ...SMOOTH_TAB_SCREEN_OPTIONS,
      }}
    >
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen
        name="Favorites"
        component={ProductListScreen}
        options={{ tabBarLabel: 'Favourites' }}
        initialParams={{
          title: 'My Favourites',
          products: SAMPLE_FAVOURITES,
          isFavourites: true,
        }}
      />
      <Tab.Screen name="Cart" component={CartScreen} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
};

export default MainNavigation;
