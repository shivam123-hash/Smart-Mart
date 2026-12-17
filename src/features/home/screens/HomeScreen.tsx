import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import LocalizedText from '../../../shared/i18n/LocalizedText';
import {
  View,
  StyleSheet,
  ScrollView,
  Image,
  Dimensions,
  StatusBar,
  Animated,
  Modal,
  TouchableWithoutFeedback,
  FlatList,
  NativeSyntheticEvent,
  NativeScrollEvent,
  type ListRenderItemInfo,
  RefreshControl,
  Linking,
} from 'react-native';
import TouchableOpacity from '../../../shared/components/AnimatedTouchableOpacity';
import Icon from '@react-native-vector-icons/feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getApiErrorMessage, resolveMediaUrl } from '../../../shared/api/apiClient';
import { useFeedback } from '../../../shared/components/feedback/FeedbackProvider';
import { SharedProductCard } from '../../../shared/components/sharedTransition';
import { HomeSkeleton, useHomeEntranceAnimation, AnimatedSectionWrapper } from '../components/animations';
import { useAuth } from '../../auth/context/AuthContext';
import { useCart } from '../../cart/context/CartContext';
import {
  formatPaiseToRupees,
  getCategoryImage,
  homeApi,
  mapMarketProductToCard,
  PublicBanner,
  PublicCoupon,
} from '../services/homeApi';
import { ordersApi, resolveOrderItemImage } from '../../orders/services/ordersApi';
import { addressApi } from '../../account/services/addressApi';
import { getCurrentDeviceLocation } from '../../../shared/services/deviceLocation';

const { width } = Dimensions.get('window');
const BANNER_WIDTH = width - 32;

// Orders fetched so that a delivered one can still be found when the newest ones are in progress.
const RECENT_ORDERS_FETCH_LIMIT = 10;
const REORDER_PREVIEW_LIMIT = 3;

// Only categories kept as fallback data
const CATEGORIES = [
  { id: '1', name: 'Fresh\nFruits', aisleKey: 'fruits', image: getCategoryImage('fruits') },
  { id: '2', name: 'Fresh\nVegetables', aisleKey: 'vegetables', image: getCategoryImage('vegetables') },
  { id: '3', name: 'Dairy &\nEggs', aisleKey: 'dairy', image: getCategoryImage('dairy') },
  { id: '4', name: 'Bakery', aisleKey: 'bakery', image: getCategoryImage('bakery') },
  { id: '5', name: 'Beverages', aisleKey: 'beverages', image: getCategoryImage('beverages') },
  { id: '6', name: 'Snacks &\nNamkeen', aisleKey: 'snacks', image: getCategoryImage('snacks') },
  { id: '7', name: 'Staples &\nGrains', aisleKey: 'staples', image: getCategoryImage('staples') },
  { id: '8', name: 'Frozen\nFoods', aisleKey: 'frozen', image: getCategoryImage('frozen') },
  { id: '9', name: 'Home &\nElectronics', aisleKey: 'electronics', image: getCategoryImage('electronics') },
];

interface HomeOfferBanner {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  ctaLabel?: string;
  couponCode?: string;
  aisleKey: string;
  image: string;
  link?: PublicBanner['link'];
}

// Visual artwork backdrop themes paired dynamically with live GET /coupons offers
const BANNER_THEMES = [
  {
    title: 'Fresh Produce Savings',
    aisleKey: 'fruits',
    image: 'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=800&q=80',
  },
  {
    title: 'Daily Essentials Offer',
    aisleKey: 'dairy',
    image: 'https://images.unsplash.com/photo-1628088062854-d1870b4553da?auto=format&fit=crop&w=800&q=80',
  },
  {
    title: 'Snacks & Treat Deals',
    aisleKey: 'snacks',
    image: 'https://images.unsplash.com/photo-1621939514649-280e2ee25f60?auto=format&fit=crop&w=800&q=80',
  },
  {
    title: 'Pantry & Staples Value',
    aisleKey: 'staples',
    image: 'https://images.unsplash.com/photo-1586201375761-83865001e31c?auto=format&fit=crop&w=800&q=80',
  },
  {
    title: 'Cool Drinks & Beverages',
    aisleKey: 'beverages',
    image: 'https://images.unsplash.com/photo-1622483767028-3f66f32aef97?auto=format&fit=crop&w=800&q=80',
  },
];

type HomeProductCard = {
  id: string;
  name: string;
  size: string;
  price: string;
  originalPrice: string;
  image: string;
  vendorId?: string;
  store?: { id: string; storeName: string; slug: string };
};

type HomeSavedAddress = {
  id: string;
  type: string;
  address: string;
  isDefault: boolean;
};

const isDeliveredOrder = (order: { status?: string | null }) =>
  String(order.status ?? '').toLowerCase() === 'delivered';

const isExpectedReorderRejection = (reason: unknown) =>
  (reason as { status?: number } | null | undefined)?.status === 409;

const HomeScreen = ({ navigation }: any) => {
  const { isAuthenticated, user } = useAuth();
  const { showToast } = useFeedback();
  const isCustomer = isAuthenticated && user?.role === 'customer';
  const { itemCount } = useCart();
  const cartBadgeScale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (itemCount <= 0) return;
    Animated.sequence([
      Animated.spring(cartBadgeScale, {
        toValue: 1.25,
        friction: 4,
        tension: 200,
        useNativeDriver: true,
      }),
      Animated.spring(cartBadgeScale, {
        toValue: 1,
        friction: 5,
        tension: 150,
        useNativeDriver: true,
      }),
    ]).start();
  }, [cartBadgeScale, itemCount]);

  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showAddressDropdown, setShowAddressDropdown] = useState(false);
  const [addresses, setAddresses] = useState<HomeSavedAddress[]>([]);
  const [selectedAddress, setSelectedAddress] = useState<HomeSavedAddress>({
    id: '',
    type: 'Location',
    address: 'Select delivery address',
    isDefault: false,
  });
  const [categories, setCategories] = useState(CATEGORIES);
  const [offers, setOffers] = useState<HomeOfferBanner[]>([]);
  const [bestDeals, setBestDeals] = useState<HomeProductCard[]>([]);
  const [nearbyProducts, setNearbyProducts] = useState<HomeProductCard[]>([]);
  const [orderAgainProducts, setOrderAgainProducts] = useState<HomeProductCard[]>([]);

  const activeBannerIndexRef = useRef(0);
  const isBannerInteractingRef = useRef(false);
  const bannerListRef = useRef<FlatList>(null);
  const scrollX = useRef(new Animated.Value(0)).current;
  const lastLoadAt = useRef(0);

  const dropdownAnim = useRef(new Animated.Value(0)).current;
  const dropdownScale = useRef(new Animated.Value(0.95)).current;

  // ---------- Data loading ----------
  const loadHomeData = useCallback(
    async (isRefresh = false) => {
      if (!isRefresh) {
        setIsLoading(true);
      }
      lastLoadAt.current = Date.now();

      try {
        const coords = await getCurrentDeviceLocation().catch(() => null);
        const [productsRes, storesRes, bannersRes, couponsRes, addressesRes, ordersRes] = await Promise.allSettled([
          homeApi.getMarketProducts(12, undefined, coords ?? undefined),
          homeApi.getStores(5, coords ?? undefined),
          homeApi.getBanners({ placement: 'home', limit: 10 }),
          homeApi.getPublicCoupons(),
          isCustomer ? homeApi.getAddresses() : Promise.resolve(null),
          isCustomer ? homeApi.getRecentOrders(RECENT_ORDERS_FETCH_LIMIT) : Promise.resolve(null),
        ]);

        const failures: unknown[] = [];
        if (productsRes.status === 'rejected') failures.push(productsRes.reason);
        if (storesRes.status === 'rejected') failures.push(storesRes.reason);
        if (addressesRes.status === 'rejected') failures.push(addressesRes.reason);
        if (ordersRes.status === 'rejected') failures.push(ordersRes.reason);

        if (failures.length > 0) {
          showToast(
            `Some home content could not be loaded. ${getApiErrorMessage(failures[0])}`,
            'error',
          );
        }

        if (bannersRes.status === 'fulfilled' && bannersRes.value.data.length > 0) {
          const mappedBanners: HomeOfferBanner[] = bannersRes.value.data.slice(0, 8).map((banner: PublicBanner, idx: number) => {
            const template = BANNER_THEMES[idx % BANNER_THEMES.length];
            return {
              id: banner.id,
              title: banner.title,
              subtitle: banner.subtitle || 'Featured offer from SmartMartKart',
              badge: banner.link?.type === 'coupon' && banner.link.value ? banner.link.value : 'FEATURED',
              ctaLabel: banner.ctaLabel || 'Explore',
              couponCode: banner.link?.type === 'coupon' ? banner.link.value ?? undefined : undefined,
              aisleKey: banner.link?.aisleKey || template.aisleKey,
              image: resolveMediaUrl(banner.imageUrl) || banner.imageUrl || template.image,
              link: banner.link,
            };
          });
          setOffers(mappedBanners);
        } else if (couponsRes.status === 'fulfilled' && couponsRes.value.data.length > 0) {
          const mappedOffers = couponsRes.value.data.slice(0, 5).map((coupon: PublicCoupon, idx: number) => {
            const template = BANNER_THEMES[idx % BANNER_THEMES.length];
            const discountText =
              coupon.type === 'percent'
                ? `${coupon.value}% OFF`
                : `FLAT ₹${Math.round(coupon.value / 100)} OFF`;
            const minOrderText =
              coupon.minOrder > 0
                ? ` on orders above ₹${Math.round(coupon.minOrder / 100)}`
                : '';
            const maxCapText =
              coupon.maxDiscount && coupon.type === 'percent'
                ? ` (up to ₹${Math.round(coupon.maxDiscount / 100)})`
                : '';
            return {
              id: coupon.code || String(idx + 1),
              title: template.title,
              subtitle: coupon.description || `Save ${discountText}${maxCapText}${minOrderText}`,
              badge: discountText.toUpperCase(),
              ctaLabel: 'Shop Now',
              couponCode: coupon.code,
              aisleKey: template.aisleKey,
              image: template.image,
            };
          });
          setOffers(mappedOffers);
        } else if (bannersRes.status === 'fulfilled' || couponsRes.status === 'fulfilled') {
          setOffers([]);
        }

        if (productsRes.status === 'fulfilled' && productsRes.value.data.length > 0) {
          const rawProducts = productsRes.value.data;

          const bestDealsList = [...rawProducts]
            .sort((a, b) => (b.discountPct ?? 0) - (a.discountPct ?? 0))
            .slice(0, 6)
            .map(mapMarketProductToCard);

          const nearbyList = [...rawProducts]
            .sort(
              (a, b) =>
                (a.store?.distanceKm ?? Number.MAX_SAFE_INTEGER) -
                (b.store?.distanceKm ?? Number.MAX_SAFE_INTEGER),
            )
            .slice(0, 6)
            .map(mapMarketProductToCard);

          setBestDeals(bestDealsList);
          setNearbyProducts(nearbyList);
        }

        if (storesRes.status === 'fulfilled' && storesRes.value.data.length > 0) {
          const topStoreId = storesRes.value.data[0].id;
          try {
            const aisleGroups = await homeApi.getStoreCategories(topStoreId);
            const flattened = aisleGroups.flatMap((group) =>
              group.categories.map((cat) => ({
                id: cat.id,
                name: cat.name,
                aisleKey: group.aisleKey,
                image: getCategoryImage(group.aisleKey, cat.slug, cat.imageUrl),
              })),
            );
            if (flattened.length > 0) {
              setCategories(flattened);
            }
          } catch (error) {
            showToast(
              `Could not load store categories. ${getApiErrorMessage(error)}`,
              'error',
            );
          }
        }

        if (
          addressesRes.status === 'fulfilled' &&
          Array.isArray(addressesRes.value) &&
          addressesRes.value.length > 0
        ) {
          const mappedAddresses = addressesRes.value.map((addr) => ({
            id: addr.id,
            type: addr.label || 'Address',
            address: [addr.line1, addr.city, addr.state, addr.pincode]
              .filter(Boolean)
              .join(', '),
            isDefault: Boolean(addr.isDefault),
          }));
          setAddresses(mappedAddresses);
          setSelectedAddress(
            mappedAddresses.find((a) => a.isDefault) ?? mappedAddresses[0],
          );
        }

        if (
          ordersRes.status === 'fulfilled' &&
          ordersRes.value &&
          ordersRes.value.data.length > 0
        ) {
          const deliveredOrders = ordersRes.value.data
            .filter(isDeliveredOrder)
            .slice(0, REORDER_PREVIEW_LIMIT);

          const previews = await Promise.allSettled(
            deliveredOrders.map((order) => ordersApi.getReorderPreview(order.id)),
          );

          const failedPreview = previews.find(
            (result) =>
              result.status === 'rejected' && !isExpectedReorderRejection(result.reason),
          );
          if (failedPreview?.status === 'rejected') {
            showToast(
              `Some reorder suggestions could not be loaded. ${getApiErrorMessage(failedPreview.reason)}`,
              'error',
            );
          }

          const seenProductIds = new Set<string>();
          const orderItems: HomeProductCard[] = [];

          for (const previewResult of previews) {
            if (previewResult.status !== 'fulfilled') continue;
            const preview = previewResult.value;
            for (const line of preview.lines || []) {
              if (!line.available || seenProductIds.has(line.productId)) continue;
              seenProductIds.add(line.productId);

              const pricePaise = line.product?.price ?? 0;
              const mrpPaise = line.product?.mrp ?? pricePaise;

              orderItems.push({
                id: line.productId,
                name: line.name,
                size: line.unit || '1 pc',
                price: formatPaiseToRupees(pricePaise),
                originalPrice: formatPaiseToRupees(mrpPaise),
                image: resolveOrderItemImage(line.image || line.product?.images?.[0]),
                vendorId: preview.store?.id,
                store: preview.store
                  ? {
                      id: preview.store.id,
                      storeName: preview.store.storeName,
                      slug: preview.store.slug,
                    }
                  : undefined,
              });
            }
          }

          if (orderItems.length > 0) {
            setOrderAgainProducts(orderItems.slice(0, 6));
          }
        }
      } catch (error) {
        showToast(
          `Could not finish loading the home screen. ${getApiErrorMessage(error)}`,
          'error',
        );
      } finally {
        setIsLoading(false);
        setRefreshing(false);
      }
    },
    [isCustomer, showToast],
  );

  // Load only once on mount (and when isCustomer changes)
  useEffect(() => {
    loadHomeData(false);
  }, [loadHomeData]);

  // Pull-to-refresh
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadHomeData(true);
  }, [loadHomeData]);

  // Auto-scroll banners
  useEffect(() => {
    if (isLoading || offers.length <= 1) return;

    const interval = setInterval(() => {
      if (isBannerInteractingRef.current) return;
      const nextIndex = (activeBannerIndexRef.current + 1) % offers.length;
      activeBannerIndexRef.current = nextIndex;
      bannerListRef.current?.scrollToIndex({
        index: nextIndex,
        animated: true,
      });
    }, 4500);

    return () => clearInterval(interval);
  }, [isLoading, offers.length]);

  const handleSelectBanner = useCallback((index: number) => {
    activeBannerIndexRef.current = index;
    bannerListRef.current?.scrollToIndex({
      index,
      animated: true,
    });
  }, []);

  useEffect(() => {
    if (showAddressDropdown) {
      Animated.parallel([
        Animated.spring(dropdownAnim, {
          toValue: 1,
          friction: 8,
          tension: 60,
          useNativeDriver: true,
        }),
        Animated.spring(dropdownScale, {
          toValue: 1,
          friction: 7,
          tension: 50,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(dropdownAnim, {
          toValue: 0,
          duration: 180,
          useNativeDriver: true,
        }),
        Animated.timing(dropdownScale, {
          toValue: 0.95,
          duration: 180,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [dropdownAnim, dropdownScale, showAddressDropdown]);

  const insets = useSafeAreaInsets();

  const { headerStyle, getCategoryStyle, getSectionStyle, isHeaderLanded } =
    useHomeEntranceAnimation(isLoading, 9, insets.top);

  const handleSelectAddress = (addr: HomeSavedAddress) => {
    const previousAddress = selectedAddress;
    setSelectedAddress(addr);
    setShowAddressDropdown(false);
    if (isAuthenticated && addr.id) {
      addressApi.updateAddress(addr.id, { isDefault: true }).catch((error) => {
        setSelectedAddress(previousAddress);
        showToast(
          `Could not save your selected address. ${getApiErrorMessage(error)}`,
          'error',
        );
      });
    }
  };

  const offersLengthRef = useRef(offers.length);
  offersLengthRef.current = offers.length;

  const onBannerScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const slideWidth = event.nativeEvent.layoutMeasurement.width;
    if (!slideWidth) return;
    const offset = event.nativeEvent.contentOffset.x;
    const index = Math.round(offset / slideWidth);
    if (index >= 0 && index < offersLengthRef.current && activeBannerIndexRef.current !== index) {
      activeBannerIndexRef.current = index;
    }
  }, []);

  const onBannerScrollEvent = useMemo(
    () =>
      Animated.event(
        [{ nativeEvent: { contentOffset: { x: scrollX } } }],
        { useNativeDriver: true, listener: onBannerScroll },
      ),
    [onBannerScroll, scrollX],
  );

  const onBannerMomentumScrollEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      isBannerInteractingRef.current = false;
      onBannerScroll(event);
    },
    [onBannerScroll],
  );

  const onBannerScrollBeginDrag = useCallback(() => {
    isBannerInteractingRef.current = true;
  }, []);

  const onBannerScrollEndDrag = useCallback(() => {
    isBannerInteractingRef.current = false;
  }, []);

  const getBannerItemLayout = useCallback(
    (_data: ArrayLike<HomeOfferBanner> | null | undefined, index: number) => ({
      length: width,
      offset: width * index,
      index,
    }),
    [],
  );

  const getOfferKey = useCallback((item: HomeOfferBanner) => item.id, []);

  const renderOffer = useCallback(
    ({ item, index }: ListRenderItemInfo<HomeOfferBanner>) => {
      const inputRange = [(index - 1) * width, index * width, (index + 1) * width];
      const scale = scrollX.interpolate({
        inputRange,
        outputRange: [0.95, 1, 0.95],
        extrapolate: 'clamp',
      });
      const opacity = scrollX.interpolate({
        inputRange,
        outputRange: [0.85, 1, 0.85],
        extrapolate: 'clamp',
      });
      const imageParallax = scrollX.interpolate({
        inputRange,
        outputRange: [-16, 0, 16],
        extrapolate: 'clamp',
      });
      const textParallax = scrollX.interpolate({
        inputRange,
        outputRange: [14, 0, -14],
        extrapolate: 'clamp',
      });

      return (
        <View style={{ width, alignItems: 'center' }}>
          <Animated.View style={[styles.bannerCard, { opacity, transform: [{ scale }] }]}>
            <TouchableOpacity
              activeOpacity={0.92}
              style={{ flex: 1 }}
              onPress={() => {
                const link = item.link;
                if (!link || link.type === 'category') {
                  navigation.navigate('ProductListScreen', {
                    title: item.title,
                    aisleKey: link?.aisleKey || item.aisleKey,
                  });
                } else if (link.type === 'store' && link.value) {
                  navigation.navigate('ShopDetailsScreen', {
                    shop: {
                      id: link.value,
                      slug: link.storeSlug || undefined,
                      storeName: item.title,
                    },
                  });
                } else if (link.type === 'product' && link.value) {
                  navigation.navigate('ProductDetailsScreen', {
                    product: { id: link.value, name: item.title },
                  });
                } else if (link.type === 'coupon' && link.value) {
                  showToast(`Apply coupon ${link.value} in your cart!`, 'success');
                  navigation.navigate('Cart');
                } else if (link.type === 'url' && link.value?.startsWith('https://')) {
                  void Linking.openURL(link.value).catch(() => {});
                }
              }}
            >
              <Animated.Image
                source={{ uri: item.image }}
                style={[
                  styles.bannerImage,
                  { transform: [{ scale: 1.12 }, { translateX: imageParallax }] },
                ]}
                resizeMode="cover"
              />
              <View style={styles.bannerOverlay}>
                <Animated.View style={{ transform: [{ translateX: textParallax }] }}>
                  <View style={styles.bannerTopRow}>
                    <View style={styles.bannerTag}>
                      <LocalizedText style={styles.bannerTagText}>{item.badge}</LocalizedText>
                    </View>
                    <View style={styles.bannerCtaPill}>
                      <LocalizedText style={styles.bannerCtaText}>
                        {item.ctaLabel || 'Shop Now'}
                      </LocalizedText>
                      <Icon name="arrow-right" size={11} color="#1A632C" />
                    </View>
                  </View>
                  <LocalizedText style={styles.bannerTitle}>{item.title}</LocalizedText>
                  <LocalizedText style={styles.bannerSubtitle} numberOfLines={2}>
                    {item.subtitle}
                  </LocalizedText>
                  {item.couponCode ? (
                    <View style={styles.bannerCodeRow}>
                      <Icon name="tag" size={11} color="#b9ef5b" />
                      <LocalizedText style={styles.bannerCodeText}>
                        {`Use code: ${item.couponCode}`}
                      </LocalizedText>
                    </View>
                  ) : null}
                </Animated.View>
              </View>
            </TouchableOpacity>
          </Animated.View>
        </View>
      );
    },
    [navigation, scrollX, showToast],
  );

  const renderEmptySection = (
    iconName: React.ComponentProps<typeof Icon>['name'],
    message: string,
  ) => (
    <View style={styles.emptySectionCard}>
      <Icon name={iconName} size={18} color="#258B3E" style={styles.emptySectionIcon} />
      <LocalizedText style={styles.emptySectionText}>{message}</LocalizedText>
    </View>
  );

  if (isLoading) {
    return <HomeSkeleton />;
  }

  return (
    <View
      style={[
        styles.rootContainer,
        { backgroundColor: isHeaderLanded ? '#258B3E' : '#ffffff' },
      ]}
    >
      <StatusBar barStyle={isHeaderLanded ? 'light-content' : 'dark-content'} />
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: 92 + insets.bottom },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="#258B3E"
            colors={['#258B3E']}
          />
        }
      >
        {/* Curved Green Header */}
        <Animated.View
          style={[styles.curvedHeader, { paddingTop: insets.top + 8 }, headerStyle]}
        >
          <View style={styles.headerTop}>
            <TouchableOpacity
              style={styles.locationContainer}
              activeOpacity={0.85}
              onPress={() => setShowAddressDropdown(true)}
            >
              <View style={styles.locationIconWrapper}>
                <Icon name="map-pin" size={18} color="#ffffff" />
              </View>
              <View style={styles.addressWrapper}>
                <View style={styles.homeRow}>
                  <LocalizedText style={styles.homeText}>{selectedAddress.type}</LocalizedText>
                  <Icon
                    name={showAddressDropdown ? 'chevron-up' : 'chevron-down'}
                    size={18}
                    color="#ffffff"
                    style={styles.chevron}
                  />
                </View>
                <LocalizedText style={styles.addressText} numberOfLines={1}>
                  {selectedAddress.address}
                </LocalizedText>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.cartIconWrapper}
              activeOpacity={0.85}
              onPress={() => navigation.navigate('CartScreen')}
            >
              <View style={styles.cartButton}>
                <Icon name="shopping-bag" size={20} color="#1a1a1a" />
                <Animated.View
                  style={[styles.cartBadge, { transform: [{ scale: cartBadgeScale }] }]}
                >
                  <LocalizedText style={styles.cartBadgeText}>{String(itemCount)}</LocalizedText>
                </Animated.View>
              </View>
            </TouchableOpacity>
          </View>

          <View style={styles.searchSection}>
            <TouchableOpacity
              style={styles.searchBar}
              activeOpacity={0.9}
              onPress={() => navigation.navigate('SearchAndFilterScreen')}
            >
              <Icon name="search" size={18} color="#7a7a7a" style={styles.searchIcon} />
              <LocalizedText style={styles.searchPlaceholder}>Search</LocalizedText>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.filterButton}
              activeOpacity={0.85}
              onPress={() =>
                navigation.navigate('SearchAndFilterScreen', { openFilters: true })
              }
            >
              <Icon name="sliders" size={18} color="#258B3E" />
            </TouchableOpacity>
          </View>
        </Animated.View>

        {/* Offers / Banner */}
        {offers.length > 0 ? (
          <AnimatedSectionWrapper animStyle={getSectionStyle(0)}>
            <View style={styles.bannerContainer}>
              <Animated.FlatList
                ref={bannerListRef}
                data={offers}
                horizontal
                pagingEnabled
                decelerationRate="fast"
                snapToInterval={width}
                snapToAlignment="center"
                disableIntervalMomentum
                initialNumToRender={offers.length}
                maxToRenderPerBatch={offers.length}
                windowSize={Math.max(2, offers.length)}
                removeClippedSubviews={false}
                showsHorizontalScrollIndicator={false}
                onScroll={onBannerScrollEvent}
                onScrollBeginDrag={onBannerScrollBeginDrag}
                onScrollEndDrag={onBannerScrollEndDrag}
                onMomentumScrollEnd={onBannerMomentumScrollEnd}
                scrollEventThrottle={16}
                getItemLayout={getBannerItemLayout}
                keyExtractor={getOfferKey}
                renderItem={renderOffer}
              />

              {offers.length > 1 ? (
                <View style={styles.paginationContainer}>
                  <View style={styles.paginationTrack}>
                    {offers.map((_, index) => (
                      <TouchableOpacity
                        key={index}
                        onPress={() => handleSelectBanner(index)}
                        hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                        activeOpacity={0.8}
                        style={styles.paginationDotHit}
                      >
                        <View style={styles.paginationDot} />
                      </TouchableOpacity>
                    ))}
                    <Animated.View
                      pointerEvents="none"
                      style={[
                        styles.paginationActivePill,
                        {
                          transform: [
                            {
                              translateX: scrollX.interpolate({
                                inputRange: offers.map((_, i) => i * width),
                                outputRange: offers.map((_, i) => i * 16),
                                extrapolate: 'clamp',
                              }),
                            },
                          ],
                        },
                      ]}
                    />
                  </View>
                </View>
              ) : null}
            </View>
          </AnimatedSectionWrapper>
        ) : null}

        {/* Shop By Category */}
        <View style={styles.sectionHeader}>
          <LocalizedText style={styles.sectionTitle}>Shop By Category</LocalizedText>
          <TouchableOpacity
            onPress={() => {
              navigation.navigate('CategoryListScreen', {
                title: 'All Categories',
                products: categories,
              });
            }}
          >
            <LocalizedText style={styles.seeAllText}>See All</LocalizedText>
          </TouchableOpacity>
        </View>

        {categories.length === 0 ? (
          renderEmptySection('grid', 'No categories found')
        ) : (
          <View style={styles.categoryGrid}>
            {categories.slice(0, 8).map((item, index) => (
              <Animated.View
                key={item.id}
                style={[styles.categoryItemWrapper, getCategoryStyle(index)]}
              >
                <TouchableOpacity
                  style={styles.categoryItem}
                  activeOpacity={0.8}
                  onPress={() => {
                    navigation.navigate('ProductListScreen', {
                      title: item.name.replace('\n', ' '),
                      aisleKey: item.aisleKey,
                    });
                  }}
                >
                  <View style={styles.categoryImageContainer}>
                    <Image
                      source={{ uri: item.image }}
                      style={styles.categoryImage}
                      resizeMode="contain"
                    />
                  </View>
                  <LocalizedText style={styles.categoryText}>{item.name}</LocalizedText>
                </TouchableOpacity>
              </Animated.View>
            ))}
          </View>
        )}

        {/* Best Deal */}
        <AnimatedSectionWrapper animStyle={getSectionStyle(1)}>
          <View style={styles.sectionHeader}>
            <LocalizedText style={styles.sectionTitle}>Best Deal</LocalizedText>
            <TouchableOpacity
              onPress={() => {
                navigation.navigate('ProductListScreen', {
                  title: 'Best Deal',
                  products: bestDeals,
                });
              }}
            >
              <LocalizedText style={styles.seeAllText}>See All</LocalizedText>
            </TouchableOpacity>
          </View>
          {bestDeals.length === 0 ? (
            renderEmptySection('percent', 'No best deal products found')
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.horizontalList}
            >
              {bestDeals.map((item) => (
                <SharedProductCard key={item.id} item={item} />
              ))}
            </ScrollView>
          )}
        </AnimatedSectionWrapper>

        {/* Near by you */}
        <AnimatedSectionWrapper animStyle={getSectionStyle(2)}>
          <View style={styles.sectionHeader}>
            <LocalizedText style={styles.sectionTitle}>Near by you</LocalizedText>
            <TouchableOpacity
              onPress={() => {
                navigation.navigate('ProductListScreen', {
                  title: 'Near By You',
                  products: nearbyProducts,
                });
              }}
            >
              <LocalizedText style={styles.seeAllText}>See All</LocalizedText>
            </TouchableOpacity>
          </View>
          {nearbyProducts.length === 0 ? (
            renderEmptySection('map-pin', 'No nearby products found')
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.horizontalList}
            >
              {nearbyProducts.map((item) => (
                <SharedProductCard key={item.id} item={item} />
              ))}
            </ScrollView>
          )}
        </AnimatedSectionWrapper>

        {/* Order Again */}
        <AnimatedSectionWrapper animStyle={getSectionStyle(3)}>
          <View style={styles.sectionHeader}>
            <LocalizedText style={styles.sectionTitle}>Order Again</LocalizedText>
            <TouchableOpacity
              onPress={() => {
                navigation.navigate('ProductListScreen', {
                  title: 'Order Again',
                  products: orderAgainProducts,
                });
              }}
            >
              <LocalizedText style={styles.seeAllText}>See All</LocalizedText>
            </TouchableOpacity>
          </View>
          {orderAgainProducts.length === 0 ? (
            renderEmptySection('rotate-ccw', 'No products found to order again')
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.horizontalList}
            >
              {orderAgainProducts.map((item) => (
                <SharedProductCard key={item.id} item={item} />
              ))}
            </ScrollView>
          )}
        </AnimatedSectionWrapper>

        <View style={{ height: 20 }} />
      </ScrollView>

      {/* Address Dropdown */}
      <Modal
        transparent
        visible={showAddressDropdown}
        animationType="none"
        statusBarTranslucent
        onRequestClose={() => setShowAddressDropdown(false)}
      >
        <TouchableWithoutFeedback onPress={() => setShowAddressDropdown(false)}>
          <View style={styles.dropdownOverlay}>
            <TouchableWithoutFeedback>
              <Animated.View
                style={[
                  styles.dropdownContainer,
                  {
                    top: insets.top + 70,
                    opacity: dropdownAnim,
                    transform: [
                      { scale: dropdownScale },
                      {
                        translateY: dropdownAnim.interpolate({
                          inputRange: [0, 1],
                          outputRange: [-12, 0],
                        }),
                      },
                    ],
                  },
                ]}
              >
                <View style={styles.dropdownArrow} />
                <LocalizedText style={styles.dropdownTitle}>Select Delivery Address</LocalizedText>

                {addresses.map((addr) => {
                  const isSelected = selectedAddress.id === addr.id;
                  return (
                    <TouchableOpacity
                      key={addr.id}
                      style={[styles.dropdownItem, isSelected && styles.dropdownItemSelected]}
                      activeOpacity={0.8}
                      onPress={() => handleSelectAddress(addr)}
                    >
                      <View style={styles.dropdownItemLeft}>
                        <View
                          style={[
                            styles.dropdownRadio,
                            isSelected && styles.dropdownRadioSelected,
                          ]}
                        >
                          {isSelected && <View style={styles.dropdownRadioInner} />}
                        </View>
                        <View style={{ flex: 1 }}>
                          <View style={styles.dropdownTypeRow}>
                            <LocalizedText style={styles.dropdownType}>{addr.type}</LocalizedText>
                            {addr.isDefault && (
                              <View style={styles.dropdownDefaultBadge}>
                                <LocalizedText style={styles.dropdownDefaultText}>
                                  Default
                                </LocalizedText>
                              </View>
                            )}
                          </View>
                          <LocalizedText style={styles.dropdownAddress} numberOfLines={2}>
                            {addr.address}
                          </LocalizedText>
                        </View>
                      </View>
                    </TouchableOpacity>
                  );
                })}

                <TouchableOpacity
                  style={styles.manageAddressesBtn}
                  activeOpacity={0.8}
                  onPress={() => {
                    setShowAddressDropdown(false);
                    navigation.navigate('AddressScreen');
                  }}
                >
                  <Icon name="plus" size={16} color="#258B3E" style={{ marginRight: 8 }} />
                  <LocalizedText style={styles.manageAddressesText}>
                    Manage Addresses
                  </LocalizedText>
                </TouchableOpacity>
              </Animated.View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  rootContainer: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  scrollContent: {
    flexGrow: 1,
    backgroundColor: '#ffffff',
  },
  curvedHeader: {
    backgroundColor: '#258B3E',
    borderBottomLeftRadius: 36,
    borderBottomRightRadius: 36,
    paddingHorizontal: 20,
    paddingBottom: 22,
    marginBottom: 15,
    shadowColor: '#258B3E',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 8,
  },
  headerTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  locationContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  locationIconWrapper: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  addressWrapper: {
    flex: 1,
  },
  homeRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  homeText: {
    fontSize: 18,
    fontFamily: 'Poppins-Bold',
    color: '#ffffff',
    marginRight: 4,
  },
  chevron: {
    marginTop: 2,
  },
  addressText: {
    fontSize: 12,
    fontFamily: 'Poppins-Regular',
    color: 'rgba(255, 255, 255, 0.9)',
    marginTop: -1,
  },
  cartIconWrapper: {
    padding: 2,
  },
  cartButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#ffffff',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    elevation: 4,
    position: 'relative',
  },
  cartBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    backgroundColor: '#ff4d4f',
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: '#ffffff',
  },
  cartBadgeText: {
    color: '#ffffff',
    fontSize: 10,
    fontFamily: 'Poppins-Bold',
  },
  searchSection: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 16,
    paddingHorizontal: 15,
    marginRight: 12,
    height: 50,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 3,
  },
  searchIcon: {
    marginRight: 10,
  },
  searchPlaceholder: {
    flex: 1,
    fontSize: 15,
    fontFamily: 'Poppins-Regular',
    color: '#9e9e9e',
  },
  filterButton: {
    width: 50,
    height: 50,
    backgroundColor: '#ffffff',
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 3,
  },

  // Banner
  bannerContainer: {
    marginBottom: 16,
  },
  bannerCard: {
    width: BANNER_WIDTH,
    height: 158,
    borderRadius: 22,
    overflow: 'hidden',
    backgroundColor: '#1A632C',
    position: 'relative',
    shadowColor: '#0f3d1a',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 10,
    elevation: 6,
  },
  bannerImage: {
    width: '100%',
    height: '100%',
    position: 'absolute',
  },
  bannerOverlay: {
    flex: 1,
    backgroundColor: 'rgba(10, 26, 15, 0.54)',
    padding: 18,
    justifyContent: 'flex-end',
  },
  bannerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  bannerTag: {
    backgroundColor: '#258B3E',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 7,
    alignSelf: 'flex-start',
  },
  bannerTagText: {
    fontSize: 9,
    fontFamily: 'Poppins-Bold',
    color: '#ffffff',
    letterSpacing: 0.5,
  },
  bannerCtaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 14,
  },
  bannerCtaText: {
    fontSize: 10,
    fontFamily: 'Poppins-Bold',
    color: '#1A632C',
  },
  bannerTitle: {
    fontSize: 18,
    fontFamily: 'Poppins-Bold',
    color: '#ffffff',
    marginBottom: 2,
  },
  bannerSubtitle: {
    fontSize: 12,
    fontFamily: 'Poppins-Regular',
    color: 'rgba(255,255,255,0.9)',
  },
  bannerCodeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    gap: 5,
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(15, 42, 24, 0.72)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 10,
  },
  bannerCodeText: {
    fontSize: 10,
    fontFamily: 'Poppins-SemiBold',
    color: '#b9ef5b',
  },
  paginationContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 10,
  },
  paginationTrack: {
    flexDirection: 'row',
    alignItems: 'center',
    position: 'relative',
  },
  paginationDotHit: {
    width: 16,
    height: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paginationDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: 'rgba(37, 139, 62, 0.28)',
  },
  paginationActivePill: {
    position: 'absolute',
    left: -3,
    top: 4.5,
    width: 22,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#258B3E',
  },

  // Sections
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    marginBottom: 12,
    marginTop: 10,
  },
  sectionTitle: {
    fontSize: 18,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
  },
  seeAllText: {
    fontSize: 14,
    fontFamily: 'Poppins-Medium',
    color: '#258B3E',
  },
  emptySectionCard: {
    marginHorizontal: 20,
    marginBottom: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: '#f6faf7',
    borderWidth: 1,
    borderColor: '#e4efe7',
    flexDirection: 'row',
    alignItems: 'center',
  },
  emptySectionIcon: {
    marginRight: 10,
  },
  emptySectionText: {
    flex: 1,
    fontSize: 13,
    fontFamily: 'Poppins-Regular',
    color: '#5e6860',
  },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 10,
    marginBottom: 10,
  },
  categoryItemWrapper: {
    width: '25%',
    alignItems: 'center',
    marginBottom: 20,
  },
  categoryItem: {
    width: '100%',
    alignItems: 'center',
  },
  categoryImageContainer: {
    width: 70,
    height: 70,
    backgroundColor: '#f8f8f8',
    borderRadius: 15,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  categoryImage: {
    width: 45,
    height: 45,
  },
  categoryText: {
    fontSize: 11,
    fontFamily: 'Poppins-Medium',
    color: '#1a1a1a',
    textAlign: 'center',
  },
  horizontalList: {
    paddingHorizontal: 15,
    paddingBottom: 20,
  },

  // Address Dropdown
  dropdownOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  dropdownContainer: {
    position: 'absolute',
    left: 16,
    right: 16,
    backgroundColor: '#ffffff',
    borderRadius: 20,
    paddingTop: 16,
    paddingBottom: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.15,
    shadowRadius: 20,
    elevation: 20,
  },
  dropdownArrow: {
    position: 'absolute',
    top: -8,
    left: 28,
    width: 16,
    height: 16,
    backgroundColor: '#ffffff',
    transform: [{ rotate: '45deg' }],
    borderTopLeftRadius: 4,
  },
  dropdownTitle: {
    fontSize: 14,
    fontFamily: 'Poppins-SemiBold',
    color: '#7a7a7a',
    paddingHorizontal: 18,
    marginBottom: 10,
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  dropdownItemSelected: {
    backgroundColor: '#EAF5ED',
  },
  dropdownItemLeft: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    flex: 1,
  },
  dropdownRadio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#c8c8c8',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
    marginTop: 2,
  },
  dropdownRadioSelected: {
    borderColor: '#258B3E',
  },
  dropdownRadioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#258B3E',
  },
  dropdownTypeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 2,
  },
  dropdownType: {
    fontSize: 15,
    fontFamily: 'Poppins-SemiBold',
    color: '#1a1a1a',
  },
  dropdownDefaultBadge: {
    backgroundColor: '#258B3E',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    marginLeft: 8,
  },
  dropdownDefaultText: {
    fontSize: 10,
    fontFamily: 'Poppins-Bold',
    color: '#ffffff',
  },
  dropdownAddress: {
    fontSize: 13,
    fontFamily: 'Poppins-Regular',
    color: '#7a7a7a',
    lineHeight: 18,
  },
  manageAddressesBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    marginTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#f0f0f0',
  },
  manageAddressesText: {
    fontSize: 14,
    fontFamily: 'Poppins-SemiBold',
    color: '#258B3E',
  },
});

export default HomeScreen;