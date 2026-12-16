import React, { useEffect, useRef, useState } from 'react';
import LocalizedText from '../../../shared/i18n/LocalizedText';
import { Animated, Easing, Image, Platform, RefreshControl, ScrollView, StatusBar, StyleSheet, View } from 'react-native';
import TouchableOpacity from '../../../shared/components/AnimatedTouchableOpacity';
import BackButton from '../../../shared/components/BackButton';
import Icon from '@react-native-vector-icons/feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getApiErrorMessage } from '../../../shared/api/apiClient';
import { SharedProductCard } from '../../../shared/components/sharedTransition';
import { ProductGridSkeleton } from '../../../shared/components/ShimmerSkeleton';
import { useCart } from '../../cart/context/CartContext';
import { formatPaiseToRupees, homeApi } from '../../home/services/homeApi';
import {
  mapReviewRow,
  productDetailApi,
  ProductReviewsPageResponse,
  resolveProductImages,
} from '../services/productDetailApi';

const ShopDetailsScreen = ({ navigation, route }: any) => {
  const insets = useSafeAreaInsets();
  const { itemCount } = useCart();
  const shop = route?.params?.shop ?? {};
  const shopName = shop.storeName ?? shop.name ?? 'Local Store';
  const address = shop.city
    ? `${shop.city}${shop.distanceKm != null ? ` · ${shop.distanceKm.toFixed(1)} km away` : ''}`
    : shop.address ?? 'Local Store';
  const isOpen = shop.isOpen !== false;
  const [shopProducts, setShopProducts] = useState<any[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [productRetry, setProductRetry] = useState(0);
  const [shopReviews, setShopReviews] = useState<any[]>([]);
  const [reviewsError, setReviewsError] = useState<string | null>(null);
  const [reviewRetry, setReviewRetry] = useState(0);
  const [reviewSummary, setReviewSummary] =
    useState<ProductReviewsPageResponse['summary'] | null>(null);
  const averageRating =
    reviewSummary?.count && reviewSummary.count > 0
      ? reviewSummary.average
      : typeof shop.rating === 'number'
        ? shop.rating
        : 0;
  const reviewCount = reviewSummary?.count ?? shop.reviewCount ?? shopReviews.length;

  useEffect(() => {
    let active = true;
    setShopReviews([]);
    setReviewSummary(null);
    setReviewsError(null);
    if (!shop.id) return () => {
      active = false;
    };

    productDetailApi
      .getStoreReviews(shop.id, 10)
      .then((page) => {
        if (!active) return;
        setShopReviews(page.data.map(mapReviewRow));
        setReviewSummary(page.summary);
      })
      .catch((error) => {
        console.warn('[ShopDetails] GET /stores/:id/reviews failed ->', error);
        if (active) {
          setReviewsError(getApiErrorMessage(error, 'Could not load store reviews.'));
        }
      });

    return () => {
      active = false;
    };
  }, [shop.id, reviewRetry]);

  useEffect(() => {
    let active = true;
    setLoadingProducts(true);
    setProductsError(null);
    if (!shop.id) {
      setShopProducts([]);
      setLoadingProducts(false);
      setRefreshing(false);
      return () => {
        active = false;
      };
    }

    homeApi
      .getStoreProducts(shop.id, { limit: 50 })
      .then((res) => {
        if (!active) return;
        const rows = res.data || [];
        const mapped = rows.map((p) => {
          const images = resolveProductImages(p.images);
          return {
            id: p.id,
            name: p.name,
            size: `${p.unitValue ?? 1} ${p.unit}`.trim(),
            price: formatPaiseToRupees(p.price),
            originalPrice: formatPaiseToRupees(p.mrp),
            discountPct: p.discountPct,
            inStock: p.inStock,
            availableQty: p.availableQty,
            image: images[0],
            images,
            store: p.store ?? {
              id: shop.id,
              slug: shop.slug ?? '',
              storeName: shopName,
              distanceKm: shop.distanceKm ?? null,
            },
          };
        });
        setShopProducts(mapped);
      })
      .catch((error) => {
        if (active) {
          setProductsError(getApiErrorMessage(error, 'Could not load store products.'));
        }
      })
      .finally(() => {
        if (active) {
          setLoadingProducts(false);
          setRefreshing(false);
        }
      });
    return () => {
      active = false;
    };
  }, [shop.id, shop.slug, shop.distanceKm, shopName, productRetry]);

  const entranceAnims = useRef(
    Array.from({ length: 12 }, () => new Animated.Value(0)),
  ).current;
  useEffect(() => {
    entranceAnims.forEach((anim) => anim.setValue(0));

    const startEntranceAnimation = () => {
      Animated.stagger(
        45,
        entranceAnims.map((anim) =>
          Animated.timing(anim, {
            toValue: 1,
            duration: 280,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ),
      ).start();
    };

    if (Platform.OS === 'android') {
      const unsubscribe = navigation.addListener('transitionEnd', (event: any) => {
        if (!event.data.closing) {
          startEntranceAnimation();
        }
      });

      return unsubscribe;
    }

    startEntranceAnimation();
  }, [entranceAnims, navigation]);

  const entranceStyle = (anim: Animated.Value) => ({
    opacity: anim,
    transform: [
      {
        translateY: anim.interpolate({
          inputRange: [0, 1],
          outputRange: [24, 0],
        }),
      },
      {
        scale: anim.interpolate({
          inputRange: [0, 1],
          outputRange: [0.96, 1],
        }),
      },
    ],
  });

  const openShopReviews = () => {
    navigation.push('ReviewsScreen', {
      item: {
        id: shop.id ?? '',
        name: shopName,
        reviews: shopReviews,
        summary: reviewSummary,
      },
      reviewType: 'store',
    });
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <StatusBar barStyle="dark-content" />
      <Animated.View style={[styles.header, entranceStyle(entranceAnims[0])]}>
        <BackButton onPress={() => navigation.goBack()} />
        <LocalizedText style={styles.headerTitle}>Shop Details</LocalizedText>
        <TouchableOpacity
          style={styles.cartButton}
          onPress={() => navigation.navigate('CartScreen')}
          accessibilityRole="button"
          accessibilityLabel="Open cart"
        >
          <Icon name="shopping-bag" size={20} color="#1a1a1a" />
          {itemCount > 0 && (
            <View style={styles.cartBadge}>
              <LocalizedText style={styles.cartBadgeText}>{itemCount}</LocalizedText>
            </View>
          )}
        </TouchableOpacity>
      </Animated.View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              setProductRetry((c) => c + 1);
              setReviewRetry((c) => c + 1);
            }}
            colors={['#258B3E']}
            tintColor="#258B3E"
          />
        }
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: insets.bottom + 28 },
        ]}
      >
        <Animated.View style={[styles.shopHero, entranceStyle(entranceAnims[1])]}>
          <View style={styles.shopIcon}>
            <Icon name="shopping-bag" size={34} color="#258B3E" />
          </View>
          <LocalizedText style={styles.shopName}>{shopName}</LocalizedText>
          <LocalizedText style={styles.shopAddress}>{address}</LocalizedText>
          <View style={styles.ratingRow}>
            <Icon name="star" size={17} color="#1A632C" />
            <LocalizedText style={styles.ratingText}>{averageRating.toFixed(1)}</LocalizedText>
            <LocalizedText style={styles.ratingCaption}>· {reviewCount} reviews</LocalizedText>
          </View>
          <View style={styles.openBadge}>
            <View style={[styles.openDot, !isOpen && { backgroundColor: '#dc2626' }]} />
            <LocalizedText style={styles.openText}>
              {isOpen ? 'Open for delivery' : 'Currently closed'}
            </LocalizedText>
          </View>
        </Animated.View>

        <Animated.View style={[styles.infoCard, entranceStyle(entranceAnims[2])]}>
          <View style={styles.infoRow}>
            <View style={styles.infoIcon}>
              <Icon name="map-pin" size={18} color="#258B3E" />
            </View>
            <View style={styles.infoCopy}>
              <LocalizedText style={styles.infoTitle}>Store location</LocalizedText>
              <LocalizedText style={styles.infoText}>{address}</LocalizedText>
            </View>
          </View>
          <View style={styles.infoDivider} />
          <View style={styles.infoRow}>
            <View style={styles.infoIcon}>
              <Icon name="truck" size={18} color="#258B3E" />
            </View>
            <View style={styles.infoCopy}>
              <LocalizedText style={styles.infoTitle}>Delivery</LocalizedText>
              <LocalizedText style={styles.infoText}>Delivery in 20–30 minutes</LocalizedText>
            </View>
          </View>
        </Animated.View>

        <Animated.View style={[styles.reviewsSection, entranceStyle(entranceAnims[3])]}>
          <View style={styles.reviewsHeading}>
            <LocalizedText style={styles.sectionTitle}>Shop reviews</LocalizedText>
            <TouchableOpacity
              onPress={openShopReviews}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={`See all reviews for ${shopName}`}
            >
              <LocalizedText style={styles.seeAllReviews}>See all</LocalizedText>
            </TouchableOpacity>
          </View>
          {reviewsError ? (
            <View style={styles.dataErrorCard} accessibilityLiveRegion="polite">
              <View style={styles.dataErrorIcon}>
                <Icon name="alert-circle" size={20} color="#D64545" />
              </View>
              <LocalizedText style={styles.dataErrorTitle}>Unable to load reviews</LocalizedText>
              <LocalizedText style={styles.dataErrorText}>{reviewsError}</LocalizedText>
              <TouchableOpacity
                style={styles.dataErrorRetryBtn}
                onPress={() => setReviewRetry((count) => count + 1)}
                activeOpacity={0.85}
                accessibilityRole="button"
              >
                <Icon name="refresh-cw" size={13} color="#ffffff" />
                <LocalizedText style={styles.retryButtonText}>Try again</LocalizedText>
              </TouchableOpacity>
            </View>
          ) : shopReviews.length === 0 ? (
            <LocalizedText style={styles.reviewText}>No store reviews yet.</LocalizedText>
          ) : (
            shopReviews.slice(0, 3).map((review) => (
            <View key={review.id} style={styles.reviewCard}>
              <View style={styles.reviewHeader}>
                <View style={styles.reviewerInfo}>
                  <View style={styles.reviewerAvatar}>
                    <LocalizedText style={styles.reviewerInitial}>{review.name.charAt(0)}</LocalizedText>
                  </View>
                  <View>
                    <LocalizedText style={styles.reviewerName}>{review.name}</LocalizedText>
                    <LocalizedText style={styles.reviewDate}>{review.date}</LocalizedText>
                  </View>
                </View>
                <View style={styles.reviewRating}>
                  <Icon name="star" size={12} color="#f3a72f" />
                  <LocalizedText style={styles.reviewRatingText}>{review.rating}.0</LocalizedText>
                </View>
              </View>
              <View style={styles.reviewStars}>
                {[1, 2, 3, 4, 5].map((star) => (
                  <Icon
                    key={star}
                    name="star"
                    size={13}
                    color={star <= review.rating ? '#258B3E' : '#dfe4e1'}
                    style={styles.reviewStar}
                  />
                ))}
              </View>
              <LocalizedText style={styles.reviewText}>{review.text}</LocalizedText>
              {review.images?.length > 0 && (
                <View style={styles.reviewPhotos}>
                  {review.images.slice(0, 2).map((image: string, index: number) => (
                    <Image
                      key={`${review.id}-photo-${index}`}
                      source={{ uri: image }}
                      style={styles.reviewPhoto}
                    />
                  ))}
                </View>
              )}
            </View>
          ))
          )}
          {shopReviews.length > 0 && (
            <TouchableOpacity
              style={styles.allReviewsButton}
              onPress={openShopReviews}
              activeOpacity={0.75}
              accessibilityRole="button"
            >
              <LocalizedText style={styles.allReviewsButtonText}>
                See all {reviewCount} reviews
              </LocalizedText>
              <Icon name="arrow-right" size={16} color="#258B3E" />
            </TouchableOpacity>
          )}
        </Animated.View>

        <Animated.View style={[styles.productsHeader, entranceStyle(entranceAnims[4])]}>
          <LocalizedText style={styles.sectionTitle}>Popular products</LocalizedText>
          <LocalizedText style={styles.productCount}>{shopProducts.length} items</LocalizedText>
        </Animated.View>
        {loadingProducts && shopProducts.length === 0 ? (
          <ProductGridSkeleton count={4} />
        ) : productsError && shopProducts.length === 0 ? (
          <View style={styles.emptyProductsCard} accessibilityLiveRegion="polite">
            <Icon name="alert-circle" size={24} color="#b91c1c" />
            <LocalizedText style={styles.emptyProductsTitle}>Could not load products</LocalizedText>
            <LocalizedText style={styles.emptyProductsSubtitle}>{productsError}</LocalizedText>
            <TouchableOpacity
              onPress={() => setProductRetry((count) => count + 1)}
              style={styles.retryButton}
              accessibilityRole="button"
            >
              <LocalizedText style={styles.retryButtonText}>Try again</LocalizedText>
            </TouchableOpacity>
          </View>
        ) : shopProducts.length === 0 ? (
          <View style={styles.emptyProductsCard}>
            <Icon name="package" size={24} color="#258B3E" />
            <LocalizedText style={styles.emptyProductsTitle}>No products found</LocalizedText>
            <LocalizedText style={styles.emptyProductsSubtitle}>
              This store hasn’t listed any items right now. Check back soon.
            </LocalizedText>
          </View>
        ) : (
          <>
            {productsError && (
              <View style={styles.dataErrorCard} accessibilityLiveRegion="polite">
                <LocalizedText style={styles.dataErrorText}>{productsError}</LocalizedText>
              </View>
            )}
            <View style={styles.productsGrid}>
              {shopProducts.map((product, index) => (
                <Animated.View
                  key={product.id}
                  style={[
                    styles.productCardWrapper,
                    entranceStyle(entranceAnims[index + 5] || entranceAnims[4]),
                  ]}
                >
                  <SharedProductCard
                    item={product}
                    style={styles.productCard}
                  />
                </Animated.View>
              ))}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  header: {
    height: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#f0f0f0',
  },
  backButton: {
    width: 44,
    height: 44,
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 18,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
  },
  cartButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cartBadge: {
    position: 'absolute',
    top: 1,
    right: 0,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9,
    backgroundColor: '#ff4d4f',
    borderWidth: 1,
    borderColor: '#ffffff',
  },
  cartBadgeText: {
    color: '#ffffff',
    fontSize: 10,
    fontFamily: 'Poppins-Bold',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 20,
  },
  shopHero: {
    alignItems: 'center',
    paddingVertical: 24,
    paddingHorizontal: 16,
    backgroundColor: '#f8faf9',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#edf2ee',
  },
  shopIcon: {
    width: 76,
    height: 76,
    marginBottom: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 24,
    backgroundColor: 'rgba(85, 204, 112, 0.15)',
  },
  shopName: {
    textAlign: 'center',
    fontSize: 20,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
  },
  shopAddress: {
    marginTop: 4,
    textAlign: 'center',
    fontSize: 13,
    fontFamily: 'Poppins-Regular',
    color: '#7a7a7a',
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
  },
  ratingText: {
    marginLeft: 5,
    fontSize: 14,
    fontFamily: 'Poppins-Bold',
    color: '#1A632C',
  },
  ratingCaption: {
    marginLeft: 4,
    fontSize: 13,
    fontFamily: 'Poppins-Regular',
    color: '#7a7a7a',
  },
  openBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: 'rgba(85, 204, 112, 0.15)',
  },
  openDot: {
    width: 7,
    height: 7,
    marginRight: 7,
    borderRadius: 4,
    backgroundColor: '#258B3E',
  },
  openText: {
    fontSize: 11,
    fontFamily: 'Poppins-Medium',
    color: '#25823d',
  },
  infoCard: {
    marginTop: 16,
    paddingHorizontal: 16,
    borderRadius: 16,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#edf0ed',
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 16,
  },
  infoIcon: {
    width: 38,
    height: 38,
    marginRight: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 19,
    backgroundColor: '#f1faf3',
  },
  infoCopy: {
    flex: 1,
  },
  infoTitle: {
    fontSize: 13,
    fontFamily: 'Poppins-SemiBold',
    color: '#1a1a1a',
  },
  infoText: {
    marginTop: 2,
    fontSize: 12,
    fontFamily: 'Poppins-Regular',
    color: '#7a7a7a',
  },
  infoDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#edf0ed',
  },
  reviewsSection: {
    marginTop: 24,
  },
  reviewsHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  seeAllReviews: {
    fontSize: 13,
    fontFamily: 'Poppins-SemiBold',
    color: '#258B3E',
  },
  reviewCard: {
    padding: 14,
    marginBottom: 12,
    borderRadius: 16,
    backgroundColor: '#f8faf8',
    borderWidth: 1,
    borderColor: '#edf2ee',
  },
  reviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  reviewerInfo: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  reviewerAvatar: {
    width: 40,
    height: 40,
    marginRight: 10,
    borderRadius: 20,
    backgroundColor: '#e8f6ec',
    alignItems: 'center',
    justifyContent: 'center',
  },
  reviewerInitial: {
    fontSize: 15,
    fontFamily: 'Poppins-Bold',
    color: '#258B3E',
  },
  reviewerName: {
    fontSize: 13,
    fontFamily: 'Poppins-SemiBold',
    color: '#1a1a1a',
  },
  reviewDate: {
    marginTop: 2,
    fontSize: 11,
    fontFamily: 'Poppins-Regular',
    color: '#9e9e9e',
  },
  reviewRating: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 12,
    backgroundColor: '#fff7e8',
  },
  reviewRatingText: {
    fontSize: 11,
    fontFamily: 'Poppins-SemiBold',
    color: '#66440d',
  },
  reviewStars: {
    flexDirection: 'row',
    marginTop: 10,
    marginBottom: 7,
  },
  reviewStar: {
    marginRight: 3,
  },
  reviewText: {
    fontSize: 12,
    fontFamily: 'Poppins-Regular',
    color: '#4a4a4a',
    lineHeight: 19,
  },
  dataErrorCard: {
    alignItems: 'center',
    padding: 20,
    borderRadius: 18,
    backgroundColor: '#FFFDFD',
    borderWidth: 1,
    borderColor: '#F3D8D8',
  },
  dataErrorIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#FEF2F2',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  dataErrorTitle: {
    color: '#1a1a1a',
    fontSize: 14,
    fontFamily: 'Poppins-SemiBold',
    marginBottom: 4,
  },
  dataErrorText: {
    color: '#68756b',
    fontSize: 12.5,
    lineHeight: 19,
    textAlign: 'center',
    fontFamily: 'Poppins-Regular',
  },
  dataErrorRetryBtn: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: '#258B3E',
  },
  retryButton: {
    marginTop: 12,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#258B3E',
  },
  retryText: {
    color: '#1A632C',
    fontSize: 12,
    fontFamily: 'Poppins-Bold',
  },
  retryButtonText: {
    color: '#ffffff',
    fontSize: 12,
    fontFamily: 'Poppins-Bold',
  },
  reviewPhotos: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  reviewPhoto: {
    width: 72,
    height: 68,
    borderRadius: 10,
    backgroundColor: '#edf0ed',
  },
  allReviewsButton: {
    minHeight: 46,
    marginTop: 2,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#EAF5ED',
    backgroundColor: '#f4fbf6',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  allReviewsButtonText: {
    fontSize: 13,
    fontFamily: 'Poppins-SemiBold',
    color: '#258B3E',
  },
  productsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 24,
    marginBottom: 14,
  },
  sectionTitle: {
    fontSize: 18,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
  },
  productCount: {
    fontSize: 12,
    fontFamily: 'Poppins-Regular',
    color: '#7a7a7a',
  },
  productsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  productCardWrapper: {
    width: '48%',
    marginBottom: 14,
  },
  productCard: {
    width: '100%',
    marginRight: 0,
  },
  emptyProductsCard: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 28,
    paddingHorizontal: 20,
    borderRadius: 16,
    backgroundColor: '#f6faf7',
    borderWidth: 1,
    borderColor: '#e4efe7',
    marginTop: 4,
  },
  emptyProductsTitle: {
    marginTop: 10,
    fontSize: 15,
    fontFamily: 'Poppins-SemiBold',
    color: '#1a1a1a',
  },
  emptyProductsSubtitle: {
    marginTop: 4,
    fontSize: 13,
    fontFamily: 'Poppins-Regular',
    color: '#6b7280',
    textAlign: 'center',
  },
});

export default ShopDetailsScreen;