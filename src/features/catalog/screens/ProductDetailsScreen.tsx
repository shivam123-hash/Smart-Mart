import React, { useRef, useState, useEffect, useMemo } from 'react';
import LocalizedText from '../../../shared/i18n/LocalizedText';
import { View, StyleSheet, ScrollView, RefreshControl, Image, Dimensions, FlatList, Animated, Platform } from 'react-native';
import TouchableOpacity from '../../../shared/components/AnimatedTouchableOpacity';
import BackButton from '../../../shared/components/BackButton';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getApiErrorMessage } from '../../../shared/api/apiClient';
import { useFeedback } from '../../../shared/components/feedback/FeedbackProvider';
import Icon from '@react-native-vector-icons/feather';
import { useSharedTransition } from '../../../shared/components/sharedTransition';
import { useCart } from '../../cart/context/CartContext';
import { useAuth } from '../../auth/context/AuthContext';
import { useWishlist } from '../context/WishlistContext';
import {
  mapDetailToCard,
  mapReviewRow,
  productDetailApi,
  resolveProductImages,
} from '../services/productDetailApi';

const { width } = Dimensions.get('window');

const ProductDetailsScreen = ({ route, navigation }: any) => {
  const initialItem = useMemo(() => route.params?.item || {}, [route.params?.item]);
  const [item, setItem] = useState<any>(initialItem);
  const [productReviews, setProductReviews] = useState<any[]>([]);
  const [reviewSummary, setReviewSummary] = useState<{ average: number; count: number } | null>(
    null,
  );
  const [similarProducts, setSimilarProducts] = useState<any[]>([]);
  const [isDescriptionExpanded, setIsDescriptionExpanded] = useState(false);
  const averageReviewRating =
    reviewSummary && reviewSummary.count > 0
      ? reviewSummary.average
      : productReviews.length > 0
        ? productReviews.reduce((total, review) => total + review.rating, 0) /
          productReviews.length
        : 0;
  const carouselRef = useRef<FlatList>(null);
  const scrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    const productId = item?.id ?? initialItem?.id;
    if (!productId) return;
    setRefreshing(true);
    try {
      const [detailRes, reviewsRes] = await Promise.allSettled([
        productDetailApi.getProductById(productId),
        productDetailApi.getProductReviews(productId, 10),
      ]);
      if (detailRes.status === 'fulfilled') {
        const mapped = mapDetailToCard(detailRes.value);
        setItem((prev: any) => ({ ...prev, ...mapped }));
      }
      if (reviewsRes.status === 'fulfilled') {
        const page = reviewsRes.value;
        if (page.summary && page.summary.count > 0) {
          setReviewSummary(page.summary);
        }
        setProductReviews(page.data.map(mapReviewRow));
      }
    } finally {
      setRefreshing(false);
    }
  };
  const similarCardRefs = useRef<
    Record<string, React.ElementRef<typeof View> | null>
  >({});
  const { openProduct } = useSharedTransition();
  const { items: cartItems, addProduct, updateQuantity, itemCount } = useCart();
  const cartEntry = cartItems.find(
    (entry) => entry.productId === item?.id || entry.key === item?.id,
  );
  const cartQty = cartEntry?.quantity ?? 0;
  const qtyPopScale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (cartQty <= 0) return;
    qtyPopScale.setValue(0.84);
    Animated.spring(qtyPopScale, {
      toValue: 1,
      damping: 14,
      stiffness: 280,
      mass: 0.6,
      useNativeDriver: true,
    }).start();
  }, [cartQty, qtyPopScale]);
  const { isAuthenticated } = useAuth();
  const { showToast } = useFeedback();
  const { isFavorite: isProductFavorite, toggleFavorite } = useWishlist();
  const isFavorite = isProductFavorite(item?.id);
  const detailsLayoutY = useRef(0);
  const reviewsLayoutY = useRef(0);
  const scrollX = useRef(new Animated.Value(0)).current;
  const bottomBarAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    setItem(initialItem);
    setProductReviews([]);
    setReviewSummary(null);
  }, [initialItem]);

  useEffect(() => {
    console.log('[ProductDetails] item state:', item);
  }, [item]);

  useEffect(() => {
    const productId = initialItem?.id;
    console.log('[ProductDetails] mounted with route item:', initialItem);
    if (!productId) {
      return;
    }

    let active = true;

    const loadProductDetails = async () => {
      const [detailRes, reviewsRes] = await Promise.allSettled([
        productDetailApi.getProductById(productId),
        productDetailApi.getProductReviews(productId, 10),
      ]);

      if (!active) {
        return;
      }

      if (detailRes.status === 'fulfilled') {
        console.log('[ProductDetails] GET /products/:id ->', detailRes.value);
        const mapped = mapDetailToCard(detailRes.value);
        setItem((prev: any) => ({ ...prev, ...mapped }));

        const aisleKey = detailRes.value.category?.aisleKey ?? detailRes.value.aisleKey;
        if (aisleKey) {
          productDetailApi
            .getSimilarProducts(aisleKey, productId)
            .then((similar) => {
              if (active && similar.length > 0) {
                console.log('[ProductDetails] similar products ->', similar);
                setSimilarProducts(similar);
              }
            })
            .catch((err) => {
              console.warn('[ProductDetails] similar products error ->', err);
              if (active) {
                showToast(
                  `Could not load similar products. ${getApiErrorMessage(err)}`,
                  'error',
                );
              }
            });
        }
      } else {
        console.warn('[ProductDetails] GET /products/:id failed ->', detailRes.reason);
      }

      if (reviewsRes.status === 'fulfilled') {
        console.log('[ProductDetails] GET /products/:id/reviews ->', reviewsRes.value);
        const page = reviewsRes.value;
        setReviewSummary(page.summary);
        setProductReviews(page.data.map(mapReviewRow));
      } else {
        console.warn('[ProductDetails] GET /products/:id/reviews failed ->', reviewsRes.reason);
      }

      const failures = [
        detailRes.status === 'rejected'
          ? `Product details: ${getApiErrorMessage(detailRes.reason)}`
          : null,
        reviewsRes.status === 'rejected'
          ? `Reviews: ${getApiErrorMessage(reviewsRes.reason)}`
          : null,
      ].filter((message): message is string => message !== null);
      if (failures.length > 0) {
        showToast(failures.join(' '), 'error');
      }
    };

    loadProductDetails();
    return () => {
      active = false;
    };
  }, [initialItem, isAuthenticated, showToast]);

  useEffect(() => {
    Animated.spring(bottomBarAnim, {
      toValue: 1,
      friction: 8,
      tension: 40,
      useNativeDriver: true,
    }).start();
  }, [bottomBarAnim]);

  interface SlideItem {
    id: string;
    uri?: string;
    source?: any;
    label: string;
  }

  const getProductGallery = (prodItem: any): SlideItem[] => {
    const labels = ['Front View', 'Gallery View', 'Detail View', 'Package View'];
    const resolved = resolveProductImages(
      Array.isArray(prodItem?.images) ? prodItem.images : undefined,
      typeof prodItem?.image === 'string' ? prodItem.image : undefined,
    );
    return resolved.map((uri, idx) => ({
      id: String(idx),
      uri,
      label: labels[idx] ?? `Photo ${idx + 1}`,
    }));
  };

  const gallery = getProductGallery(item);

  const handleDotPress = (index: number) => {
    carouselRef.current?.scrollToOffset({
      offset: index * width,
      animated: true,
    });
  };

  const handleAddToCart = () => {
    addProduct(item);
  };

  const handleBuyNow = () => {
    if (cartQty === 0) {
      addProduct(item);
    }
    navigation.navigate('CartScreen');
  };

  const scrollToReviews = () => {
    scrollRef.current?.scrollTo({
      y: detailsLayoutY.current + reviewsLayoutY.current,
      animated: true,
    });
  };

  const openAllReviews = () => {
    navigation.push('ReviewsScreen', { item });
  };

  const openSimilarProduct = (product: any) => {
    similarCardRefs.current[product.id]?.measureInWindow((x, y, cardWidth, cardHeight) => {
      openProduct(
        product,
        { x, y, width: cardWidth, height: cardHeight },
      );
    });
  };

  const openShop = () => {
    navigation.push('ShopDetailsScreen', {
      shop: {
        id: item.store?.id,
        slug: item.store?.slug,
        name: item.store?.storeName || 'Local Store',
        rating: item.store?.rating ?? 0,
        isOpen: item.store?.isOpen ?? true,
        address: 'Local Store',
      },
    });
  };

  const handleToggleFavorite = () => {
    if (!item?.id) {
      return;
    }
    toggleFavorite(item);
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <BackButton onPress={() => navigation.goBack()} />
        <LocalizedText style={styles.headerTitle}>Item Details</LocalizedText>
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

      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={['#258B3E']}
            tintColor="#258B3E"
          />
        }
        contentContainerStyle={styles.scrollContent}
      >
        
        {/* Product Image Carousel */}
        <View style={styles.imageContainer}>
          <FlatList
            ref={carouselRef}
            data={gallery}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            bounces={false}
            keyExtractor={(slideItem) => slideItem.id}
            getItemLayout={(_, index) => ({
              length: width,
              offset: width * index,
              index,
            })}
            onScroll={Animated.event(
              [{ nativeEvent: { contentOffset: { x: scrollX } } }],
              { useNativeDriver: false }
            )}
            scrollEventThrottle={16}
            onScrollToIndexFailed={(info) => {
              setTimeout(() => {
                carouselRef.current?.scrollToOffset({ offset: info.index * width, animated: true });
              }, 100);
            }}
            renderItem={({ item: slide }) => (
              <View style={styles.imageSlide}>
                <Image 
                  source={slide.source ? slide.source : { uri: slide.uri }} 
                  style={styles.mainImage} 
                  resizeMode="contain"
                />
                <View style={styles.angleBadge}>
                  <LocalizedText style={styles.angleBadgeText}>{slide.label}</LocalizedText>
                </View>
              </View>
            )}
          />

          {/* Animated Liquid Pagination Dots */}
          <View style={styles.paginationContainer}>
            {gallery.map((_: SlideItem, idx: number) => {
              const isFirst = idx === 0;
              const isLast = idx === gallery.length - 1;

              const dotWidth = scrollX.interpolate({
                inputRange: [(idx - 1) * width, idx * width, (idx + 1) * width],
                outputRange: [
                  isFirst ? 24 : 8,
                  24,
                  isLast ? 24 : 8,
                ],
                extrapolate: 'clamp',
              });

              const dotColor = scrollX.interpolate({
                inputRange: [(idx - 1) * width, idx * width, (idx + 1) * width],
                outputRange: [
                  isFirst ? '#1a1a1a' : '#e4e6eb',
                  '#1a1a1a',
                  isLast ? '#1a1a1a' : '#e4e6eb',
                ],
                extrapolate: 'clamp',
              });

              const dotOpacity = scrollX.interpolate({
                inputRange: [(idx - 1) * width, idx * width, (idx + 1) * width],
                outputRange: [
                  isFirst ? 1 : 0.45,
                  1,
                  isLast ? 1 : 0.45,
                ],
                extrapolate: 'clamp',
              });

              return (
                <TouchableOpacity
                  key={idx}
                  onPress={() => handleDotPress(idx)}
                  activeOpacity={0.7}
                  hitSlop={{ top: 12, bottom: 12, left: 6, right: 6 }}
                  style={styles.dotTouchable}
                >
                  <Animated.View
                    style={[
                      styles.dot,
                      {
                        width: dotWidth,
                        backgroundColor: dotColor,
                        opacity: dotOpacity,
                      },
                    ]}
                  />
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <View
          style={styles.detailsContainer}
          onLayout={(event) => {
            detailsLayoutY.current = event.nativeEvent.layout.y;
          }}
        >
          {/* Brand & Category Pills */}
          {(item.brand || item.category?.name) && (
            <View style={styles.metaPillsRow}>
              {item.brand ? (
                <View style={styles.metaPill}>
                  <LocalizedText style={styles.metaPillText}>{item.brand}</LocalizedText>
                </View>
              ) : null}
              {item.category?.name ? (
                <View style={styles.metaPill}>
                  <LocalizedText style={styles.metaPillText}>{item.category.name}</LocalizedText>
                </View>
              ) : null}
            </View>
          )}

          {/* Product Name with Heart in Circular Button on the Right */}
          <View style={styles.nameAndFavoriteRow}>
            <LocalizedText style={styles.productName}>{item.name}</LocalizedText>
            <TouchableOpacity
              style={styles.favoriteCircleButton}
              activeOpacity={0.8}
              onPress={handleToggleFavorite}
            >
              <Icon
                name="heart"
                size={20}
                color={isFavorite ? '#ff4d4f' : '#1a1a1a'}
              />
            </TouchableOpacity>
          </View>

          {/* Pack Size & Stock Status */}
          <View style={styles.stockRow}>
            {item.size ? (
              <LocalizedText style={styles.packSizeText}>{item.size}</LocalizedText>
            ) : null}
            <View
              style={[
                styles.stockBadge,
                item.inStock === false ? styles.outOfStockBadge : styles.inStockBadge,
              ]}
            >
              <LocalizedText
                style={[
                  styles.stockBadgeText,
                  item.inStock === false ? styles.outOfStockText : styles.inStockText,
                ]}
              >
                {item.inStock === false
                  ? 'Out of Stock'
                  : item.availableQty !== undefined
                    ? `In Stock · ${item.availableQty} left`
                    : 'In Stock'}
              </LocalizedText>
            </View>
          </View>

          {/* Price on Left, 4.5 Rating on Right Corner */}
          <View style={styles.priceAndRatingRow}>
            <View style={styles.priceContainer}>
              <LocalizedText style={styles.currentPrice}>{item.price}</LocalizedText>
              <LocalizedText style={styles.originalPrice}>{item.originalPrice}</LocalizedText>
              {item.discountPct ? (
                <View style={styles.discountBadge}>
                  <LocalizedText style={styles.discountText}>
                    {`${item.discountPct}% OFF`}
                  </LocalizedText>
                </View>
              ) : null}
            </View>

            <TouchableOpacity
              style={styles.ratingBadge}
              activeOpacity={0.75}
              onPress={scrollToReviews}
              accessibilityRole="button"
              accessibilityLabel="View product reviews"
            >
              <Icon name="star" size={16} color="#1A632C" style={styles.ratingStarIcon} />
              <LocalizedText style={styles.ratingBadgeText}>{averageReviewRating.toFixed(1)} Rating</LocalizedText>
            </TouchableOpacity>
          </View>

          <LocalizedText style={styles.descriptionText} numberOfLines={isDescriptionExpanded ? undefined : 2}>
            {item.description || 'Fresh quality product from your local store.'}
          </LocalizedText>
          <TouchableOpacity
            onPress={() => setIsDescriptionExpanded((expanded) => !expanded)}
            activeOpacity={0.7}
            accessibilityRole="button"
          >
            <LocalizedText style={[styles.readMoreText, styles.readMoreButton]}>
              {isDescriptionExpanded ? 'Read Less' : 'Read More'}
            </LocalizedText>
          </TouchableOpacity>

          {/* Product Specifications */}
          <LocalizedText style={styles.sectionTitle}>Product Details</LocalizedText>
          <View style={styles.specsCard}>
            {item.brand ? (
              <View style={styles.specRow}>
                <LocalizedText style={styles.specLabel}>Brand</LocalizedText>
                <LocalizedText style={styles.specValue}>{item.brand}</LocalizedText>
              </View>
            ) : null}
            {item.category?.name ? (
              <View style={styles.specRow}>
                <LocalizedText style={styles.specLabel}>Category</LocalizedText>
                <LocalizedText style={styles.specValue}>{item.category.name}</LocalizedText>
              </View>
            ) : null}
            {item.aisleKey ? (
              <View style={styles.specRow}>
                <LocalizedText style={styles.specLabel}>Aisle</LocalizedText>
                <LocalizedText style={styles.specValue}>{item.aisleKey}</LocalizedText>
              </View>
            ) : null}
            {item.size ? (
              <View style={styles.specRow}>
                <LocalizedText style={styles.specLabel}>Pack Size</LocalizedText>
                <LocalizedText style={styles.specValue}>{item.size}</LocalizedText>
              </View>
            ) : null}
            {item.sku ? (
              <View style={styles.specRow}>
                <LocalizedText style={styles.specLabel}>SKU</LocalizedText>
                <LocalizedText style={styles.specValue}>{item.sku}</LocalizedText>
              </View>
            ) : null}
            <View style={styles.specRow}>
              <LocalizedText style={styles.specLabel}>Availability</LocalizedText>
              <LocalizedText style={styles.specValue}>
                {item.inStock === false
                  ? 'Out of Stock'
                  : item.availableQty !== undefined
                    ? `${item.availableQty} units available`
                    : 'In Stock'}
              </LocalizedText>
            </View>
          </View>

          {/* Shop Section */}
          <LocalizedText style={styles.sectionTitle}>Shop</LocalizedText>
          <TouchableOpacity
            style={styles.shopCard}
            activeOpacity={0.8}
            onPress={openShop}
            accessibilityRole="button"
            accessibilityLabel="Browse Green Valley Organic Mart"
          >
            <View style={styles.shopLeft}>
              <View style={styles.shopIconContainer}>
                <Icon name="shopping-bag" size={20} color="#258B3E" />
              </View>
              <View style={styles.shopInfo}>
                <LocalizedText style={styles.shopName}>
                  {item.store?.storeName || 'Green Valley Organic Mart'}
                </LocalizedText>
                <LocalizedText style={styles.shopSubtext}>
                  {item.store?.isOpen === false ? 'Currently closed' : 'Open for delivery'}
                </LocalizedText>
              </View>
            </View>
            <View style={styles.ratingBadge}>
              <Icon name="star" size={15} color="#1A632C" style={styles.ratingStarIcon} />
              <LocalizedText style={styles.ratingBadgeText}>
                {(item.store?.rating ?? 4.8).toFixed(1)} Rating
              </LocalizedText>
            </View>
          </TouchableOpacity>

          {/* Reviews Section */}
          <View
            onLayout={(event) => {
              reviewsLayoutY.current = event.nativeEvent.layout.y;
            }}
          >
            <View style={styles.reviewsHeadingRow}>
              <LocalizedText style={styles.sectionTitle}>Reviews</LocalizedText>
              <TouchableOpacity
                onPress={openAllReviews}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="See all product reviews"
              >
                <LocalizedText style={styles.seeAllReviews}>See all</LocalizedText>
              </TouchableOpacity>
            </View>
            {productReviews.length === 0 ? (
              <LocalizedText style={styles.emptyReviewsText}>
                No reviews yet for this product.
              </LocalizedText>
            ) : (
              productReviews.slice(0, 3).map((review) => (
                <View key={review.id} style={styles.reviewItem}>
                  <View style={styles.reviewHeader}>
                    <View style={styles.reviewerInfo}>
                      <View style={styles.avatarPlaceholder}>
                        <LocalizedText style={styles.avatarInitial}>
                          {review.name.charAt(0)}
                        </LocalizedText>
                      </View>
                      <View>
                        <LocalizedText style={styles.reviewerName}>{review.name}</LocalizedText>
                        <LocalizedText style={styles.reviewDate}>{review.date}</LocalizedText>
                      </View>
                    </View>
                    <View style={styles.starsContainer}>
                      {[1, 2, 3, 4, 5].map((star) => (
                        <Icon
                          key={star}
                          name="star"
                          size={14}
                          color={star <= review.rating ? '#258B3E' : '#dfe4e1'}
                          style={styles.star}
                        />
                      ))}
                    </View>
                  </View>
                  {review.text ? (
                    <LocalizedText style={styles.reviewText}>{review.text}</LocalizedText>
                  ) : null}
                  {review.images.length > 0 && (
                    <View style={styles.reviewPhotos}>
                      {review.images.slice(0, 2).map((image: string, index: number) => (
                        <Image
                          key={`${review.id}-preview-${index}`}
                          source={{ uri: image }}
                          style={styles.reviewPhoto}
                        />
                      ))}
                    </View>
                  )}
                </View>
              ))
            )}

            <TouchableOpacity
              style={styles.seeAllButton}
              onPress={openAllReviews}
              activeOpacity={0.75}
              accessibilityRole="button"
            >
              <LocalizedText style={styles.seeAllButtonText}>
                See all {reviewSummary?.count ?? productReviews.length} reviews
              </LocalizedText>
              <Icon name="arrow-right" size={16} color="#258B3E" />
            </TouchableOpacity>
          </View>

          {/* Similar Products */}
          <LocalizedText style={styles.sectionTitle}>Similar Products</LocalizedText>
          {similarProducts.length === 0 ? (
            <LocalizedText style={styles.emptyReviewsText}>No similar products found</LocalizedText>
          ) : (
            <View style={styles.similarProductsGrid}>
              {similarProducts.map(prod => (
                <View
                  key={prod.id}
                  ref={(ref) => {
                    similarCardRefs.current[prod.id] = ref;
                  }}
                  collapsable={false}
                  style={styles.similarCard}
                >
                  <TouchableOpacity
                    style={styles.favoriteIcon}
                    onPress={() => toggleFavorite(prod)}
                    accessibilityRole="button"
                    accessibilityLabel={`Toggle favorite for ${prod.name}`}
                  >
                    <Icon
                      name="heart"
                      size={16}
                      color={isProductFavorite(prod.id) ? '#ef4444' : '#1a1a1a'}
                    />
                  </TouchableOpacity>
                  <TouchableOpacity
                    activeOpacity={0.9}
                    onPress={() => openSimilarProduct(prod)}
                    accessibilityRole="button"
                    accessibilityLabel={`View ${prod.name}`}
                  >
                    <View style={styles.similarImageBox}>
                      <Image source={{ uri: prod.image }} style={styles.similarImage} resizeMode="cover" />
                    </View>
                    <LocalizedText style={styles.similarName} numberOfLines={2}>{prod.name}</LocalizedText>
                    <LocalizedText style={styles.similarSize}>{prod.size}</LocalizedText>
                  </TouchableOpacity>
                  <View style={styles.similarPriceRow}>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                      <LocalizedText style={styles.similarCurrentPrice}>{prod.price}</LocalizedText>
                      <LocalizedText style={styles.similarOriginalPrice}>{prod.originalPrice}</LocalizedText>
                    </View>
                    <TouchableOpacity
                      style={styles.similarAddBtn}
                      onPress={() => addProduct(prod)}
                      accessibilityRole="button"
                    >
                      <LocalizedText style={styles.similarAddBtnText}>Add</LocalizedText>
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            </View>
          )}

        </View>
      </ScrollView>

      {/* Animated Bottom Action Bar with 'Add to Cart' & 'Buy Now' */}
      <Animated.View
        style={[
          styles.bottomActionBar,
          {
            opacity: bottomBarAnim,
            transform: [
              {
                translateY: bottomBarAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [90, 0],
                }),
              },
            ],
          },
        ]}
      >
        {cartQty > 0 && cartEntry ? (
          <View style={styles.qtyStepperBox}>
            <TouchableOpacity
              style={styles.qtyStepperBtn}
              activeOpacity={0.8}
              onPress={() => updateQuantity(cartEntry.key, -1)}
              accessibilityRole="button"
              accessibilityLabel="Decrease quantity"
            >
              <Icon name="minus" size={16} color="#258B3E" />
            </TouchableOpacity>
            <Animated.View style={{ transform: [{ scale: qtyPopScale }] }}>
              <LocalizedText style={styles.qtyStepperText} numberOfLines={1}>
                {cartQty} added
              </LocalizedText>
            </Animated.View>
            <TouchableOpacity
              style={styles.qtyStepperBtn}
              activeOpacity={0.8}
              onPress={() => updateQuantity(cartEntry.key, 1)}
              accessibilityRole="button"
              accessibilityLabel="Increase quantity"
            >
              <Icon name="plus" size={16} color="#258B3E" />
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity style={styles.addToCartBtn} activeOpacity={0.85} onPress={handleAddToCart}>
            <Icon name="shopping-bag" size={18} color="#258B3E" style={{ marginRight: 8 }} />
            <LocalizedText style={styles.addToCartBtnText}>Add to Cart</LocalizedText>
          </TouchableOpacity>
        )}
        <TouchableOpacity style={styles.buyNowBtn} activeOpacity={0.85} onPress={handleBuyNow}>
          <LocalizedText style={styles.buyNowBtnText}>Buy Now</LocalizedText>
        </TouchableOpacity>
      </Animated.View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 10,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#f1f3f2',
  },
  headerIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#f6f8f7',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 18,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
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
    paddingBottom: 110,
  },
  imageContainer: {
    height: 310,
    backgroundColor: '#ffffff',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  imageSlide: {
    width: width,
    height: 270,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  mainImage: {
    width: width * 0.72,
    height: 200,
  },
  angleBadge: {
    position: 'absolute',
    bottom: 6,
    backgroundColor: '#f5f6f8',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e8ecf0',
  },
  angleBadgeText: {
    fontSize: 11,
    fontFamily: 'Poppins-Medium',
    color: '#4a5568',
  },
  paginationContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'absolute',
    bottom: 8,
  },
  dotTouchable: {
    paddingHorizontal: 4,
    paddingVertical: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dot: {
    height: 8,
    borderRadius: 4,
  },
  detailsContainer: {
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  nameAndFavoriteRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  productName: {
    flex: 1,
    fontSize: 20,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
    marginRight: 15,
    lineHeight: 28,
  },
  favoriteCircleButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#ffffff',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#f0f2f5',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 5,
    elevation: 3,
  },
  priceAndRatingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
    marginTop: 4,
  },
  priceContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  currentPrice: {
    fontSize: 22,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
    marginRight: 8,
  },
  originalPrice: {
    fontSize: 15,
    fontFamily: 'Poppins-Medium',
    color: '#9e9e9e',
    textDecorationLine: 'line-through',
    marginRight: 10,
  },
  discountBadge: {
    backgroundColor: 'rgba(85, 204, 112, 0.15)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  discountText: {
    color: '#258B3E',
    fontSize: 11,
    fontFamily: 'Poppins-Bold',
  },
  metaPillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  metaPill: {
    backgroundColor: '#f2f8f5',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  metaPillText: {
    fontSize: 11,
    fontFamily: 'Poppins-SemiBold',
    color: '#258B3E',
  },
  stockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 8,
  },
  packSizeText: {
    fontSize: 13,
    fontFamily: 'Poppins-Medium',
    color: '#666666',
  },
  stockBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  inStockBadge: {
    backgroundColor: 'rgba(37, 139, 62, 0.12)',
  },
  outOfStockBadge: {
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
  },
  stockBadgeText: {
    fontSize: 11,
    fontFamily: 'Poppins-SemiBold',
  },
  inStockText: {
    color: '#258B3E',
  },
  outOfStockText: {
    color: '#dc2626',
  },
  specsCard: {
    backgroundColor: '#f8faf9',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#edf2ef',
  },
  specRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  specLabel: {
    fontSize: 13,
    fontFamily: 'Poppins-Regular',
    color: '#7a7a7a',
  },
  specValue: {
    fontSize: 13,
    fontFamily: 'Poppins-SemiBold',
    color: '#1a1a1a',
  },
  emptyReviewsText: {
    fontSize: 13,
    fontFamily: 'Poppins-Regular',
    color: '#7a7a7a',
    marginBottom: 12,
  },
  ratingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f2f8f5',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
  },
  ratingStarIcon: {
    marginRight: 5,
  },
  ratingBadgeText: {
    fontSize: 14,
    fontFamily: 'Poppins-SemiBold',
    color: '#1A632C',
  },
  starsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 10,
  },
  star: {
    marginRight: 2,
  },
  bottomActionBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: Platform.OS === 'ios' ? 24 : 16,
    borderTopWidth: 1,
    borderTopColor: '#f0f0f0',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 12,
  },
  addToCartBtn: {
    flex: 1,
    height: 50,
    borderRadius: 16,
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#258B3E',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  qtyStepperBox: {
    flex: 1,
    height: 50,
    borderRadius: 16,
    backgroundColor: '#EAF5ED',
    borderWidth: 1.5,
    borderColor: '#258B3E',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    marginRight: 12,
  },
  qtyStepperBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyStepperText: {
    fontSize: 13,
    fontFamily: 'Poppins-SemiBold',
    color: '#1A632C',
  },
  addToCartBtnText: {
    fontSize: 15,
    fontFamily: 'Poppins-Bold',
    color: '#258B3E',
  },
  buyNowBtn: {
    flex: 1,
    height: 50,
    borderRadius: 16,
    backgroundColor: '#258B3E',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#258B3E',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 5,
  },
  buyNowBtnText: {
    fontSize: 15,
    fontFamily: 'Poppins-Bold',
    color: '#ffffff',
  },
  descriptionText: {
    fontSize: 14,
    fontFamily: 'Poppins-Regular',
    color: '#4a4a4a',
    lineHeight: 22,
    marginBottom: 4,
  },
  readMoreText: {
    color: '#258B3E',
    fontFamily: 'Poppins-Medium',
  },
  readMoreButton: {
    marginBottom: 26,
  },
  sectionTitle: {
    fontSize: 18,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
    marginBottom: 14,
    marginTop: 6,
  },
  shopCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#f8faf9',
    borderRadius: 16,
    padding: 14,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#edf2ee',
  },
  shopLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 10,
  },
  shopIconContainer: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(85, 204, 112, 0.15)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  shopInfo: {
    flex: 1,
  },
  shopName: {
    fontSize: 15,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
  },
  shopSubtext: {
    fontSize: 12,
    fontFamily: 'Poppins-Regular',
    color: '#7a7a7a',
    marginTop: 1,
  },
  reviewItem: {
    padding: 14,
    marginBottom: 12,
    borderRadius: 16,
    backgroundColor: '#f8faf8',
  },
  reviewsHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  seeAllReviews: {
    fontSize: 13,
    fontFamily: 'Poppins-SemiBold',
    color: '#258B3E',
  },
  seeAllButton: {
    minHeight: 48,
    marginTop: 2,
    marginBottom: 22,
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
  seeAllButtonText: {
    fontSize: 13,
    fontFamily: 'Poppins-SemiBold',
    color: '#258B3E',
  },
  reviewHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  reviewerInfo: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarPlaceholder: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#e8f6ec',
    marginRight: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarInitial: {
    fontSize: 16,
    fontFamily: 'Poppins-Bold',
    color: '#258B3E',
  },
  reviewerName: {
    fontSize: 14,
    fontFamily: 'Poppins-Medium',
    color: '#1a1a1a',
  },
  reviewDate: {
    fontSize: 12,
    fontFamily: 'Poppins-Regular',
    color: '#9e9e9e',
  },
  reviewText: {
    fontSize: 14,
    fontFamily: 'Poppins-Regular',
    color: '#4a4a4a',
    lineHeight: 20,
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
  similarProductsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  similarCard: {
    width: '48%',
    backgroundColor: '#f8f8f8',
    borderRadius: 18,
    padding: 12,
    marginBottom: 12,
  },
  favoriteIcon: {
    position: 'absolute',
    top: 18,
    right: 18,
    zIndex: 2,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  similarImageBox: {
    width: '100%',
    height: 96,
    borderRadius: 12,
    backgroundColor: '#ffffff',
    overflow: 'hidden',
    marginBottom: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  similarImage: {
    width: '100%',
    height: '100%',
  },
  similarName: {
    fontSize: 14,
    fontFamily: 'Poppins-Medium',
    color: '#1a1a1a',
    height: 40,
    marginBottom: 5,
  },
  similarSize: {
    fontSize: 12,
    fontFamily: 'Poppins-Regular',
    color: '#9e9e9e',
    marginBottom: 10,
  },
  similarPriceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  similarCurrentPrice: {
    fontSize: 14,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
    marginRight: 5,
  },
  similarOriginalPrice: {
    fontSize: 12,
    fontFamily: 'Poppins-Regular',
    color: '#9e9e9e',
    textDecorationLine: 'line-through',
  },
  similarAddBtn: {
    backgroundColor: '#258B3E',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  similarAddBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontFamily: 'Poppins-Medium',
  },
});

export default ProductDetailsScreen;
