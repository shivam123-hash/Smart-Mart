import React, { useEffect, useState } from 'react';
import LocalizedText from '../../../shared/i18n/LocalizedText';
import { View, StyleSheet, ScrollView, RefreshControl, StatusBar, Dimensions } from 'react-native';
import TouchableOpacity from '../../../shared/components/AnimatedTouchableOpacity';
import BackButton from '../../../shared/components/BackButton';
import Icon from '@react-native-vector-icons/feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getApiErrorMessage } from '../../../shared/api/apiClient';
import { SharedProductCard } from '../../../shared/components/sharedTransition';
import { ProductGridSkeleton } from '../../../shared/components/ShimmerSkeleton';
import { AnimatedCardEntrance } from '../../../shared/components/AnimatedCardEntrance';
import { homeApi, mapMarketProductToCard } from '../../home/services/homeApi';
import { useWishlist } from '../context/WishlistContext';
import { useCart } from '../../cart/context/CartContext';

const { width } = Dimensions.get('window');
const CARD_GAP = 12;
const HORIZONTAL_PADDING = 16;
const CARD_WIDTH = (width - HORIZONTAL_PADDING * 2 - CARD_GAP) / 2;

const FALLBACK_PRODUCTS: any[] = [];

const ProductListScreen = ({ route, navigation }: any) => {
  const insets = useSafeAreaInsets();

  const {
    title = 'All Products',
    products: initialProducts = FALLBACK_PRODUCTS,
    aisleKey,
    isFavourites = false, // ← pass true when opening as Favourites
  } = route?.params || {};

  const [products, setProducts] = useState(initialProducts);
  const [isLoading, setIsLoading] = useState(Boolean(aisleKey) && initialProducts.length === 0);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      if (isFavourites) {
        await refreshWishlist();
      } else {
        setRetryCount((c) => c + 1);
      }
    } finally {
      setRefreshing(false);
    }
  };
  const {
    items: wishlistItems,
    isLoading: wishlistLoading,
    loadError: wishlistError,
    toggleFavorite,
    refreshWishlist,
  } = useWishlist();
  const { itemCount } = useCart();

  useEffect(() => {
    if (isFavourites) {
      refreshWishlist();
    }
  }, [isFavourites, refreshWishlist]);

  const displayedProducts = isFavourites ? wishlistItems : products;

  useEffect(() => {
    if (!aisleKey) {
      return;
    }
    let active = true;
    setIsLoading(true);
    setProductsError(null);
    homeApi
      .getMarketProducts(20, aisleKey)
      .then((res) => {
        if (active && res.data.length > 0) {
          setProducts(res.data.map(mapMarketProductToCard));
        }
      })
      .catch((error) => {
        if (active) {
          setProductsError(
            getApiErrorMessage(error, 'Could not load products. Please try again.'),
          );
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [aisleKey, retryCount]);

  // Remove from favourites
  const handleFavorite = (item: any) => {
    toggleFavorite(item);
  };

  const isEmpty = displayedProducts.length === 0;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <StatusBar barStyle="dark-content"/>

      {/* Header */}
      <View style={styles.header}>
        <BackButton onPress={() => navigation.goBack()} />

        <LocalizedText style={styles.headerTitle} numberOfLines={1}>
          {title}
        </LocalizedText>

        <TouchableOpacity
          style={styles.cartIconWrapper}
          activeOpacity={0.85}
          onPress={() => navigation.navigate('CartScreen')}
        >
          <View style={styles.cartButton}>
            <Icon name="shopping-bag" size={20} color="#1a1a1a" />
            <View style={styles.cartBadge}>
              <LocalizedText style={styles.cartBadgeText}>{String(itemCount)}</LocalizedText>
            </View>
          </View>
        </TouchableOpacity>
      </View>

      {(isFavourites ? wishlistLoading : isLoading) && displayedProducts.length === 0 ? (
        <ScrollView showsVerticalScrollIndicator={false}>
          <ProductGridSkeleton count={6} />
        </ScrollView>
      ) : isFavourites && wishlistError && wishlistItems.length === 0 ? (
        <View style={styles.emptyContainer}>
          <View style={styles.emptyIconWrapper}>
            <Icon name="alert-circle" size={40} color="#b91c1c" />
          </View>
          <LocalizedText style={styles.emptyTitle}>Could not load favourites</LocalizedText>
          <LocalizedText style={styles.emptySubtitle}>{wishlistError}</LocalizedText>
          <TouchableOpacity
            style={styles.shopNowBtn}
            activeOpacity={0.85}
            onPress={refreshWishlist}
            accessibilityRole="button"
          >
            <LocalizedText style={styles.shopNowBtnText}>Try again</LocalizedText>
          </TouchableOpacity>
        </View>
      ) : !isFavourites && aisleKey && productsError && products.length === 0 ? (
        <View style={styles.emptyContainer}>
          <View style={styles.emptyIconWrapper}>
            <Icon name="alert-circle" size={40} color="#b91c1c" />
          </View>
          <LocalizedText style={styles.emptyTitle}>Could not load products</LocalizedText>
          <LocalizedText style={styles.emptySubtitle}>{productsError}</LocalizedText>
          <TouchableOpacity
            style={styles.shopNowBtn}
            activeOpacity={0.85}
            onPress={() => setRetryCount((count) => count + 1)}
            accessibilityRole="button"
          >
            <LocalizedText style={styles.shopNowBtnText}>Try again</LocalizedText>
          </TouchableOpacity>
        </View>
      ) : isEmpty ? (
        // Empty State
        <View style={styles.emptyContainer}>
          <View style={styles.emptyIconWrapper}>
            <Icon
              name={isFavourites ? 'heart' : 'package'}
              size={48}
              color="#258B3E"
            />
          </View>
          <LocalizedText style={styles.emptyTitle}>
            {isFavourites ? 'No favourites yet' : 'No products found'}
          </LocalizedText>
          <LocalizedText style={styles.emptySubtitle}>
            {isFavourites
              ? 'Tap the heart icon on any product to add it here.'
              : 'Try browsing other categories.'}
          </LocalizedText>
          <TouchableOpacity
            style={styles.shopNowBtn}
            activeOpacity={0.85}
            onPress={() => navigation.navigate('MainNavigation', { screen: 'Home' })}
          >
            <LocalizedText style={styles.shopNowBtnText}>
              {isFavourites ? 'Browse Products' : 'Go to Home'}
            </LocalizedText>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              colors={['#258B3E']}
              tintColor="#258B3E"
            />
          }
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: insets.bottom + (isFavourites ? 96 : 24) },
          ]}
        >
          {isFavourites && wishlistError && (
            <View style={styles.loadErrorBanner} accessibilityLiveRegion="polite">
              <LocalizedText style={styles.loadErrorText}>{wishlistError}</LocalizedText>
              <TouchableOpacity onPress={refreshWishlist} accessibilityRole="button">
                <LocalizedText style={styles.retryText}>Retry</LocalizedText>
              </TouchableOpacity>
            </View>
          )}
          {!isFavourites && productsError && products.length > 0 && (
            <View style={styles.loadErrorBanner} accessibilityLiveRegion="polite">
              <LocalizedText style={styles.loadErrorText}>{productsError}</LocalizedText>
              <TouchableOpacity
                onPress={() => setRetryCount((count) => count + 1)}
                accessibilityRole="button"
              >
                <LocalizedText style={styles.retryText}>Retry</LocalizedText>
              </TouchableOpacity>
            </View>
          )}
          <View style={styles.grid}>
            {displayedProducts.map((item: any, index: number) => (
              <AnimatedCardEntrance key={item.id} index={index} style={styles.cardWrapper}>
                <SharedProductCard
                  item={item}
                  style={styles.gridCard} // override width & margin
                  onFavorite={handleFavorite}
                />
              </AnimatedCardEntrance>
            ))}
          </View>
        </ScrollView>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#ffffff',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#f0f0f0',
  },
  backButton: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  headerTitle: {
    flex: 1,
    fontSize: 18,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
    textAlign: 'center',
    marginHorizontal: 8,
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
  scrollContent: {
    paddingTop: 16,
    paddingHorizontal: HORIZONTAL_PADDING,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  loadErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#fef2f2',
  },
  loadErrorText: {
    flex: 1,
    color: '#991b1b',
    fontSize: 12,
    lineHeight: 18,
    fontFamily: 'Poppins-Medium',
  },
  retryText: {
    color: '#1A632C',
    fontSize: 12,
    fontFamily: 'Poppins-Bold',
  },
  cardWrapper: {
    width: CARD_WIDTH,
    marginBottom: CARD_GAP + 4,
  },
  // Important: override the default horizontal-list styles of SharedProductCard
  gridCard: {
    width: '100%',
    marginRight: 0,
  },

  // Empty State
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 40,
  },
  emptyIconWrapper: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: 'rgba(85, 204, 112, 0.12)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 24,
  },
  emptyTitle: {
    fontSize: 20,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
    marginBottom: 8,
  },
  emptySubtitle: {
    fontSize: 14,
    fontFamily: 'Poppins-Regular',
    color: '#9e9e9e',
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 32,
  },
  shopNowBtn: {
    backgroundColor: '#258B3E',
    paddingHorizontal: 32,
    paddingVertical: 14,
    borderRadius: 16,
  },
  shopNowBtnText: {
    fontSize: 15,
    fontFamily: 'Poppins-Bold',
    color: '#ffffff',
  },
});

export default ProductListScreen;