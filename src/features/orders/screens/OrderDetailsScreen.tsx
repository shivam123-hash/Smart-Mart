import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import LocalizedText from '../../../shared/i18n/LocalizedText';
import { View, StyleSheet, ScrollView, RefreshControl, StatusBar, Animated, Easing, Image, Alert } from 'react-native';
import TouchableOpacity from '../../../shared/components/AnimatedTouchableOpacity';
import BackButton from '../../../shared/components/BackButton';
import Icon from '@react-native-vector-icons/feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ProductDetailPressable } from '../../../shared/components/sharedTransition';
import RateOrderSheet from '../components/RateOrderSheet';
import ReorderSheet from '../components/ReorderSheet';
import { useCart } from '../../cart/context/CartContext';
import { useAuth } from '../../auth/context/AuthContext';
import { useFeedback } from '../../../shared/components/feedback/FeedbackProvider';
import { getApiErrorMessage } from '../../../shared/api/apiClient';
import { formatPaiseToRupees } from '../../home/services/homeApi';
import {
    ordersApi,
    formatOrderStatusLabel,
    resolveOrderItemImage,
    OrderDetail,
} from '../services/ordersApi';

interface OrderItem {
    id: string;
    name: string;
    size: string;
    qty: number;
    price: string; // unit price, e.g. '₹12'
    image: string;
    store?: { id: string; storeName: string; slug: string };
}

const STATUS_COLORS: Record<string, string> = {
    Delivered: '#258B3E',
    'On the way': '#4A90E2',
    Processing: '#F39C12',
    Cancelled: '#ff4d4f',
};

// Fallback data for when the screen is opened without route params.
// Replace with data from your API / navigation params.
const DEFAULT_ITEMS: OrderItem[] = [];

const DEFAULT_ORDER = {
    id: '',
    date: '',
    status: 'Processing',
    deliveryFee: 0,
    tax: 0,
    addressType: 'Delivery Address',
    address: 'Not available',
};

const toNumber = (price: string) => parseFloat(String(price).replace(/[^0-9.]/g, '')) || 0;
const money = (n: number) => `₹${n.toFixed(2)}`;

const OrderDetailsScreen = ({ route, navigation }: any) => {
    const insets = useSafeAreaInsets();
    const { addProducts } = useCart();
    const { isAuthenticated, user } = useAuth();
    const { showToast } = useFeedback();
    const isCustomer = isAuthenticated && user?.role === 'customer';
    const routeOrder = useMemo(() => route?.params?.order || {}, [route?.params?.order]);
    const targetOrderId: string | undefined = routeOrder?.orderId || route?.params?.orderId;

    const [detail, setDetail] = useState<OrderDetail | null>(null);
    const [cancelling, setCancelling] = useState(false);
    const [reorderItems, setReorderItems] = useState<OrderItem[] | null>(null);
    const [refreshing, setRefreshing] = useState(false);

    const loadDetail = useCallback(async () => {
        if (!isCustomer || !targetOrderId) {
            return;
        }
        try {
            const data = await ordersApi.getOrderDetail(targetOrderId);
            setDetail(data);
        } catch (error) {
            showToast(getApiErrorMessage(error, 'Unable to load order details.'), 'error');
        }
    }, [isCustomer, targetOrderId, showToast]);

    useEffect(() => {
        loadDetail();
    }, [loadDetail]);

    const handleRefresh = useCallback(async () => {
        setRefreshing(true);
        try {
            await loadDetail();
        } finally {
            setRefreshing(false);
        }
    }, [loadDetail]);

    const order = useMemo(() => {
        if (!detail) {
            return { ...DEFAULT_ORDER, ...routeOrder };
        }
        const statusInfo = formatOrderStatusLabel(detail.status);
        const placedDate = new Date(detail.placedAt);
        const formattedAddress = [
            detail.address?.line1,
            detail.address?.line2,
            detail.address?.city,
            detail.address?.pincode,
        ]
            .filter(Boolean)
            .join(', ');

        return {
            ...DEFAULT_ORDER,
            ...routeOrder,
            id: detail.orderNo || detail.id,
            orderId: detail.id,
            date: Number.isNaN(placedDate.getTime()) ? detail.placedAt : placedDate.toLocaleString(),
            status: statusInfo.label,
            statusColor: statusInfo.color,
            deliveryFee: (detail.pricing?.deliveryFee ?? 0) / 100,
            tax: (detail.pricing?.taxes ?? 0) / 100,
            addressType: detail.address?.label || 'Delivery Address',
            address: formattedAddress || DEFAULT_ORDER.address,
            rating: detail.rating?.storeRating ?? 0,
            canCancel: detail.canCancel,
            store: detail.store ?? undefined,
        };
    }, [detail, routeOrder]);

    const items: OrderItem[] = useMemo(() => {
        if (detail?.items?.length) {
            return detail.items.map((item) => ({
                id: item.productId,
                name: item.name,
                size: item.unit || '1 unit',
                qty: item.qty,
                price: formatPaiseToRupees(item.price),
                image: resolveOrderItemImage(item.image),
                store: detail.store ?? undefined,
            }));
        }
        return order.items?.length ? order.items : DEFAULT_ITEMS;
    }, [detail, order.items]);

    const statusColor: string = order.statusColor ?? STATUS_COLORS[order.status] ?? '#258B3E';

    // Bill is always computed from the items, so the lines and the total can never disagree.
    const bill = useMemo(() => {
        if (detail?.pricing) {
            return {
                itemTotal: detail.pricing.itemsSubtotal / 100,
                discount: (detail.pricing.discount ?? 0) / 100,
                deliveryFee: detail.pricing.deliveryFee / 100,
                tax: detail.pricing.taxes / 100,
                grandTotal: detail.pricing.grandTotal / 100,
            };
        }
        const itemTotal = items.reduce((sum, i) => sum + toNumber(i.price) * i.qty, 0);
        const deliveryFee = Number(order.deliveryFee) || 0;
        const tax = Number(order.tax) || 0;
        return { itemTotal, discount: 0, deliveryFee, tax, grandTotal: itemTotal + deliveryFee + tax };
    }, [detail, items, order.deliveryFee, order.tax]);

    const [showRate, setShowRate] = useState(false);
    const [showReorder, setShowReorder] = useState(false);
    const [rated, setRated] = useState<number>(order.rating || 0);

    useEffect(() => {
        if (detail?.rating?.storeRating) {
            setRated(detail.rating.storeRating);
        }
    }, [detail?.rating?.storeRating]);

    // Animations
    const headerAnim = useRef(new Animated.Value(0)).current;
    const sectionAnims = useRef([0, 1, 2, 3, 4].map(() => new Animated.Value(0))).current;

    useEffect(() => {
        Animated.timing(headerAnim, {
            toValue: 1,
            duration: 380,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
        }).start();

        Animated.stagger(
            80,
            sectionAnims.map((anim) =>
                Animated.timing(anim, {
                    toValue: 1,
                    duration: 420,
                    delay: 120,
                    easing: Easing.out(Easing.cubic),
                    useNativeDriver: true,
                })
            )
        ).start();
    }, [headerAnim, sectionAnims]);

    const sectionStyle = (index: number) => ({
        opacity: sectionAnims[index],
        transform: [
            {
                translateY: sectionAnims[index].interpolate({
                    inputRange: [0, 1],
                    outputRange: [24, 0],
                }),
            },
        ],
    });

    const handleSubmitRating = async (stars: number, reviewText: string, riderStars?: number) => {
        if (!isCustomer || !targetOrderId) {
            setRated(stars);
            setShowRate(false);
            return;
        }
        try {
            await ordersApi.rateOrder(targetOrderId, {
                storeRating: stars,
                riderRating: riderStars,
                comment: reviewText.trim() || undefined,
            });
            setRated(stars);
            setShowRate(false);
            showToast('Thanks for rating your order!', 'success');
        } catch (error) {
            showToast(getApiErrorMessage(error, 'Could not submit your rating.'), 'error');
        }
    };

    const handleOpenReorder = async () => {
        if (!isCustomer || !targetOrderId) {
            setReorderItems(items);
            setShowReorder(true);
            return;
        }
        try {
            const preview = await ordersApi.getReorderPreview(targetOrderId);
            const mappedLines: OrderItem[] = (preview.lines || []).map((line) => ({
                id: line.productId,
                name: line.name,
                size: line.unit || '1 unit',
                qty: line.available ? Math.max(0, line.addableQty) : 0,
                price: formatPaiseToRupees(line.product?.price ?? 0),
                image: resolveOrderItemImage(line.image || line.product?.images?.[0]),
                store: preview.store ?? undefined,
            }));
            setReorderItems(mappedLines.length > 0 ? mappedLines : items);
        } catch (error) {
            showToast(
                `Could not load current reorder availability. ${getApiErrorMessage(error)} Showing the saved order items instead.`,
                'error',
            );
            setReorderItems(items);
        }
        setShowReorder(true);
    };

    const handleCancelOrder = () => {
        if (!targetOrderId || cancelling) {
            return;
        }
        Alert.alert(
            'Cancel Order',
            `Are you sure you want to cancel order ${order.id}?`,
            [
                { text: 'Keep Order', style: 'cancel' },
                {
                    text: 'Cancel Order',
                    style: 'destructive',
                    onPress: async () => {
                        setCancelling(true);
                        try {
                            const result = await ordersApi.cancelOrder(targetOrderId, 'Cancelled by customer');
                            setDetail((current) =>
                                current
                                    ? {
                                        ...current,
                                        status: result.status,
                                        payment: result.payment,
                                        statusHistory: result.statusHistory,
                                        cancellation: result.cancellation,
                                        canCancel: false,
                                    }
                                    : current,
                            );
                            showToast('Order cancelled successfully', 'success');
                        } catch (error) {
                            showToast(getApiErrorMessage(error, 'Could not cancel the order.'), 'error');
                        } finally {
                            setCancelling(false);
                        }
                    },
                },
            ],
        );
    };

    const handleReorderConfirm = (selected: OrderItem[]) => {
        addProducts(selected.flatMap((item) =>
            Array.from({ length: item.qty }, () => ({
                id: item.id,
                name: item.name,
                size: item.size,
                price: item.price,
                image: item.image,
                store: item.store ?? order.store ?? undefined,
            })),
        ));
        navigation.navigate('MainNavigation', { screen: 'Cart' });
    };

    const isDelivered = order.status === 'Delivered';
    const isActive = order.status === 'On the way' || order.status === 'Processing';

    return (
        <View style={[styles.root, { paddingTop: insets.top }]}>
            <StatusBar barStyle="dark-content" />

            {/* Header */}
            <Animated.View
                style={[
                    styles.header,
                    {
                        opacity: headerAnim,
                        transform: [
                            {
                                translateY: headerAnim.interpolate({
                                    inputRange: [0, 1],
                                    outputRange: [-16, 0],
                                }),
                            },
                        ],
                    },
                ]}
            >
                <BackButton onPress={() => navigation.goBack()} />
                <LocalizedText style={styles.headerTitle}>Order Details</LocalizedText>
                <View style={{ width: 40 }} />
            </Animated.View>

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
                    { paddingBottom: insets.bottom + 30 },
                ]}
            >
                {/* Status Card */}
                <Animated.View style={[styles.statusCard, sectionStyle(0)]}>
                    <View style={{ flex: 1 }}>
                        <LocalizedText style={styles.orderId}>{order.id}</LocalizedText>
                        <LocalizedText style={styles.orderDate}>{order.date}</LocalizedText>
                    </View>
                    <View style={[styles.statusBadge, { backgroundColor: `${statusColor}1F` }]}>
                        <LocalizedText style={[styles.statusText, { color: statusColor }]}>
                            {order.status}
                        </LocalizedText>
                    </View>
                </Animated.View>

                {/* Items */}
                <Animated.View style={sectionStyle(1)}>
                    <LocalizedText style={styles.sectionTitle}>Items ({items.length})</LocalizedText>
                    <View style={styles.card}>
                        {items.map((item, index) => {
                            const unit = toNumber(item.price);
                            const isLast = index === items.length - 1;
                            return (
                                <View
                                    key={item.id}
                                    style={[styles.itemRow, !isLast && styles.itemDivider]}
                                >
                                    <ProductDetailPressable item={item} style={styles.orderProduct}>
                                        <View style={styles.itemImageWrapper}>
                                            <Image
                                                source={{ uri: item.image }}
                                                style={styles.itemImage}
                                                resizeMode="contain"
                                            />
                                        </View>
                                        <View style={styles.itemInfo}>
                                            <LocalizedText style={styles.itemName} numberOfLines={1}>
                                                {item.name}
                                            </LocalizedText>
                                            <LocalizedText style={styles.itemSize}>
                                                {item.size} • Qty: {item.qty}
                                            </LocalizedText>
                                        </View>
                                        <View style={styles.itemPriceCol}>
                                            <LocalizedText style={styles.itemPrice}>{money(unit * item.qty)}</LocalizedText>
                                            {item.qty > 1 && (
                                                <LocalizedText style={styles.itemEach}>{money(unit)} each</LocalizedText>
                                            )}
                                        </View>
                                    </ProductDetailPressable>
                                </View>
                            );
                        })}
                    </View>
                </Animated.View>

                {/* Bill Summary */}
                <Animated.View style={sectionStyle(2)}>
                    <LocalizedText style={styles.sectionTitle}>Bill Summary</LocalizedText>
                    <View style={[styles.card, styles.billCard]}>
                        <View style={styles.billRow}>
                            <LocalizedText style={styles.billLabel}>Item Total</LocalizedText>
                            <LocalizedText style={styles.billValue}>{money(bill.itemTotal)}</LocalizedText>
                        </View>
                        {bill.discount > 0 && (
                            <View style={styles.billRow}>
                                <LocalizedText style={styles.billLabel}>Discount</LocalizedText>
                                <LocalizedText style={[styles.billValue, { color: '#258B3E' }]}>−{money(bill.discount)}</LocalizedText>
                            </View>
                        )}
                        <View style={styles.billRow}>
                            <LocalizedText style={styles.billLabel}>Delivery Fee</LocalizedText>
                            <LocalizedText style={styles.billValue}>{money(bill.deliveryFee)}</LocalizedText>
                        </View>
                        <View style={styles.billRow}>
                            <LocalizedText style={styles.billLabel}>Tax</LocalizedText>
                            <LocalizedText style={styles.billValue}>{money(bill.tax)}</LocalizedText>
                        </View>
                        <View style={styles.divider} />
                        <View style={[styles.billRow, { marginBottom: 0 }]}>
                            <LocalizedText style={styles.totalLabel}>Grand Total</LocalizedText>
                            <LocalizedText style={styles.totalValue}>{money(bill.grandTotal)}</LocalizedText>
                        </View>
                    </View>
                </Animated.View>

                {/* Delivery Address */}
                <Animated.View style={sectionStyle(3)}>
                    <LocalizedText style={styles.sectionTitle}>Delivery Address</LocalizedText>
                    <View style={styles.addressCard}>
                        <View style={styles.addressIcon}>
                            <Icon name="map-pin" size={18} color="#258B3E" />
                        </View>
                        <View style={{ flex: 1 }}>
                            <LocalizedText style={styles.addressType}>{order.addressType}</LocalizedText>
                            <LocalizedText style={styles.addressText}>{order.address}</LocalizedText>
                        </View>
                    </View>
                </Animated.View>

                {/* Actions */}
                <Animated.View style={sectionStyle(4)}>
                    {isDelivered && (
                        <View style={styles.actionsRow}>
                            {rated > 0 ? (
                                <View style={styles.ratedBtn}>
                                    <Icon name="star" size={16} color="#FFB800" style={{ marginRight: 8 }} />
                                    <LocalizedText style={styles.ratedBtnText}>Rated {rated}/5</LocalizedText>
                                </View>
                            ) : (
                                <TouchableOpacity
                                    style={styles.outlineBtn}
                                    activeOpacity={0.85}
                                    onPress={() => setShowRate(true)}
                                >
                                    <LocalizedText style={styles.outlineBtnText}>Rate Order</LocalizedText>
                                </TouchableOpacity>
                            )}

                            <TouchableOpacity
                                style={styles.primaryBtn}
                                activeOpacity={0.85}
                                onPress={handleOpenReorder}
                            >
                                <LocalizedText style={styles.primaryBtnText}>Reorder</LocalizedText>
                            </TouchableOpacity>
                        </View>
                    )}

                    {isActive && (
                        <>
                            <TouchableOpacity
                                style={styles.primaryBtnFull}
                                activeOpacity={0.85}
                                onPress={() => navigation.navigate('TrackOrderScreen', { order })}
                            >
                                <Icon name="truck" size={18} color="#ffffff" style={{ marginRight: 8 }} />
                                <LocalizedText style={styles.primaryBtnText}>Track Order</LocalizedText>
                            </TouchableOpacity>
                            {detail?.canCancel && (
                                <TouchableOpacity
                                    style={[styles.cancelBtnFull, cancelling && { opacity: 0.6 }]}
                                    activeOpacity={0.85}
                                    disabled={cancelling}
                                    onPress={handleCancelOrder}
                                >
                                    <LocalizedText style={styles.cancelBtnText}>
                                        {cancelling ? 'Cancelling...' : 'Cancel Order'}
                                    </LocalizedText>
                                </TouchableOpacity>
                            )}
                        </>
                    )}

                    {/* Help */}
                    <TouchableOpacity
                        style={styles.helpCard}
                        activeOpacity={0.85}
                        onPress={() =>
                            navigation.navigate('LiveChatScreen', {
                                orderId: targetOrderId,
                                orderNo: order.id,
                            })
                        }
                    >
                        <Icon name="headphones" size={20} color="#258B3E" style={{ marginRight: 12 }} />
                        <View style={{ flex: 1 }}>
                            <LocalizedText style={styles.helpTitle}>Need help with this order?</LocalizedText>
                            <LocalizedText style={styles.helpSubtitle}>Chat with our support team</LocalizedText>
                        </View>
                        <Icon name="chevron-right" size={20} color="#c0c0c0" />
                    </TouchableOpacity>
                </Animated.View>
            </ScrollView>

            <RateOrderSheet
                visible={showRate}
                onClose={() => setShowRate(false)}
                onSubmit={handleSubmitRating}
            />

            <ReorderSheet
                visible={showReorder}
                onClose={() => setShowReorder(false)}
                orderId={order.id}
                items={reorderItems ?? items}
                onConfirm={handleReorderConfirm}
            />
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
        fontSize: 18,
        fontFamily: 'Poppins-Bold',
        color: '#1a1a1a',
    },
    scrollContent: {
        paddingHorizontal: 16,
        paddingTop: 20,
    },
    sectionTitle: {
        fontSize: 16,
        fontFamily: 'Poppins-Bold',
        color: '#1a1a1a',
        marginBottom: 14,
    },

    // Status
    statusCard: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        backgroundColor: '#ffffff',
        borderRadius: 20,
        padding: 18,
        marginBottom: 24,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.06,
        shadowRadius: 12,
        elevation: 4,
    },
    orderId: {
        fontSize: 16,
        fontFamily: 'Poppins-SemiBold',
        color: '#1a1a1a',
    },
    orderDate: {
        fontSize: 13,
        fontFamily: 'Poppins-Regular',
        color: '#9e9e9e',
        marginTop: 2,
    },
    statusBadge: {
        paddingHorizontal: 14,
        paddingVertical: 6,
        borderRadius: 20,
        marginLeft: 12,
    },
    statusText: {
        fontSize: 13,
        fontFamily: 'Poppins-SemiBold',
    },

    // Cards
    card: {
        backgroundColor: '#ffffff',
        borderRadius: 20,
        marginBottom: 24,
        overflow: 'hidden',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.04,
        shadowRadius: 8,
        elevation: 2,
    },
    itemRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 14,
    },
    orderProduct: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
    },
    itemDivider: {
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: '#f0f0f0',
    },
    itemImageWrapper: {
        width: 50,
        height: 50,
        borderRadius: 14,
        backgroundColor: '#f5f6f8',
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 14,
    },
    itemImage: {
        width: 32,
        height: 32,
    },
    itemInfo: {
        flex: 1,
    },
    itemName: {
        fontSize: 14,
        fontFamily: 'Poppins-SemiBold',
        color: '#1a1a1a',
    },
    itemSize: {
        fontSize: 12,
        fontFamily: 'Poppins-Regular',
        color: '#9e9e9e',
        marginTop: 2,
    },
    itemPriceCol: {
        alignItems: 'flex-end',
        marginLeft: 10,
    },
    itemPrice: {
        fontSize: 15,
        fontFamily: 'Poppins-Bold',
        color: '#1a1a1a',
    },
    itemEach: {
        fontSize: 11,
        fontFamily: 'Poppins-Regular',
        color: '#9e9e9e',
        marginTop: 2,
    },

    // Bill
    billCard: {
        padding: 18,
    },
    billRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        marginBottom: 12,
    },
    billLabel: {
        fontSize: 14,
        fontFamily: 'Poppins-Regular',
        color: '#7a7a7a',
    },
    billValue: {
        fontSize: 14,
        fontFamily: 'Poppins-Medium',
        color: '#1a1a1a',
    },
    divider: {
        height: StyleSheet.hairlineWidth,
        backgroundColor: '#e8e8e8',
        marginBottom: 12,
    },
    totalLabel: {
        fontSize: 16,
        fontFamily: 'Poppins-Bold',
        color: '#1a1a1a',
    },
    totalValue: {
        fontSize: 18,
        fontFamily: 'Poppins-Bold',
        color: '#258B3E',
    },

    // Address
    addressCard: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#ffffff',
        borderRadius: 18,
        padding: 16,
        marginBottom: 24,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.04,
        shadowRadius: 8,
        elevation: 2,
    },
    addressIcon: {
        width: 44,
        height: 44,
        borderRadius: 14,
        backgroundColor: 'rgba(85, 204, 112, 0.12)',
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 14,
    },
    addressType: {
        fontSize: 14,
        fontFamily: 'Poppins-SemiBold',
        color: '#1a1a1a',
    },
    addressText: {
        fontSize: 13,
        fontFamily: 'Poppins-Regular',
        color: '#7a7a7a',
        marginTop: 2,
        lineHeight: 18,
    },

    // Actions
    actionsRow: {
        flexDirection: 'row',
        gap: 12,
        marginBottom: 16,
    },
    outlineBtn: {
        flex: 1,
        height: 54,
        borderRadius: 16,
        borderWidth: 1.5,
        borderColor: '#258B3E',
        justifyContent: 'center',
        alignItems: 'center',
    },
    outlineBtnText: {
        fontSize: 15,
        fontFamily: 'Poppins-SemiBold',
        color: '#258B3E',
    },
    ratedBtn: {
        flex: 1,
        height: 54,
        borderRadius: 16,
        backgroundColor: '#fffbea',
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
    },
    ratedBtnText: {
        fontSize: 15,
        fontFamily: 'Poppins-SemiBold',
        color: '#b88a00',
    },
    primaryBtn: {
        flex: 1,
        height: 54,
        borderRadius: 16,
        backgroundColor: '#258B3E',
        justifyContent: 'center',
        alignItems: 'center',
        shadowColor: '#258B3E',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.3,
        shadowRadius: 8,
        elevation: 5,
    },
    primaryBtnFull: {
        height: 54,
        borderRadius: 16,
        backgroundColor: '#258B3E',
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 16,
        shadowColor: '#258B3E',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.3,
        shadowRadius: 8,
        elevation: 5,
    },
    primaryBtnText: {
        fontSize: 15,
        fontFamily: 'Poppins-Bold',
        color: '#ffffff',
    },
    cancelBtnFull: {
        height: 50,
        borderRadius: 16,
        borderWidth: 1.5,
        borderColor: '#ff4d4f',
        backgroundColor: '#fff5f5',
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 16,
    },
    cancelBtnText: {
        fontSize: 15,
        fontFamily: 'Poppins-SemiBold',
        color: '#ff4d4f',
    },

    // Help
    helpCard: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#ffffff',
        borderRadius: 18,
        padding: 16,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.04,
        shadowRadius: 8,
        elevation: 2,
    },
    helpTitle: {
        fontSize: 14,
        fontFamily: 'Poppins-SemiBold',
        color: '#1a1a1a',
    },
    helpSubtitle: {
        fontSize: 12,
        fontFamily: 'Poppins-Regular',
        color: '#9e9e9e',
        marginTop: 2,
    },
});

export default OrderDetailsScreen;