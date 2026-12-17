import React, { useState, useRef, useEffect, useCallback } from 'react';
import LocalizedText from '../../../shared/i18n/LocalizedText';
import LocalizedTextInput from '../../../shared/i18n/LocalizedTextInput';
import { View, StyleSheet, ScrollView, StatusBar, Animated, Easing, Image, FlatList, Modal, TouchableWithoutFeedback, Dimensions, RefreshControl, KeyboardAvoidingView, Platform } from 'react-native';
import TouchableOpacity from '../../../shared/components/AnimatedTouchableOpacity';
import BackButton from '../../../shared/components/BackButton';
import Icon from '@react-native-vector-icons/feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { OrderListSkeleton } from '../../../shared/components/ShimmerSkeleton';
import { AnimatedCardEntrance } from '../../../shared/components/AnimatedCardEntrance';
import { ProductDetailPressable } from '../../../shared/components/sharedTransition';
import { useCart } from '../../cart/context/CartContext';
import { useFocusCooldown } from '../../../shared/hooks/useFocusCooldown';
import { useAuth } from '../../auth/context/AuthContext';
import { useFeedback } from '../../../shared/components/feedback/FeedbackProvider';
import { getApiErrorMessage } from '../../../shared/api/apiClient';
import { formatPaiseToRupees } from '../../home/services/homeApi';
import {
  ordersApi,
  mapOrderSummaryToCard,
  resolveOrderItemImage,
  getOrderStatusGroup,
  MappedOrderCard,
} from '../services/ordersApi';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

const TABS = ['All', 'Ongoing', 'Completed', 'Cancelled'];
const ORDERS_PAGE_SIZE = 20;
const TAB_STATUS_FILTERS: Record<string, string[] | undefined> = {
  All: undefined,
  Ongoing: [
    'placed',
    'pending',
    'processing',
    'confirmed',
    'accepted',
    'preparing',
    'packing',
    'ready_for_pickup',
    'assigned',
    'picked_up',
    'out_for_delivery',
  ],
  Completed: ['delivered'],
  Cancelled: ['cancelled', 'rejected'],
};

const ORDERS: MappedOrderCard[] = [];

const DEFAULT_REORDER_ITEMS: any[] = [];

const MyOrdersScreen = ({ navigation }: any) => {
  const { addProducts } = useCart();
  const { isAuthenticated, user } = useAuth();
  const { showToast } = useFeedback();
  const isCustomer = isAuthenticated && user?.role === 'customer';
  const { shouldFetchOnFocus, markFetched } = useFocusCooldown();
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState('All');
  const [orders, setOrders] = useState<MappedOrderCard[]>(ORDERS as MappedOrderCard[]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const orderRequestId = useRef(0);
  const [showRateSheet, setShowRateSheet] = useState(false);
  const [showReorderSheet, setShowReorderSheet] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<any>(null);
  const [rating, setRating] = useState(0);
  const [riderRating, setRiderRating] = useState(0);
  const [review, setReview] = useState('');
  const [submittingRating, setSubmittingRating] = useState(false);
  const [reorderItems, setReorderItems] = useState<any[]>(DEFAULT_REORDER_ITEMS);
  const [reorderStore, setReorderStore] = useState<{ id: string; storeName: string; slug?: string } | null>(null);

  const loadOrders = useCallback(async (isRefresh = false, requestedPage = 1) => {
    const requestId = ++orderRequestId.current;
    if (!isCustomer) {
      setOrders(ORDERS as MappedOrderCard[]);
      setHasMore(false);
      return;
    }
    const pageToLoad = isRefresh ? 1 : requestedPage;
    if (pageToLoad === 1 && isRefresh) {
      setRefreshing(true);
    } else if (pageToLoad === 1) {
      setOrders([]);
      setLoading(true);
    } else {
      setLoadingMore(true);
    }
    try {
      const response = await ordersApi.listOrders({
        page: pageToLoad,
        limit: ORDERS_PAGE_SIZE,
        status: TAB_STATUS_FILTERS[activeTab],
      });
      if (requestId !== orderRequestId.current) return;
      const mapped = (response.data || []).map(mapOrderSummaryToCard);
      setOrders((current) => {
        if (pageToLoad === 1) return mapped;
        const existingIds = new Set(current.map((order) => order.orderId));
        return [...current, ...mapped.filter((order) => !existingIds.has(order.orderId))];
      });
      setPage(response.meta.page);
      setHasMore(response.meta.page < response.meta.pages);
    } catch (error) {
      if (requestId === orderRequestId.current) {
        showToast(getApiErrorMessage(error, 'Unable to load orders.'), 'error');
      }
    } finally {
      if (requestId === orderRequestId.current) {
        markFetched();
        setLoading(false);
        setLoadingMore(false);
        setRefreshing(false);
      }
    }
  }, [activeTab, isCustomer, markFetched, showToast]);

  useEffect(() => {
    loadOrders(false, 1);
    const unsubscribe = navigation?.addListener?.('focus', () => {
      if (shouldFetchOnFocus()) {
        loadOrders(true, 1);
      }
    });
    return unsubscribe;
  }, [loadOrders, navigation, shouldFetchOnFocus]);

  // Keep header immediately visible during screen push transition
  const headerAnim = useRef(new Animated.Value(1)).current;
  const tabsAnim = useRef(new Animated.Value(0)).current;
  const listAnim = useRef(new Animated.Value(0)).current;
  const itemAnims = useRef(ORDERS.map(() => new Animated.Value(0))).current;

  // Sheet animations
  const rateSlide = useRef(new Animated.Value(SCREEN_HEIGHT)).current;
  const rateBackdrop = useRef(new Animated.Value(0)).current;
  const reorderSlide = useRef(new Animated.Value(SCREEN_HEIGHT)).current;
  const reorderBackdrop = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const ease = Easing.bezier(0.22, 1, 0.36, 1);
    Animated.stagger(40, [
      Animated.timing(tabsAnim, { toValue: 1, duration: 240, easing: ease, useNativeDriver: true }),
      Animated.timing(listAnim, { toValue: 1, duration: 260, easing: ease, useNativeDriver: true }),
    ]).start();

    const anims = itemAnims.map((anim) =>
      Animated.timing(anim, {
        toValue: 1,
        duration: 240,
        easing: ease,
        useNativeDriver: true,
      })
    );
    Animated.stagger(28, anims).start();
  }, [itemAnims, listAnim, tabsAnim]);

  // Rate sheet animation
  useEffect(() => {
    if (showRateSheet) {
      setRating(0);
      setReview('');
      Animated.parallel([
        Animated.spring(rateSlide, { toValue: 0, friction: 9, tension: 65, useNativeDriver: true }),
        Animated.timing(rateBackdrop, { toValue: 1, duration: 280, useNativeDriver: true }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(rateSlide, { toValue: SCREEN_HEIGHT, duration: 280, useNativeDriver: true }),
        Animated.timing(rateBackdrop, { toValue: 0, duration: 250, useNativeDriver: true }),
      ]).start();
    }
  }, [rateBackdrop, rateSlide, showRateSheet]);

  // Reorder sheet animation
  useEffect(() => {
    if (showReorderSheet) {
      Animated.parallel([
        Animated.spring(reorderSlide, { toValue: 0, friction: 9, tension: 65, useNativeDriver: true }),
        Animated.timing(reorderBackdrop, { toValue: 1, duration: 280, useNativeDriver: true }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(reorderSlide, { toValue: SCREEN_HEIGHT, duration: 280, useNativeDriver: true }),
        Animated.timing(reorderBackdrop, { toValue: 0, duration: 250, useNativeDriver: true }),
      ]).start();
    }
  }, [reorderBackdrop, reorderSlide, showReorderSheet]);

  const filteredOrders = orders;

  const getStatusIcon = (rawStatus: string) => {
    const group = getOrderStatusGroup(rawStatus);
    if (group === 'completed') return 'check-circle';
    if (group === 'ongoing') {
      return ['assigned', 'picked_up', 'out_for_delivery'].includes(rawStatus)
        ? 'truck'
        : 'clock';
    }
    return group === 'cancelled' ? 'x-circle' : 'alert-circle';
  };

  const loadNextPage = () => {
    if (hasMore && !loading && !loadingMore && !refreshing) {
      void loadOrders(false, page + 1);
    }
  };

  const openRateSheet = (order: any) => {
    setSelectedOrder(order);
    setShowRateSheet(true);
  };

  const openReorderSheet = async (order: any) => {
    setSelectedOrder(order);
    setReorderStore(null);
    setReorderItems(DEFAULT_REORDER_ITEMS.map((i) => ({ ...i })));
    setShowReorderSheet(true);

    const targetOrderId = order?.orderId;
    if (!isCustomer || !targetOrderId) {
      return;
    }

    try {
      const preview = await ordersApi.getReorderPreview(targetOrderId);
      setReorderStore(preview.store ?? null);
      const mappedLines = (preview.lines || []).map((line) => ({
        id: line.productId,
        name: line.name,
        size: line.unit || '1 unit',
        qty: line.available ? Math.max(0, line.addableQty) : 0,
        price: formatPaiseToRupees(line.product?.price ?? 0),
        image: resolveOrderItemImage(line.image || line.product?.images?.[0]),
        store: preview.store ?? undefined,
      }));
      if (mappedLines.length > 0) {
        setReorderItems(mappedLines);
      }
    } catch (error) {
      showToast(getApiErrorMessage(error, 'Unable to load reorder items.'), 'error');
    }
  };

  const submitRating = async () => {
    if (rating <= 0) {
      showToast('Please select a rating first', 'info');
      return;
    }
    const targetOrderId = selectedOrder?.orderId;
    if (!isCustomer || !targetOrderId) {
      setShowRateSheet(false);
      return;
    }
    setSubmittingRating(true);
    try {
      await ordersApi.rateOrder(targetOrderId, {
        storeRating: rating,
        riderRating: riderRating > 0 ? riderRating : undefined,
        comment: review.trim() || undefined,
      });
      setRiderRating(0);
      showToast('Thanks for rating your order!', 'success');
      setShowRateSheet(false);
    } catch (error) {
      showToast(getApiErrorMessage(error, 'Could not submit your rating.'), 'error');
    } finally {
      setSubmittingRating(false);
    }
  };

  const updateQty = (id: string, delta: number) => {
    setReorderItems((prev) =>
      prev.map((item) => {
        if (item.id === id) {
          return { ...item, qty: Math.max(0, item.qty + delta) };
        }
        return item;
      })
    );
  };

  const totalItems = reorderItems.reduce((sum, i) => sum + i.qty, 0);
  const totalPrice = reorderItems
    .reduce((sum, i) => sum + parseFloat(i.price.replace(/[^0-9.]/g, '')) * i.qty, 0)
    .toFixed(2);

  const confirmReorder = () => {
    const itemsToAdd = reorderItems.filter((i) => i.qty > 0);
    if (itemsToAdd.length === 0) {
      showToast('Select at least 1 item to reorder', 'info');
      return;
    }
    addProducts(itemsToAdd.flatMap((item) =>
      Array.from({ length: item.qty }, () => ({
        id: item.id,
        name: item.name,
        size: item.size,
        price: item.price,
        image: item.image,
        store: item.store ?? reorderStore ?? undefined,
      })),
    ));
    setShowReorderSheet(false);
    navigation.navigate('MainNavigation', { screen: 'Cart' });
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <StatusBar barStyle="dark-content" />

      {/* Header */}
      <Animated.View
        style={[
          styles.header,
          {
            opacity: headerAnim,
            transform: [{ translateY: headerAnim.interpolate({ inputRange: [0, 1], outputRange: [-16, 0] }) }],
          },
        ]}
      >
        <BackButton onPress={() => navigation.goBack()} />
        <LocalizedText style={styles.headerTitle}>My Orders</LocalizedText>
        <View style={{ width: 40 }} />
      </Animated.View>

      {/* Tabs */}
      <Animated.View
        style={[
          styles.tabsContainer,
          {
            opacity: tabsAnim,
            transform: [{ translateY: tabsAnim.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
          },
        ]}
      >
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabsScroll}>
          {TABS.map((tab) => (
            <TouchableOpacity
              key={tab}
              style={[styles.tab, activeTab === tab && styles.tabActive]}
              onPress={() => setActiveTab(tab)}
              activeOpacity={0.8}
            >
              <LocalizedText style={[styles.tabText, activeTab === tab && styles.tabTextActive]}>{tab}</LocalizedText>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </Animated.View>

      {/* Orders List */}
      <Animated.View style={{ flex: 1, opacity: listAnim }}>
        {loading && orders.length === 0 ? (
          <OrderListSkeleton count={4} />
        ) : filteredOrders.length === 0 ? (
          <View style={styles.emptyContainer}>
            <View style={styles.emptyIconWrapper}>
              <Icon name="package" size={42} color="#258B3E" />
            </View>
            <LocalizedText style={styles.emptyTitle}>No orders found</LocalizedText>
            <LocalizedText style={styles.emptySubtitle}>You don’t have any {activeTab.toLowerCase()} orders yet.</LocalizedText>
            <TouchableOpacity style={styles.shopNowBtn} activeOpacity={0.85} onPress={() => navigation.navigate('MainNavigation', { screen: 'Home' })}>
              <LocalizedText style={styles.shopNowBtnText}>Start Shopping</LocalizedText>
            </TouchableOpacity>
          </View>
        ) : (
          <FlatList
            data={filteredOrders}
            keyExtractor={(item) => item.orderId || item.id}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={() => loadOrders(true, 1)} colors={['#258B3E']} tintColor="#258B3E" />
            }
            onEndReached={loadNextPage}
            onEndReachedThreshold={0.4}
            ListFooterComponent={loadingMore ? <OrderListSkeleton count={1} /> : undefined}
            contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 24 }]}
            renderItem={({ item, index }) => {
              return (
                <AnimatedCardEntrance index={index}>
                  <TouchableOpacity
                    style={styles.orderCard}
                    activeOpacity={0.85}
                    onPress={() => navigation.navigate('OrderDetailsScreen', { order: item })}
                  >
                    <View style={styles.orderTop}>
                      <View>
                        <LocalizedText style={styles.orderId}>{item.id}</LocalizedText>
                        <LocalizedText style={styles.orderDate}>{item.date}</LocalizedText>
                      </View>
                      <View style={[styles.statusBadge, { backgroundColor: `${item.statusColor}18` }]}>
                        <Icon name={getStatusIcon(item.rawStatus) as any} size={13} color={item.statusColor} style={{ marginRight: 5 }} />
                        <LocalizedText style={[styles.statusText, { color: item.statusColor }]}>{item.status}</LocalizedText>
                      </View>
                    </View>

                    <View style={styles.productRow}>
                      <View style={styles.productImageWrapper}>
                        <Image source={{ uri: item.image }} style={styles.productImage} resizeMode="contain" />
                      </View>
                      <View style={styles.productInfo}>
                        <LocalizedText style={styles.productNames} numberOfLines={1}>{item.products}</LocalizedText>
                        <LocalizedText style={styles.itemCount}>{item.items} {item.items === 1 ? 'item' : 'items'}</LocalizedText>
                      </View>
                      <LocalizedText style={styles.orderTotal}>{item.total}</LocalizedText>
                    </View>

                    <View style={styles.orderActions}>
                      {item.status === 'Delivered' && (
                        <>
                          <TouchableOpacity style={styles.actionBtn} activeOpacity={0.8} onPress={() => openReorderSheet(item)}>
                            <LocalizedText style={styles.actionBtnText}>Reorder</LocalizedText>
                          </TouchableOpacity>
                          <TouchableOpacity style={[styles.actionBtn, styles.actionBtnOutline]} activeOpacity={0.8} onPress={() => openRateSheet(item)}>
                            <LocalizedText style={[styles.actionBtnText, styles.actionBtnTextOutline]}>Rate Order</LocalizedText>
                          </TouchableOpacity>
                        </>
                      )}
                      {(item.status === 'On the way' || item.status === 'Processing') && (
                        <TouchableOpacity style={styles.actionBtn} activeOpacity={0.8} onPress={() => navigation.navigate('TrackOrderScreen', { order: item })}>
                          <LocalizedText style={styles.actionBtnText}>Track Order</LocalizedText>
                        </TouchableOpacity>
                      )}
                      {item.status === 'Cancelled' && (
                        <TouchableOpacity style={styles.actionBtn} activeOpacity={0.8} onPress={() => openReorderSheet(item)}>
                          <LocalizedText style={styles.actionBtnText}>Order Again</LocalizedText>
                        </TouchableOpacity>
                      )}
                    </View>
                  </TouchableOpacity>
                </AnimatedCardEntrance>
              );
            }}
          />
        )}
      </Animated.View>

      {/* ==================== RATE ORDER SHEET ==================== */}
      <Modal transparent visible={showRateSheet} animationType="none" statusBarTranslucent>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
        <View style={styles.sheetContainer}>
          <TouchableWithoutFeedback onPress={() => setShowRateSheet(false)}>
            <Animated.View style={[styles.sheetBackdrop, { opacity: rateBackdrop.interpolate({ inputRange: [0, 1], outputRange: [0, 0.5] }) }]} />
          </TouchableWithoutFeedback>
          <Animated.View style={[styles.sheet, { paddingBottom: insets.bottom + 20, transform: [{ translateY: rateSlide }] }]}>
            <View style={styles.sheetHandle} />
            <LocalizedText style={styles.sheetTitle}>Rate your order</LocalizedText>
            <LocalizedText style={styles.sheetSubtitle}>{selectedOrder ? `How was order ${selectedOrder.id}?` : 'How was your experience?'}</LocalizedText>
            <View style={styles.starsRow}>
              {[1, 2, 3, 4, 5].map((star) => (
                <TouchableOpacity key={star} onPress={() => setRating(star)} activeOpacity={0.7}>
                  <Icon name="star" size={34} color={star <= rating ? '#FFB800' : '#e0e0e0'} style={{ marginHorizontal: 6 }} />
                </TouchableOpacity>
              ))}
            </View>
            <LocalizedText style={styles.sheetSubtitle}>Delivery partner (optional)</LocalizedText>
            <View style={styles.starsRow}>
              {[1, 2, 3, 4, 5].map((star) => (
                <TouchableOpacity
                  key={star}
                  onPress={() => setRiderRating((prev) => (prev === star ? 0 : star))}
                  activeOpacity={0.7}
                >
                  <Icon name="star" size={28} color={star <= riderRating ? '#258B3E' : '#e0e0e0'} style={{ marginHorizontal: 6 }} />
                </TouchableOpacity>
              ))}
            </View>
            <LocalizedTextInput
              style={styles.reviewInput}
              placeholder="Write a review (optional)"
              placeholderTextColor="#9e9e9e"
              multiline
              value={review}
              onChangeText={setReview}
            />
            <TouchableOpacity
              style={[styles.submitBtn, (rating === 0 || submittingRating) && styles.submitBtnDisabled]}
              disabled={rating === 0 || submittingRating}
              activeOpacity={0.85}
              onPress={submitRating}
            >
              <LocalizedText style={styles.submitBtnText}>
                {submittingRating ? 'Submitting...' : 'Submit Rating'}
              </LocalizedText>
            </TouchableOpacity>
          </Animated.View>
        </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ==================== REORDER SHEET ==================== */}
      <Modal transparent visible={showReorderSheet} animationType="none" statusBarTranslucent>
        <View style={styles.sheetContainer}>
          <TouchableWithoutFeedback onPress={() => setShowReorderSheet(false)}>
            <Animated.View style={[styles.sheetBackdrop, { opacity: reorderBackdrop.interpolate({ inputRange: [0, 1], outputRange: [0, 0.5] }) }]} />
          </TouchableWithoutFeedback>
          <Animated.View style={[styles.reorderSheet, { paddingBottom: insets.bottom + 16, transform: [{ translateY: reorderSlide }] }]}>
            <View style={styles.sheetHandle} />
            <View style={styles.reorderHeader}>
              <LocalizedText style={styles.sheetTitle}>Reorder Items</LocalizedText>
              <LocalizedText style={styles.sheetSubtitle}>from {selectedOrder?.id || 'Order'}</LocalizedText>
            </View>

            <ScrollView style={styles.reorderList} showsVerticalScrollIndicator={false} bounces={false}>
              {reorderItems.map((item) => (
                <View key={item.id} style={styles.reorderItemRow}>
                  <ProductDetailPressable
                    item={item}
                    style={styles.reorderProduct}
                    onOpen={(openProduct) => {
                      setShowReorderSheet(false);
                      setTimeout(openProduct, 300);
                    }}
                  >
                    <View style={styles.reorderImageWrapper}>
                      <Image source={{ uri: item.image }} style={styles.reorderImage} resizeMode="contain" />
                    </View>
                    <View style={styles.reorderItemInfo}>
                      <LocalizedText style={styles.reorderItemName} numberOfLines={1}>{item.name}</LocalizedText>
                      <LocalizedText style={styles.reorderItemSize}>{item.size}</LocalizedText>
                      <LocalizedText style={styles.reorderItemPrice}>{item.price}</LocalizedText>
                    </View>
                  </ProductDetailPressable>
                  <View style={styles.qtyControl}>
                    {item.qty === 0 ? (
                      <TouchableOpacity style={styles.addBtn} onPress={() => updateQty(item.id, 1)} activeOpacity={0.8}>
                        <LocalizedText style={styles.addBtnText}>ADD</LocalizedText>
                      </TouchableOpacity>
                    ) : (
                      <View style={styles.qtyRow}>
                        <TouchableOpacity style={styles.qtyBtn} onPress={() => updateQty(item.id, -1)} activeOpacity={0.7}>
                          <Icon name="minus" size={16} color="#258B3E" />
                        </TouchableOpacity>
                        <LocalizedText style={styles.qtyText}>{item.qty}</LocalizedText>
                        <TouchableOpacity style={styles.qtyBtn} onPress={() => updateQty(item.id, 1)} activeOpacity={0.7}>
                          <Icon name="plus" size={16} color="#258B3E" />
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                </View>
              ))}
            </ScrollView>

            <View style={styles.reorderFooter}>
              <View style={styles.totalRow}>
                <LocalizedText style={styles.totalLabel}>{totalItems} {totalItems === 1 ? 'item' : 'items'}</LocalizedText>
                <LocalizedText style={styles.totalValue}>₹{totalPrice}</LocalizedText>
              </View>
              <TouchableOpacity
                style={[styles.confirmBtn, totalItems === 0 && styles.confirmBtnDisabled]}
                activeOpacity={0.85}
                disabled={totalItems === 0}
                onPress={confirmReorder}
              >
                <LocalizedText style={styles.confirmBtnText}>{totalItems === 0 ? 'No items selected' : 'Add to Cart'}</LocalizedText>
                {totalItems > 0 && <Icon name="shopping-bag" size={18} color="#ffffff" style={{ marginLeft: 8 }} />}
              </TouchableOpacity>
            </View>
          </Animated.View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#ffffff' },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 12, backgroundColor: '#ffffff',
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#f0f0f0',
  },
  backButton: { width: 40, height: 40, justifyContent: 'center', alignItems: 'flex-start' },
  headerTitle: { fontSize: 18, fontFamily: 'Poppins-Bold', color: '#1a1a1a' },
  tabsContainer: { backgroundColor: '#ffffff', paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#f0f0f0' },
  tabsScroll: { paddingHorizontal: 16 },
  tab: { paddingHorizontal: 18, paddingVertical: 8, borderRadius: 20, backgroundColor: '#f5f6f8', marginRight: 10 },
  tabActive: { backgroundColor: '#258B3E' },
  tabText: { fontSize: 13, fontFamily: 'Poppins-Medium', color: '#7a7a7a' },
  tabTextActive: { color: '#ffffff', fontFamily: 'Poppins-SemiBold' },
  listContent: { paddingHorizontal: 16, paddingTop: 16 },
  orderCard: {
    backgroundColor: '#ffffff', borderRadius: 18, padding: 16, marginBottom: 14,
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.04, shadowRadius: 8, elevation: 2,
  },
  orderTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14 },
  orderId: { fontSize: 15, fontFamily: 'Poppins-SemiBold', color: '#1a1a1a' },
  orderDate: { fontSize: 12, fontFamily: 'Poppins-Regular', color: '#9e9e9e', marginTop: 2 },
  statusBadge: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 },
  statusText: { fontSize: 12, fontFamily: 'Poppins-SemiBold' },
  productRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
  productImageWrapper: { width: 52, height: 52, borderRadius: 12, backgroundColor: '#f5f6f8', justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  productImage: { width: 34, height: 34 },
  productInfo: { flex: 1 },
  productNames: { fontSize: 14, fontFamily: 'Poppins-Medium', color: '#1a1a1a', marginBottom: 2 },
  itemCount: { fontSize: 12, fontFamily: 'Poppins-Regular', color: '#9e9e9e' },
  orderTotal: { fontSize: 16, fontFamily: 'Poppins-Bold', color: '#1a1a1a' },
  orderActions: { flexDirection: 'row', gap: 10 },
  actionBtn: { flex: 1, height: 40, borderRadius: 12, backgroundColor: '#258B3E', justifyContent: 'center', alignItems: 'center' },
  actionBtnOutline: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: '#258B3E' },
  actionBtnText: { fontSize: 13, fontFamily: 'Poppins-SemiBold', color: '#ffffff' },
  actionBtnTextOutline: { color: '#258B3E' },
  emptyContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 40 },
  emptyIconWrapper: { width: 90, height: 90, borderRadius: 45, backgroundColor: 'rgba(85, 204, 112, 0.12)', justifyContent: 'center', alignItems: 'center', marginBottom: 20 },
  emptyTitle: { fontSize: 18, fontFamily: 'Poppins-Bold', color: '#1a1a1a', marginBottom: 8 },
  emptySubtitle: { fontSize: 14, fontFamily: 'Poppins-Regular', color: '#9e9e9e', textAlign: 'center', lineHeight: 22, marginBottom: 28 },
  shopNowBtn: { backgroundColor: '#258B3E', paddingHorizontal: 28, paddingVertical: 14, borderRadius: 14 },
  shopNowBtnText: { fontSize: 15, fontFamily: 'Poppins-Bold', color: '#ffffff' },

  // Sheets common
  sheetContainer: { flex: 1, justifyContent: 'flex-end' },
  sheetBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: '#000' },
  sheet: { backgroundColor: '#ffffff', borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 24, paddingTop: 12 },
  sheetHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: '#e0e0e0', alignSelf: 'center', marginBottom: 20 },
  sheetTitle: { fontSize: 20, fontFamily: 'Poppins-Bold', color: '#1a1a1a', textAlign: 'center' },
  sheetSubtitle: { fontSize: 14, fontFamily: 'Poppins-Regular', color: '#7a7a7a', textAlign: 'center', marginTop: 6, marginBottom: 24 },
  starsRow: { flexDirection: 'row', justifyContent: 'center', marginBottom: 24 },
  reviewInput: { backgroundColor: '#f5f6f8', borderRadius: 14, padding: 16, height: 100, textAlignVertical: 'top', fontSize: 14, fontFamily: 'Poppins-Regular', color: '#1a1a1a', marginBottom: 20 },
  submitBtn: { backgroundColor: '#258B3E', height: 52, borderRadius: 16, justifyContent: 'center', alignItems: 'center' },
  submitBtnDisabled: { backgroundColor: '#c8e6d0' },
  submitBtnText: { fontSize: 16, fontFamily: 'Poppins-Bold', color: '#ffffff' },

  // Reorder specific
  reorderSheet: { backgroundColor: '#ffffff', borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 12, maxHeight: SCREEN_HEIGHT * 0.75 },
  reorderHeader: { paddingHorizontal: 24, marginBottom: 8 },
  reorderList: { paddingHorizontal: 20, maxHeight: 300 },
  reorderItemRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#f0f0f0' },
  reorderProduct: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  reorderImageWrapper: { width: 56, height: 56, borderRadius: 14, backgroundColor: '#f5f6f8', justifyContent: 'center', alignItems: 'center', marginRight: 14 },
  reorderImage: { width: 36, height: 36 },
  reorderItemInfo: { flex: 1 },
  reorderItemName: { fontSize: 14, fontFamily: 'Poppins-SemiBold', color: '#1a1a1a' },
  reorderItemSize: { fontSize: 12, fontFamily: 'Poppins-Regular', color: '#9e9e9e', marginTop: 2 },
  reorderItemPrice: { fontSize: 14, fontFamily: 'Poppins-Bold', color: '#1a1a1a', marginTop: 4 },
  qtyControl: { marginLeft: 10 },
  addBtn: { backgroundColor: '#258B3E', paddingHorizontal: 16, paddingVertical: 8, borderRadius: 10 },
  addBtnText: { fontSize: 13, fontFamily: 'Poppins-Bold', color: '#ffffff' },
  qtyRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#EAF5ED', borderRadius: 10, borderWidth: 1, borderColor: '#EAF5ED' },
  qtyBtn: { width: 34, height: 34, justifyContent: 'center', alignItems: 'center' },
  qtyText: { fontSize: 15, fontFamily: 'Poppins-Bold', color: '#1a1a1a', minWidth: 28, textAlign: 'center' },
  reorderFooter: { paddingHorizontal: 20, paddingTop: 16, borderTopWidth: 1, borderTopColor: '#f0f0f0' },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  totalLabel: { fontSize: 14, fontFamily: 'Poppins-Medium', color: '#7a7a7a' },
  totalValue: { fontSize: 20, fontFamily: 'Poppins-Bold', color: '#1a1a1a' },
  confirmBtn: { backgroundColor: '#258B3E', height: 54, borderRadius: 16, flexDirection: 'row', justifyContent: 'center', alignItems: 'center' },
  confirmBtnDisabled: { backgroundColor: '#c8e6d0' },
  confirmBtnText: { fontSize: 16, fontFamily: 'Poppins-Bold', color: '#ffffff' },
});

export default MyOrdersScreen;