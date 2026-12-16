import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import LocalizedText from '../../../shared/i18n/LocalizedText';
import { View, StyleSheet, ScrollView, RefreshControl, Image, StatusBar, Animated, Platform, Easing, ActivityIndicator, TextInput, KeyboardAvoidingView } from 'react-native';
import TouchableOpacity from '../../../shared/components/AnimatedTouchableOpacity';
import BackButton from '../../../shared/components/BackButton';
import Icon from '@react-native-vector-icons/feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ProductDetailPressable } from '../../../shared/components/sharedTransition';
import RazorpayCheckout from 'react-native-razorpay';
import { getApiErrorMessage } from '../../../shared/api/apiClient';
import { useFocusCooldown } from '../../../shared/hooks/useFocusCooldown';
import { useAuth } from '../../auth/context/AuthContext';
import { CustomerAddress, homeApi, PublicCoupon } from '../../home/services/homeApi';
import {
    cartApi,
    CartLineFlag,
    CheckoutQuote,
    generateIdempotencyKey,
    PaymentMethod,
    PlacedOrderResponse,
} from '../services/cartApi';
import { MAX_QTY_PER_ITEM, useCart } from '../context/CartContext';
import { CartSkeleton, SkeletonBox } from '../components/CartSkeleton';
import { useFeedback } from '../../../shared/components/feedback/FeedbackProvider';

// Replace the `any`-free shapes below with NativeStackScreenProps<YourStackParamList, 'Cart'>
// once you have your navigator param list handy.
type CartScreenProps = {
    navigation: {
        navigate: (name: string, params?: object) => void;
        goBack: () => void;
        addListener?: (event: string, callback: () => void) => () => void;
    };
    route?: { name?: string; params?: { initialCoupon?: string } };
};

const DEFAULT_FREE_DELIVERY_THRESHOLD = 299;
const QUOTE_DEBOUNCE_MS = 300;

type CartOffer = {
    code: string;
    title: string;
    detail: string;
};

const formatOfferFromCoupon = (coupon: PublicCoupon): CartOffer => {
    const title =
        coupon.type === 'percent'
            ? `Get ${coupon.value}% off`
            : `Get ₹${Math.round(coupon.value / 100)} off`;
    const parts: string[] = [];
    if (coupon.maxDiscount && coupon.type === 'percent') {
        parts.push(`Up to ₹${Math.round(coupon.maxDiscount / 100)} off`);
    }
    if (coupon.minOrder > 0) {
        parts.push(`on orders above ₹${Math.round(coupon.minOrder / 100)}`);
    }
    return {
        code: coupon.code,
        title,
        detail: coupon.description || (parts.length > 0 ? parts.join(' ') : 'Valid on eligible orders'),
    };
};

const FLAG_LABELS: Record<CartLineFlag, string> = {
    price_changed: 'Price updated',
    out_of_stock: 'Out of stock',
    reduced_qty: 'Limited stock',
    unavailable: 'No longer available',
};
const CRITICAL_FLAGS: CartLineFlag[] = ['out_of_stock', 'unavailable'];

const CartScreen = ({ navigation, route }: CartScreenProps) => {
    const insets = useSafeAreaInsets();
    const isInsideTab = route?.name === 'Cart';
    const tabBarClearance = isInsideTab ? 62 + Math.max(insets.bottom, 12) + 12 : 20 + insets.bottom;
    const {
        items: cartItems,
        clearCart: clearSharedCart,
        parkCart,
        removeProduct,
        updateQuantity,
        itemCount,
        vendorId,
        store,
        serverPricing,
        parkedCarts,
        hasIssues,
        isInitialLoading,
        refreshCart,
    } = useCart();
    const { isAuthenticated, user } = useAuth();
    const isCustomer = isAuthenticated && user?.role === 'customer';
    const { shouldFetchOnFocus, markFetched } = useFocusCooldown();
    const { showDialog, showToast } = useFeedback();

    const bottomBarAnim = useRef(new Animated.Value(0)).current;
    const billAnim = useRef(new Animated.Value(0)).current;
    const emptyAnim = useRef(new Animated.Value(0)).current;
    const checkoutArrowNudge = useRef(new Animated.Value(0)).current;
    const freeDeliveryBounce = useRef(new Animated.Value(1)).current;
    const checkoutRequest = useRef<{ fingerprint: string; key: string } | null>(null);
    const processingRef = useRef(false);
    const [isProcessingPayment, setIsProcessingPayment] = useState(false);
    const [refreshingCart, setRefreshingCart] = useState(false);
    const [freeDeliveryThreshold, setFreeDeliveryThreshold] = useState(DEFAULT_FREE_DELIVERY_THRESHOLD);
    const [availableOffers, setAvailableOffers] = useState<CartOffer[]>([]);
    const [couponInput, setCouponInput] = useState(
        typeof route?.params?.initialCoupon === 'string' ? route.params.initialCoupon : '',
    );
    const [appliedCoupon, setAppliedCoupon] = useState<string | null>(null);
    const [couponMessage, setCouponMessage] = useState('');
    const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
    const [selectedAddress, setSelectedAddress] = useState<CustomerAddress | null>(null);
    const [showAddressPicker, setShowAddressPicker] = useState(false);
    const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('online');
    const [quote, setQuote] = useState<CheckoutQuote | null>(null);
    const [quoteError, setQuoteError] = useState<string | null>(null);
    const [isQuoting, setIsQuoting] = useState(false);
    const [addressesLoading, setAddressesLoading] = useState(false);
    const [quoteRetry, setQuoteRetry] = useState(0);

    useEffect(() => {
        Animated.timing(billAnim, {
            toValue: 1,
            duration: 420,
            delay: 150,
            useNativeDriver: true,
            easing: Easing.out(Easing.cubic),
        }).start();

        Animated.spring(bottomBarAnim, {
            toValue: 1,
            friction: 8,
            tension: 50,
            delay: 100,
            useNativeDriver: true,
        }).start();

        const arrowLoop = Animated.loop(
            Animated.sequence([
                Animated.timing(checkoutArrowNudge, {
                    toValue: 4,
                    duration: 700,
                    easing: Easing.inOut(Easing.ease),
                    useNativeDriver: true,
                }),
                Animated.timing(checkoutArrowNudge, {
                    toValue: 0,
                    duration: 700,
                    easing: Easing.inOut(Easing.ease),
                    useNativeDriver: true,
                }),
            ]),
        );
        arrowLoop.start();
        return () => arrowLoop.stop();
    }, [billAnim, bottomBarAnim, checkoutArrowNudge]);

    const isCartEmpty = cartItems.length === 0;

    // Debug: if nothing shows, check isCustomer first. Guests never hit the cart API.
    useEffect(() => {
        if (__DEV__) {
            console.log('[CartScreen] state', {
                isAuthenticated,
                role: user?.role,
                isCustomer,
                vendorId,
                store,
                items: cartItems.length,
                serverPricing,
                quote,
                quoteError,
                selectedAddressId: selectedAddress?.id,
            });
        }
    }, [isAuthenticated, user?.role, isCustomer, vendorId, store, cartItems.length, serverPricing, quote, quoteError, selectedAddress?.id]);

    useEffect(() => {
        if (isCartEmpty) {
            emptyAnim.setValue(0);
            Animated.spring(emptyAnim, {
                toValue: 1,
                friction: 6,
                tension: 50,
                useNativeDriver: true,
            }).start();
        }
    }, [emptyAnim, isCartEmpty]);

    // A coupon must not silently carry over to an empty cart or a different store.
    const previousVendorId = useRef<string | null>(null);
    useEffect(() => {
        const vendorChanged = previousVendorId.current !== null && previousVendorId.current !== vendorId;
        previousVendorId.current = vendorId;
        if (isCartEmpty || vendorChanged) {
            setAppliedCoupon(null);
            setCouponMessage('');
        }
    }, [isCartEmpty, vendorId]);

    // Changes whenever a product or its quantity changes (not just the line count).
    const cartSignature = useMemo(
        () => cartItems.map((item) => `${item.productId}:${item.quantity}`).join('|'),
        [cartItems],
    );

    const loadAddresses = useCallback(async () => {
        if (!isCustomer) {
            setAddresses([]);
            setSelectedAddress(null);
            return [];
        }
        setAddressesLoading(true);
        try {
            const list = await homeApi.getAddresses();
            if (__DEV__) {
                console.log('[CartScreen] getAddresses response', JSON.stringify(list, null, 2));
            }
            setAddresses(list);
            if (list.length > 0) {
                const defaultAddr = list.find((a) => a.isDefault) ?? list[0];
                setSelectedAddress((prev) =>
                    prev && list.some((a) => a.id === prev.id) ? prev : defaultAddr,
                );
            } else {
                setSelectedAddress(null);
            }
            return list;
        } catch (error) {
            if (__DEV__) {
                console.log('[CartScreen] getAddresses failed', error);
            }
            showToast(getApiErrorMessage(error, 'Could not load your saved addresses.'), 'error');
            return null;
        } finally {
            markFetched();
            setAddressesLoading(false);
        }
    }, [isCustomer, markFetched, showToast]);

    useEffect(() => {
        loadAddresses();
        homeApi
            .getPublicSettings()
            .then((settings) => {
                if (typeof settings.freeDeliveryThresholdPaise === 'number' && settings.freeDeliveryThresholdPaise > 0) {
                    setFreeDeliveryThreshold(settings.freeDeliveryThresholdPaise / 100);
                }
            })
            .catch(() => {});
        const unsubscribe = navigation?.addListener?.('focus', () => {
            if (shouldFetchOnFocus()) {
                loadAddresses();
            }
        });
        return unsubscribe;
    }, [loadAddresses, navigation, shouldFetchOnFocus]);

    useEffect(() => {
        let active = true;
        homeApi
            .getPublicCoupons(vendorId ?? undefined)
            .then((res) => {
                if (!active) return;
                setAvailableOffers(res.data.map(formatOfferFromCoupon));
            })
            .catch(() => {
                if (active) setAvailableOffers([]);
            });
        return () => {
            active = false;
        };
    }, [vendorId]);

    const handleRefreshCart = useCallback(async () => {
        setRefreshingCart(true);
        try {
            await Promise.all([refreshCart(), loadAddresses()]);
        } finally {
            setRefreshingCart(false);
        }
    }, [loadAddresses, refreshCart]);

    // Server-side checkout quote, debounced so rapid +/- taps produce one request.
    useEffect(() => {
        if (!isCustomer || !vendorId || cartItems.length === 0) {
            setQuote(null);
            setQuoteError(null);
            setIsQuoting(false);
            return;
        }
        let active = true;
        setIsQuoting(true);
        const timer = setTimeout(() => {
            cartApi
                .validateCheckout({
                    vendorId,
                    addressId: selectedAddress?.id,
                    couponCode: appliedCoupon ?? undefined,
                    paymentMethod,
                })
                .then((res) => {
                    if (!active) return;
                    setQuote(res);
                    setQuoteError(null);
                    setIsQuoting(false);

                    if (
                        res.payment?.online?.available === false &&
                        paymentMethod === 'online' &&
                        res.payment?.cod?.available !== false
                    ) {
                        setPaymentMethod('cod');
                    } else if (
                        res.payment?.cod?.available === false &&
                        paymentMethod === 'cod' &&
                        res.payment?.online?.available !== false
                    ) {
                        setPaymentMethod('online');
                    }

                    if (res.couponProblem?.message) {
                        setCouponMessage(res.couponProblem.message);
                        setAppliedCoupon(null);
                    } else if (res.coupon) {
                        setCouponMessage(
                            `${res.coupon.code} applied. You saved ₹${(res.coupon.discount / 100).toFixed(2)}.`,
                        );
                    } else if (appliedCoupon) {
                        // Server accepted the request but did not apply the coupon.
                        setAppliedCoupon(null);
                        setCouponMessage('');
                    }
                })
                .catch((error) => {
                    if (!active) return;
                    setQuote(null);
                    setIsQuoting(false);
                    setQuoteError(getApiErrorMessage(error, 'Could not validate your checkout.'));
                });
        }, QUOTE_DEBOUNCE_MS);
        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [isCustomer, vendorId, cartSignature, cartItems.length, selectedAddress?.id, appliedCoupon, paymentMethod, quoteRetry]);

    const removeItem = (id: string) => {
        removeProduct(id);
    };

    const clearCartItems = () => {
        clearSharedCart();
        setAppliedCoupon(null);
        setCouponMessage('');
    };

    const localSubtotal = cartItems.reduce(
        (sum, item) => sum + item.price * item.quantity,
        0
    );
    const subtotal = quote
        ? quote.pricing.itemsSubtotal / 100
        : serverPricing
            ? serverPricing.itemsSubtotal / 100
            : localSubtotal;
    const hasServerPricing = Boolean(quote || serverPricing);
    const deliveryFee = quote
        ? quote.pricing.deliveryFee / 100
        : serverPricing
            ? serverPricing.deliveryFee / 100
            : 0;
    // Only trust a zero fee when it actually came from the server.
    const isFreeDeliveryUnlocked = hasServerPricing
        ? deliveryFee === 0
        : subtotal >= freeDeliveryThreshold;

    // Celebrate only when the state flips from locked to unlocked, not on mount.
    const previousUnlocked = useRef<boolean | null>(null);
    useEffect(() => {
        const wasUnlocked = previousUnlocked.current;
        previousUnlocked.current = isFreeDeliveryUnlocked;
        if (wasUnlocked !== false || !isFreeDeliveryUnlocked) return;
        Animated.sequence([
            Animated.spring(freeDeliveryBounce, {
                toValue: 1.28,
                friction: 4,
                tension: 190,
                useNativeDriver: true,
            }),
            Animated.spring(freeDeliveryBounce, {
                toValue: 1,
                friction: 5,
                tension: 140,
                useNativeDriver: true,
            }),
        ]).start();
    }, [freeDeliveryBounce, isFreeDeliveryUnlocked]);

    const taxes = quote
        ? (quote.pricing.taxes ?? 0) / 100
        : serverPricing
            ? serverPricing.taxes / 100
            : 0;
    // Coupons are validated by the server only. Guests see no discount.
    const couponDiscount = quote?.coupon ? quote.coupon.discount / 100 : 0;
    const total = quote
        ? quote.pricing.grandTotal / 100
        : serverPricing
            ? serverPricing.grandTotal / 100
            : Math.max(0, subtotal + deliveryFee + taxes);
    const totalItems = itemCount;

    // First price quote still in flight and no server pricing to show yet.
    const billLoading = isCustomer && isQuoting && !quote && !serverPricing;
    const storeClosed = Boolean(store && !store.isOpen);
    const hasBlockingFlags = cartItems.some((item) =>
        item.flags?.some((flag) => CRITICAL_FLAGS.includes(flag)),
    );
    const quoteBlocked = Boolean(quoteError) || Boolean(quote && !quote.checkoutReady);
    const codAvailable = quote?.payment?.cod?.available !== false;
    const onlineAvailable = quote?.payment?.online?.available !== false;
    const selectedMethodUnavailable = paymentMethod === 'online' ? !onlineAvailable : !codAvailable;
    const checkoutBlocked =
        isCustomer &&
        (isQuoting || quoteBlocked || storeClosed || hasBlockingFlags || selectedMethodUnavailable);

    const applyCoupon = (code: string) => {
        const normalizedCode = code.trim().toUpperCase();
        if (!normalizedCode) {
            return;
        }
        if (!isCustomer) {
            setCouponMessage('Please sign in to apply a coupon.');
            return;
        }
        if (!vendorId) {
            setCouponMessage('Add items to your cart before applying a coupon.');
            return;
        }
        setAppliedCoupon(normalizedCode);
        setCouponInput(normalizedCode);
        setCouponMessage('Checking coupon…');
    };

    const removeCoupon = () => {
        setAppliedCoupon(null);
        setCouponInput('');
        setCouponMessage('Coupon removed.');
    };

    const handleCheckout = async () => {
        if (cartItems.length === 0 || processingRef.current) {
            return;
        }

        if (!isCustomer) {
            showDialog('Sign in required', 'Please sign in as a customer to place your order.');
            navigation.navigate('LoginScreen');
            return;
        }

        if (!vendorId) {
            showDialog('Cart unavailable', 'Could not determine the store for this cart.');
            return;
        }

        if (storeClosed) {
            showDialog('Store closed', `${store?.storeName ?? 'This store'} is not accepting orders right now.`);
            return;
        }

        if (hasBlockingFlags) {
            showDialog('Cart needs attention', 'Remove unavailable or out-of-stock items to continue.');
            return;
        }

        processingRef.current = true;
        setIsProcessingPayment(true);
        try {
            let activeAddress = selectedAddress;
            if (!activeAddress) {
                const refreshed = await loadAddresses();
                if (refreshed && refreshed.length > 0) {
                    activeAddress = refreshed.find((a) => a.isDefault) ?? refreshed[0];
                    setSelectedAddress(activeAddress);
                } else if (refreshed === null) {
                    showDialog(
                        'Could not load delivery addresses',
                        'Check your connection and try again. If you have not added an address yet, add one before checkout.',
                    );
                    return;
                }
            }

            if (!activeAddress) {
                showDialog('Delivery address required', 'Please add or select a delivery address.');
                navigation.navigate('AddressScreen');
                return;
            }

            if (quoteError) {
                showDialog('Checkout could not be validated', quoteError);
                return;
            }

            if (isQuoting) {
                showDialog('Please wait', 'We are still updating your order total.');
                return;
            }

            if (quote && !quote.checkoutReady) {
                showDialog(
                    'Cannot place order',
                    quote.issues[0]?.message ?? 'Please review your cart and try again.',
                );
                return;
            }

            const fingerprint = JSON.stringify([
                vendorId,
                activeAddress.id,
                paymentMethod,
                appliedCoupon,
                cartItems.map((item) => [item.productId, item.quantity]),
            ]);
            if (checkoutRequest.current?.fingerprint !== fingerprint) {
                checkoutRequest.current = {
                    fingerprint,
                    key: generateIdempotencyKey('checkout'),
                };
            }
            const placed: PlacedOrderResponse = await cartApi.placeOrder({
                vendorId,
                addressId: activeAddress.id,
                paymentMethod,
                couponCode: appliedCoupon ?? undefined,
                idempotencyKey: checkoutRequest.current.key,
            });
            checkoutRequest.current = null;

            const displayOrderNo = placed.order.orderNo || placed.order.id;

            if (placed.payment.next === 'pay_on_delivery' || paymentMethod === 'cod') {
                await refreshCart();
                showDialog(
                    'Order placed!',
                    `Order #${displayOrderNo} confirmed (Cash on Delivery).\nDelivery OTP: ${placed.deliveryOtp}`,
                );
                navigation.navigate('MyOrdersScreen');
                return;
            }

            const gatewayOrder = placed.gatewayOrder;
            if (!gatewayOrder) {
                showDialog(
                    'Payment unavailable',
                    'Your order was created, but the payment gateway could not start. Please retry from My Orders.',
                );
                navigation.navigate('MyOrdersScreen');
                return;
            }

            let payment: Awaited<ReturnType<typeof RazorpayCheckout.open>>;
            try {
                payment = await RazorpayCheckout.open({
                    key: gatewayOrder.keyId,
                    amount: String(gatewayOrder.amount),
                    currency: gatewayOrder.currency,
                    name: store?.storeName || 'SmartMartKart',
                    description: `Order #${displayOrderNo} (${totalItems} items)`,
                    order_id: gatewayOrder.providerOrderId,
                    prefill: {
                        name: user?.name || undefined,
                        email: user?.email || undefined,
                        contact: user?.phone || undefined,
                    },
                    theme: { color: '#258B3E' },
                });
            } catch (error) {
                const message =
                    error && typeof error === 'object' && 'description' in error &&
                    typeof error.description === 'string'
                        ? error.description
                        : 'The Razorpay checkout was cancelled or could not open.';
                try {
                    const resolution = await cartApi.cancelPayment(placed.order.id);
                    await refreshCart();
                    if (resolution.status === 'paid') {
                        showDialog(
                            'Payment confirmed',
                            `Order #${displayOrderNo} was paid. Check My Orders for its status.`,
                        );
                        navigation.navigate('MyOrdersScreen');
                        return;
                    }
                } catch (cancelError) {
                    showDialog(
                        'Payment status pending',
                        `${getApiErrorMessage(cancelError, 'We could not confirm whether the payment completed.')} Check My Orders before trying again.`,
                    );
                    navigation.navigate('MyOrdersScreen');
                    return;
                }
                showDialog('Payment not completed', message);
                return;
            }

            try {
                await cartApi.verifyPayment(placed.order.id, {
                    providerOrderId: payment.razorpay_order_id || gatewayOrder.providerOrderId,
                    providerPaymentId: payment.razorpay_payment_id,
                    signature: payment.razorpay_signature || '',
                });
            } catch (verificationError) {
                showDialog(
                    'Payment verification pending',
                    `Razorpay returned a payment response, but confirmation is still pending. ${getApiErrorMessage(verificationError)} Check My Orders before trying again.`,
                );
                navigation.navigate('MyOrdersScreen');
                return;
            }

            await refreshCart();
            showDialog(
                'Order confirmed!',
                `Order #${displayOrderNo} is paid and placed.\nDelivery OTP: ${placed.deliveryOtp}`,
            );
            navigation.navigate('MyOrdersScreen');
        } catch (error) {
            const message = getApiErrorMessage(error, 'Unable to place your order.');
            showDialog('Checkout failed', message);
        } finally {
            processingRef.current = false;
            setIsProcessingPayment(false);
        }
    };

    const checkoutDisabled = isProcessingPayment || isCartEmpty || checkoutBlocked;

    return (
        <View style={[styles.root, { paddingTop: insets.top }]}>
            <StatusBar barStyle="dark-content" />

            {/* Header */}
            <View style={styles.header}>
                <BackButton onPress={() => navigation.goBack()} />

                <LocalizedText style={styles.headerTitle}>My Cart</LocalizedText>

                <View style={styles.headerRight}>
                    {cartItems.length > 0 && (
                        <View style={styles.headerActionsRow}>
                            {isCustomer ? (
                                <TouchableOpacity
                                    onPress={() => parkCart()}
                                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                                    style={styles.saveBasketBtn}
                                >
                                    <LocalizedText style={styles.saveBasketText}>Save</LocalizedText>
                                </TouchableOpacity>
                            ) : null}
                            <TouchableOpacity
                                onPress={clearCartItems}
                                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                            >
                                <LocalizedText style={styles.clearText}>Clear</LocalizedText>
                            </TouchableOpacity>
                        </View>
                    )}
                </View>
            </View>

            {isInitialLoading && isCartEmpty ? (
                <CartSkeleton />
            ) : isCartEmpty ? (
                <Animated.View
                    style={[
                        styles.emptyContainer,
                        {
                            opacity: emptyAnim,
                            transform: [
                                {
                                    scale: emptyAnim.interpolate({
                                        inputRange: [0, 1],
                                        outputRange: [0.85, 1],
                                    }),
                                },
                            ],
                        },
                    ]}
                >
                    <View style={styles.emptyIconWrapper}>
                        <Icon name="shopping-bag" size={48} color="#258B3E" />
                    </View>
                    <LocalizedText style={styles.emptyTitle}>Your cart is empty</LocalizedText>
                    <LocalizedText style={styles.emptySubtitle}>
                        Looks like you haven’t added anything yet.
                    </LocalizedText>
                    <TouchableOpacity
                        style={styles.shopNowBtn}
                        activeOpacity={0.85}
                        onPress={() => navigation.navigate('MainNavigation', { screen: 'Home' })}
                    >
                        <LocalizedText style={styles.shopNowBtnText}>Start Shopping</LocalizedText>
                    </TouchableOpacity>
                    {parkedCarts.length > 0 && (
                        <View style={styles.parkedSection}>
                            <LocalizedText style={styles.parkedHint}>
                                {`Saved baskets (${parkedCarts.length})`}
                            </LocalizedText>
                            <View style={styles.parkedChipsRow}>
                                {parkedCarts.map((parked) => (
                                    <TouchableOpacity
                                        key={parked.id}
                                        style={styles.parkedChip}
                                        onPress={() => refreshCart(parked.vendorId)}
                                    >
                                        <LocalizedText style={styles.parkedChipText}>
                                            {`${parked.storeName} (${parked.itemCount})`}
                                        </LocalizedText>
                                    </TouchableOpacity>
                                ))}
                            </View>
                        </View>
                    )}
                </Animated.View>
            ) : (
                <KeyboardAvoidingView
                    style={{ flex: 1 }}
                    behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                >
                    <ScrollView
                        showsVerticalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                        refreshControl={
                            <RefreshControl
                                refreshing={refreshingCart}
                                onRefresh={handleRefreshCart}
                                colors={['#258B3E']}
                                tintColor="#258B3E"
                            />
                        }
                        contentContainerStyle={[
                            styles.scrollContent,
                            { paddingBottom: 24 + tabBarClearance },
                        ]}
                    >
                        {/* Store info */}
                        {store && (
                            <View style={styles.storeBar}>
                                <Icon name="shopping-bag" size={15} color="#258B3E" />
                                <LocalizedText style={styles.storeName} numberOfLines={1}>
                                    {store.storeName}
                                </LocalizedText>
                                {storeClosed && (
                                    <View style={styles.closedBadge}>
                                        <LocalizedText style={styles.closedBadgeText}>Closed</LocalizedText>
                                    </View>
                                )}
                            </View>
                        )}
                        {parkedCarts.length > 0 && (
                            <View style={styles.parkedInlineRow}>
                                <Icon name="bookmark" size={13} color="#258B3E" />
                                <LocalizedText style={styles.parkedInlineLabel}>Switch basket:</LocalizedText>
                                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                                    {parkedCarts.map((parked) => (
                                        <TouchableOpacity
                                            key={parked.id}
                                            style={styles.parkedChip}
                                            onPress={() => refreshCart(parked.vendorId)}
                                        >
                                            <LocalizedText style={styles.parkedChipText}>
                                                {`${parked.storeName} (${parked.itemCount})`}
                                            </LocalizedText>
                                        </TouchableOpacity>
                                    ))}
                                </ScrollView>
                            </View>
                        )}
                        {storeClosed && (
                            <View style={[styles.issueBanner, styles.bannerSpacing]}>
                                <Icon name="alert-circle" size={14} color="#b91c1c" />
                                <LocalizedText style={styles.issueBannerText}>
                                    This store is closed right now, so orders can’t be placed.
                                </LocalizedText>
                            </View>
                        )}
                        {hasIssues && !storeClosed && (
                            <View style={[styles.issueBanner, styles.bannerSpacing]}>
                                <Icon name="alert-circle" size={14} color="#b45309" />
                                <LocalizedText style={styles.issueBannerText}>
                                    Some items in your cart changed. Please review them below.
                                </LocalizedText>
                            </View>
                        )}

                        {/* Cart Items */}
                        {cartItems.map((item) => {
                            const stockCap =
                                typeof item.availableQty === 'number' ? item.availableQty : MAX_QTY_PER_ITEM;
                            const maxQty = Math.min(MAX_QTY_PER_ITEM, stockCap);
                            const plusDisabled = item.quantity >= maxQty;
                            return (
                                <View
                                    key={item.key}
                                    style={styles.cartItem}
                                >
                                    <ProductDetailPressable
                                        item={item}
                                        style={styles.cartProduct}
                                    >
                                        <View style={styles.imageWrapper}>
                                            <Image
                                                source={{ uri: item.image }}
                                                style={styles.itemImage}
                                                resizeMode="contain"
                                            />
                                        </View>

                                        <View style={styles.itemInfo}>
                                            <LocalizedText style={styles.itemName} numberOfLines={2}>
                                                {item.name}
                                            </LocalizedText>
                                            {item.size ? (
                                                <LocalizedText style={styles.itemSize}>{item.size}</LocalizedText>
                                            ) : null}

                                            <View style={styles.priceRow}>
                                                <LocalizedText style={styles.itemPrice}>
                                                    ₹{item.price.toFixed(2)}
                                                </LocalizedText>
                                                {item.originalPrice > item.price && (
                                                    <LocalizedText style={styles.itemOriginalPrice}>
                                                        ₹{item.originalPrice.toFixed(2)}
                                                    </LocalizedText>
                                                )}
                                            </View>

                                            {item.flags && item.flags.length > 0 && (
                                                <View style={styles.flagRow}>
                                                    {item.flags.map((flag) => {
                                                        const critical = CRITICAL_FLAGS.includes(flag);
                                                        const label =
                                                            flag === 'reduced_qty' && typeof item.availableQty === 'number'
                                                                ? `Only ${item.availableQty} left`
                                                                : flag === 'price_changed' && item.originalPrice !== item.price
                                                                    ? `Price ${item.price > item.originalPrice ? 'increased' : 'dropped'}`
                                                                    : FLAG_LABELS[flag];
                                                        return (
                                                            <View
                                                                key={flag}
                                                                style={[styles.flagBadge, critical && styles.flagBadgeCritical]}
                                                            >
                                                                <LocalizedText
                                                                    style={[styles.flagText, critical && styles.flagTextCritical]}
                                                                >
                                                                    {label}
                                                                </LocalizedText>
                                                            </View>
                                                        );
                                                    })}
                                                </View>
                                            )}
                                        </View>
                                    </ProductDetailPressable>

                                    <View style={styles.rightActions}>
                                        <TouchableOpacity
                                            style={styles.removeBtn}
                                            onPress={() => removeItem(item.key)}
                                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                        >
                                            <Icon name="trash-2" size={16} color="#ff4d4f" />
                                        </TouchableOpacity>

                                        <View style={styles.qtyControl}>
                                            <TouchableOpacity
                                                style={styles.qtyBtn}
                                                onPress={() => updateQuantity(item.key, -1)}
                                                activeOpacity={0.7}
                                            >
                                                <Icon name="minus" size={14} color="#1a1a1a" />
                                            </TouchableOpacity>

                                            <LocalizedText style={styles.qtyText}>{item.quantity}</LocalizedText>

                                            <TouchableOpacity
                                                style={[
                                                    styles.qtyBtn,
                                                    styles.qtyBtnPlus,
                                                    plusDisabled && styles.qtyBtnDisabled,
                                                ]}
                                                onPress={() => updateQuantity(item.key, 1)}
                                                disabled={plusDisabled}
                                                accessibilityState={{ disabled: plusDisabled }}
                                                activeOpacity={0.7}
                                            >
                                                <Icon name="plus" size={14} color="#ffffff" />
                                            </TouchableOpacity>
                                        </View>
                                    </View>
                                </View>
                            );
                        })}

                        {/* Delivery Address & Payment Method */}
                        {isCustomer && (
                            <View style={styles.checkoutOptionsCard}>
                                <View style={styles.checkoutOptionHeader}>
                                    <Icon name="map-pin" size={16} color="#258B3E" />
                                    <LocalizedText style={styles.checkoutOptionTitle}>Delivery Address</LocalizedText>
                                    {addresses.length > 1 && (
                                        <TouchableOpacity onPress={() => setShowAddressPicker((open) => !open)}>
                                            <LocalizedText style={styles.changeLink}>
                                                {showAddressPicker ? 'Close' : 'Switch'}
                                            </LocalizedText>
                                        </TouchableOpacity>
                                    )}
                                    <TouchableOpacity onPress={() => navigation.navigate('AddressScreen')}>
                                        <LocalizedText style={styles.changeLink}>
                                            {selectedAddress ? 'Manage' : 'Add'}
                                        </LocalizedText>
                                    </TouchableOpacity>
                                </View>
                                {selectedAddress ? (
                                    <LocalizedText style={styles.selectedAddressText}>
                                        {[selectedAddress.label, selectedAddress.line1, selectedAddress.city, selectedAddress.pincode]
                                            .filter(Boolean)
                                            .join(' · ')}
                                    </LocalizedText>
                                ) : addressesLoading ? (
                                    <SkeletonBox width="80%" height={14} />
                                ) : (
                                    <LocalizedText style={styles.missingAddressText}>
                                        No saved address yet. Tap Add to continue.
                                    </LocalizedText>
                                )}

                                {showAddressPicker &&
                                    addresses.map((address) => {
                                        const selected = address.id === selectedAddress?.id;
                                        return (
                                            <TouchableOpacity
                                                key={address.id}
                                                style={[styles.addressOption, selected && styles.addressOptionSelected]}
                                                onPress={() => {
                                                    setSelectedAddress(address);
                                                    setShowAddressPicker(false);
                                                }}
                                            >
                                                <Icon
                                                    name={selected ? 'check-circle' : 'circle'}
                                                    size={16}
                                                    color={selected ? '#258B3E' : '#9e9e9e'}
                                                />
                                                <LocalizedText style={styles.addressOptionText} numberOfLines={2}>
                                                    {[address.label, address.line1, address.city, address.pincode]
                                                        .filter(Boolean)
                                                        .join(' · ')}
                                                </LocalizedText>
                                            </TouchableOpacity>
                                        );
                                    })}

                                <View style={styles.optionDivider} />

                                <LocalizedText style={styles.checkoutOptionTitle}>Payment Method</LocalizedText>
                                <View style={styles.paymentMethodRow}>
                                    {([
                                        {
                                            id: 'online' as PaymentMethod,
                                            label: 'Pay Online (Razorpay)',
                                            available: onlineAvailable,
                                        },
                                        { id: 'cod' as PaymentMethod, label: 'Cash on Delivery', available: codAvailable },
                                    ]).map((method) => {
                                        const selected = paymentMethod === method.id && method.available;
                                        const disabled = !method.available;
                                        return (
                                            <TouchableOpacity
                                                key={method.id}
                                                disabled={disabled}
                                                accessibilityRole="button"
                                                accessibilityState={{ disabled, selected }}
                                                style={[
                                                    styles.paymentMethodPill,
                                                    selected && styles.paymentMethodPillSelected,
                                                    disabled && styles.paymentMethodPillDisabled,
                                                ]}
                                                onPress={() => setPaymentMethod(method.id)}
                                            >
                                                <LocalizedText
                                                    style={[
                                                        styles.paymentMethodText,
                                                        selected && styles.paymentMethodTextSelected,
                                                        disabled && styles.paymentMethodTextDisabled,
                                                    ]}
                                                >
                                                    {method.label}
                                                </LocalizedText>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </View>
                                {!codAvailable ? (
                                    <LocalizedText style={styles.paymentReason}>
                                        Cash on Delivery: {quote?.payment?.cod?.reason ?? 'currently unavailable.'}
                                    </LocalizedText>
                                ) : null}
                                {!onlineAvailable ? (
                                    <LocalizedText style={styles.paymentReason}>
                                        Online payment: {quote?.payment?.online?.reason ?? 'currently unavailable.'}
                                    </LocalizedText>
                                ) : null}

                                {quote && quote.issues.length > 0 && (
                                    <View style={styles.issueBanner}>
                                        <Icon name="alert-circle" size={14} color="#b45309" />
                                        <View style={styles.issueList}>
                                            {quote.issues.map((issue, index) => (
                                                <View key={`${issue.code}-${issue.productId ?? index}`}>
                                                    <LocalizedText style={[styles.issueBannerText, styles.issueItemText]}>
                                                        {issue.message}
                                                    </LocalizedText>
                                                    {issue.code === 'ADDRESS_LOCATION_INVALID' && selectedAddress ? (
                                                        <TouchableOpacity
                                                            onPress={() =>
                                                                navigation.navigate('AddEditAddressScreen', {
                                                                    address: selectedAddress,
                                                                })
                                                            }
                                                        >
                                                            <LocalizedText style={styles.quoteRetry}>
                                                                Pin address location
                                                            </LocalizedText>
                                                        </TouchableOpacity>
                                                    ) : null}
                                                </View>
                                            ))}
                                        </View>
                                    </View>
                                )}
                                {quoteError && (
                                    <View style={styles.issueBanner} accessibilityLiveRegion="polite">
                                        <Icon name="alert-circle" size={14} color="#b91c1c" />
                                        <LocalizedText style={styles.issueBannerText}>
                                            Checkout validation failed: {quoteError}
                                        </LocalizedText>
                                        <TouchableOpacity
                                            accessibilityRole="button"
                                            onPress={() => setQuoteRetry((attempt) => attempt + 1)}
                                        >
                                            <LocalizedText style={styles.quoteRetry}>Retry</LocalizedText>
                                        </TouchableOpacity>
                                    </View>
                                )}
                            </View>
                        )}

                        <View style={styles.savingsCard}>
                            <View style={styles.savingsRow}>
                                <Animated.View style={{ transform: [{ scale: freeDeliveryBounce }] }}>
                                    <Icon name="truck" size={16} color="#258B3E" />
                                </Animated.View>
                                <LocalizedText style={styles.savingsText}>
                                    {isFreeDeliveryUnlocked
                                        ? 'Free delivery unlocked on this order!'
                                        : `Add ₹${Math.max(1, Math.ceil(freeDeliveryThreshold - subtotal))} more for FREE delivery`}
                                </LocalizedText>
                            </View>
                            <View style={styles.savingsTrack}>
                                <View
                                    style={[
                                        styles.savingsFill,
                                        {
                                            width: `${isFreeDeliveryUnlocked
                                                ? 100
                                                : Math.min(
                                                    100,
                                                    Math.round((subtotal / Math.max(1, freeDeliveryThreshold)) * 100),
                                                )}%`,
                                        },
                                    ]}
                                />
                            </View>
                        </View>

                        <View style={styles.offerCard}>
                            <View style={styles.offerHeading}>
                                <View style={styles.offerIcon}>
                                    <Icon name="tag" size={17} color="#258B3E" />
                                </View>
                                <View style={styles.offerHeadingCopy}>
                                    <LocalizedText style={styles.offerTitle}>Offers & coupons</LocalizedText>
                                    <LocalizedText style={styles.offerSubtitle}>Apply a code to save on this order</LocalizedText>
                                </View>
                            </View>

                            <View style={styles.couponEntryRow}>
                                <TextInput
                                    accessibilityLabel="Coupon code"
                                    autoCapitalize="characters"
                                    autoCorrect={false}
                                    editable={!isProcessingPayment}
                                    onChangeText={(value) => {
                                        setCouponInput(value);
                                        setCouponMessage('');
                                        if (appliedCoupon) setAppliedCoupon(null);
                                    }}
                                    onSubmitEditing={() => applyCoupon(couponInput)}
                                    placeholder="Enter coupon code"
                                    placeholderTextColor="#98a29b"
                                    returnKeyType="done"
                                    style={styles.couponInput}
                                    value={couponInput}
                                />
                                <TouchableOpacity
                                    accessibilityRole="button"
                                    disabled={isProcessingPayment || !couponInput.trim()}
                                    onPress={() => applyCoupon(couponInput)}
                                    style={[styles.applyCouponButton, (!couponInput.trim() || isProcessingPayment) && styles.applyCouponButtonDisabled]}
                                >
                                    <LocalizedText style={styles.applyCouponText}>Apply</LocalizedText>
                                </TouchableOpacity>
                            </View>

                            {couponMessage ? (
                                <View style={styles.couponMessageRow} accessibilityLiveRegion="polite">
                                    <Icon
                                        name={appliedCoupon ? 'check-circle' : 'info'}
                                        size={14}
                                        color={appliedCoupon ? '#258B3E' : '#9a6a12'}
                                    />
                                    <LocalizedText style={[styles.couponMessage, appliedCoupon && styles.couponMessageSuccess]}>
                                        {couponMessage}
                                    </LocalizedText>
                                </View>
                            ) : null}

                            <LocalizedText style={styles.availableOffersLabel}>AVAILABLE OFFERS</LocalizedText>
                            {availableOffers.length === 0 ? (
                                <LocalizedText style={styles.noOffersText}>
                                    No active promo offers right now. Enter a code above if you have one.
                                </LocalizedText>
                            ) : (
                                availableOffers.map((offer) => (
                                    <View key={offer.code} style={styles.offerRow}>
                                        <View style={styles.offerCodeBadge}>
                                            <LocalizedText style={styles.offerCodeText}>{offer.code}</LocalizedText>
                                        </View>
                                        <View style={styles.offerDetails}>
                                            <LocalizedText style={styles.offerDiscount}>{offer.title}</LocalizedText>
                                            <LocalizedText style={styles.offerTerms}>{offer.detail}</LocalizedText>
                                        </View>
                                        <TouchableOpacity
                                            accessibilityRole="button"
                                            accessibilityLabel={`Apply ${offer.code} offer`}
                                            disabled={isProcessingPayment}
                                            onPress={() => applyCoupon(offer.code)}
                                            style={styles.offerAction}
                                        >
                                            <LocalizedText style={styles.offerActionText}>
                                                {appliedCoupon === offer.code ? 'APPLIED' : 'APPLY'}
                                            </LocalizedText>
                                        </TouchableOpacity>
                                    </View>
                                ))
                            )}
                        </View>

                        {/* Bill Summary */}
                        <Animated.View
                            style={[
                                styles.billCard,
                                {
                                    opacity: billAnim,
                                    transform: [
                                        {
                                            translateY: billAnim.interpolate({
                                                inputRange: [0, 1],
                                                outputRange: [20, 0],
                                            }),
                                        },
                                        {
                                            scale: billAnim.interpolate({
                                                inputRange: [0, 1],
                                                outputRange: [0.96, 1],
                                            }),
                                        },
                                    ],
                                },
                            ]}
                        >
                            <LocalizedText style={styles.billTitle}>Bill Details</LocalizedText>

                            <View style={styles.billRow}>
                                <LocalizedText style={styles.billLabel}>
                                    Item Total ({totalItems} items)
                                </LocalizedText>
                                {billLoading ? <SkeletonBox width={60} height={14} /> : <LocalizedText style={styles.billValue}>₹{subtotal.toFixed(2)}</LocalizedText>}
                            </View>

                            <View style={styles.billRow}>
                                <LocalizedText style={styles.billLabel}>Delivery Fee</LocalizedText>
                                {billLoading ? <SkeletonBox width={50} height={14} /> : <LocalizedText style={styles.billValue}>₹{deliveryFee.toFixed(2)}</LocalizedText>}
                            </View>

                            {taxes > 0 && (
                                <View style={styles.billRow}>
                                    <LocalizedText style={styles.billLabel}>Taxes</LocalizedText>
                                    <LocalizedText style={styles.billValue}>₹{taxes.toFixed(2)}</LocalizedText>
                                </View>
                            )}

                            {couponDiscount > 0 && (
                                <View style={styles.billRow}>
                                    <LocalizedText style={styles.billLabel}>Coupon ({appliedCoupon})</LocalizedText>
                                    <View style={styles.discountValueRow}>
                                        <LocalizedText style={styles.discountValue}>−₹{couponDiscount.toFixed(2)}</LocalizedText>
                                        <TouchableOpacity
                                            accessibilityRole="button"
                                            accessibilityLabel="Remove applied coupon"
                                            disabled={isProcessingPayment}
                                            onPress={removeCoupon}
                                            style={styles.removeCouponButton}
                                        >
                                            <LocalizedText style={styles.removeCouponText}>Remove</LocalizedText>
                                        </TouchableOpacity>
                                    </View>
                                </View>
                            )}

                            <View style={styles.divider} />

                            <View style={styles.billRow}>
                                <LocalizedText style={styles.totalLabel}>To Pay</LocalizedText>
                                {billLoading ? <SkeletonBox width={70} height={18} /> : <LocalizedText style={styles.totalValue}>₹{total.toFixed(2)}</LocalizedText>}
                            </View>
                        </Animated.View>

                        {/* Checkout Container below Bill Details */}
                        <Animated.View
                            style={[
                                styles.bottomBar,
                                {
                                    opacity: bottomBarAnim,
                                    transform: [
                                        {
                                            translateY: bottomBarAnim.interpolate({
                                                inputRange: [0, 1],
                                                outputRange: [28, 0],
                                            }),
                                        },
                                    ],
                                },
                            ]}
                        >
                            <View style={styles.totalInfo}>
                                <LocalizedText style={styles.bottomTotalLabel}>Total</LocalizedText>
                                {billLoading ? <SkeletonBox width={64} height={18} /> : <LocalizedText style={styles.bottomTotalValue}>₹{total.toFixed(2)}</LocalizedText>}
                            </View>

                            <TouchableOpacity
                                style={[styles.checkoutBtn, (isProcessingPayment || checkoutDisabled) && styles.checkoutBtnDisabled]}
                                activeOpacity={0.85}
                                disabled={checkoutDisabled}
                                accessibilityState={{ disabled: checkoutDisabled }}
                                onPress={handleCheckout}
                            >
                                {isProcessingPayment ? (
                                    <>
                                        <ActivityIndicator color="#ffffff" />
                                        <LocalizedText style={[styles.checkoutBtnText, styles.checkoutLoadingText]}>
                                            Connecting to payment…
                                        </LocalizedText>
                                    </>
                                ) : (
                                    <>
                                        <LocalizedText style={styles.checkoutBtnText}>
                                            {isCustomer && isQuoting ? 'Updating total…' : 'Proceed to Checkout'}
                                        </LocalizedText>
                                        <Animated.View style={{ transform: [{ translateX: checkoutArrowNudge }] }}>
                                            <Icon
                                                name="arrow-right"
                                                size={18}
                                                color="#ffffff"
                                                style={{ marginLeft: 8 }}
                                            />
                                        </Animated.View>
                                    </>
                                )}
                            </TouchableOpacity>
                        </Animated.View>
                    </ScrollView>
                </KeyboardAvoidingView>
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
    },
    headerRight: {
        width: 60,
        alignItems: 'flex-end',
    },
    clearText: {
        fontSize: 14,
        fontFamily: 'Poppins-Medium',
        color: '#ff4d4f',
    },
    scrollContent: {
        paddingHorizontal: 16,
        paddingTop: 16,
    },

    // Store bar
    storeBar: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 12,
    },
    storeName: {
        flex: 1,
        fontSize: 13,
        fontFamily: 'Poppins-SemiBold',
        color: '#1a1a1a',
    },
    closedBadge: {
        backgroundColor: '#fee2e2',
        borderRadius: 8,
        paddingHorizontal: 8,
        paddingVertical: 2,
    },
    closedBadgeText: {
        fontSize: 10,
        fontFamily: 'Poppins-SemiBold',
        color: '#b91c1c',
    },
    bannerSpacing: {
        marginTop: 0,
        marginBottom: 12,
    },

    // Cart Item
    cartItem: {
        flexDirection: 'row',
        backgroundColor: '#ffffff',
        borderRadius: 16,
        padding: 12,
        marginBottom: 14,
        borderWidth: 1,
        borderColor: '#f0f2f5',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.04,
        shadowRadius: 6,
        elevation: 2,
    },
    cartProduct: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        marginRight: 12,
    },
    imageWrapper: {
        width: 72,
        height: 72,
        backgroundColor: '#f8f8f8',
        borderRadius: 12,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 12,
    },
    itemImage: {
        width: 48,
        height: 48,
    },
    itemInfo: {
        flex: 1,
        justifyContent: 'center',
    },
    itemName: {
        fontSize: 14,
        fontFamily: 'Poppins-SemiBold',
        color: '#1a1a1a',
        lineHeight: 20,
        marginBottom: 2,
    },
    itemSize: {
        fontSize: 12,
        fontFamily: 'Poppins-Regular',
        color: '#9e9e9e',
        marginBottom: 6,
    },
    priceRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    itemPrice: {
        fontSize: 15,
        fontFamily: 'Poppins-Bold',
        color: '#1a1a1a',
        marginRight: 6,
    },
    itemOriginalPrice: {
        fontSize: 13,
        fontFamily: 'Poppins-Regular',
        color: '#9e9e9e',
        textDecorationLine: 'line-through',
    },
    flagRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 4,
        marginTop: 6,
    },
    flagBadge: {
        backgroundColor: '#fef3c7',
        borderRadius: 8,
        paddingHorizontal: 7,
        paddingVertical: 2,
    },
    flagBadgeCritical: {
        backgroundColor: '#fee2e2',
    },
    flagText: {
        fontSize: 10,
        fontFamily: 'Poppins-SemiBold',
        color: '#92400e',
    },
    flagTextCritical: {
        color: '#b91c1c',
    },
    rightActions: {
        alignItems: 'flex-end',
        justifyContent: 'space-between',
        paddingLeft: 8,
    },
    removeBtn: {
        padding: 4,
    },
    qtyControl: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#f5f7f6',
        borderRadius: 20,
        padding: 3,
    },
    qtyBtn: {
        width: 28,
        height: 28,
        borderRadius: 14,
        backgroundColor: '#ffffff',
        justifyContent: 'center',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: '#e8ece9',
    },
    qtyBtnPlus: {
        backgroundColor: '#258B3E',
        borderColor: '#258B3E',
    },
    qtyBtnDisabled: {
        opacity: 0.35,
    },
    qtyText: {
        fontSize: 14,
        fontFamily: 'Poppins-SemiBold',
        color: '#1a1a1a',
        marginHorizontal: 10,
        minWidth: 18,
        textAlign: 'center',
    },

    savingsCard: {
        backgroundColor: '#f3faf5',
        borderWidth: 1,
        borderColor: '#d7eedd',
        borderRadius: 16,
        padding: 14,
        marginBottom: 8,
    },
    savingsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 8,
    },
    savingsText: {
        flex: 1,
        fontSize: 12,
        fontFamily: 'Poppins-SemiBold',
        color: '#1A632C',
    },
    savingsTrack: {
        height: 7,
        borderRadius: 4,
        backgroundColor: '#dff0e4',
        overflow: 'hidden',
    },
    savingsFill: {
        height: '100%',
        borderRadius: 4,
        backgroundColor: '#258B3E',
    },
    offerCard: {
        backgroundColor: '#ffffff',
        borderColor: '#edf2ee',
        borderRadius: 16,
        borderWidth: 1,
        marginTop: 8,
        marginBottom: 12,
        padding: 15,
    },
    offerHeading: {
        alignItems: 'center',
        flexDirection: 'row',
        marginBottom: 14,
    },
    offerIcon: {
        alignItems: 'center',
        backgroundColor: '#EAF5ED',
        borderRadius: 10,
        height: 36,
        justifyContent: 'center',
        width: 36,
    },
    offerHeadingCopy: {
        flex: 1,
        marginLeft: 10,
    },
    offerTitle: {
        color: '#1a1a1a',
        fontFamily: 'Poppins-SemiBold',
        fontSize: 14,
    },
    offerSubtitle: {
        color: '#7b857e',
        fontFamily: 'Poppins-Regular',
        fontSize: 10,
        marginTop: 1,
    },
    couponEntryRow: {
        alignItems: 'center',
        borderColor: '#dce5de',
        borderRadius: 12,
        borderWidth: 1,
        flexDirection: 'row',
        minHeight: 48,
        paddingLeft: 12,
        paddingRight: 5,
    },
    couponInput: {
        color: '#28372b',
        flex: 1,
        fontFamily: 'Poppins-Medium',
        fontSize: 12,
        paddingVertical: 9,
    },
    applyCouponButton: {
        alignItems: 'center',
        backgroundColor: '#EAF5ED',
        borderRadius: 9,
        justifyContent: 'center',
        minHeight: 36,
        minWidth: 70,
        paddingHorizontal: 10,
    },
    applyCouponButtonDisabled: {
        opacity: 0.5,
    },
    applyCouponText: {
        color: '#258B3E',
        fontFamily: 'Poppins-SemiBold',
        fontSize: 11,
    },
    couponMessageRow: {
        alignItems: 'flex-start',
        flexDirection: 'row',
        marginTop: 9,
    },
    couponMessage: {
        color: '#9a6a12',
        flex: 1,
        fontFamily: 'Poppins-Medium',
        fontSize: 10,
        lineHeight: 15,
        marginLeft: 7,
    },
    couponMessageSuccess: {
        color: '#258B3E',
    },
    availableOffersLabel: {
        color: '#89938c',
        fontFamily: 'Poppins-SemiBold',
        fontSize: 9,
        letterSpacing: 0.7,
        marginBottom: 4,
        marginTop: 16,
    },
    offerRow: {
        alignItems: 'center',
        borderTopColor: '#f0f3f1',
        borderTopWidth: StyleSheet.hairlineWidth,
        flexDirection: 'row',
        paddingVertical: 11,
    },
    offerCodeBadge: {
        alignItems: 'center',
        borderColor: '#a9d9b4',
        borderRadius: 7,
        borderStyle: 'dashed',
        borderWidth: 1,
        justifyContent: 'center',
        minWidth: 65,
        paddingHorizontal: 7,
        paddingVertical: 6,
    },
    offerCodeText: {
        color: '#258B3E',
        fontFamily: 'Poppins-Bold',
        fontSize: 9,
    },
    offerDetails: {
        flex: 1,
        marginHorizontal: 9,
    },
    offerDiscount: {
        color: '#303a32',
        fontFamily: 'Poppins-SemiBold',
        fontSize: 10,
    },
    offerTerms: {
        color: '#858f88',
        fontFamily: 'Poppins-Regular',
        fontSize: 9,
        marginTop: 2,
    },
    offerAction: {
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: 36,
        minWidth: 48,
    },
    offerActionText: {
        color: '#258B3E',
        fontFamily: 'Poppins-Bold',
        fontSize: 9,
    },

    // Bill Summary
    billCard: {
        backgroundColor: '#f8faf9',
        borderRadius: 16,
        padding: 16,
        marginTop: 8,
        marginBottom: 20,
        borderWidth: 1,
        borderColor: '#edf2ee',
    },
    billTitle: {
        fontSize: 16,
        fontFamily: 'Poppins-Bold',
        color: '#1a1a1a',
        marginBottom: 14,
    },
    billRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        marginBottom: 10,
    },
    billLabel: {
        fontSize: 14,
        fontFamily: 'Poppins-Regular',
        color: '#666666',
    },
    billValue: {
        fontSize: 14,
        fontFamily: 'Poppins-Medium',
        color: '#1a1a1a',
    },
    discountValueRow: {
        alignItems: 'center',
        flexDirection: 'row',
    },
    discountValue: {
        color: '#258B3E',
        fontFamily: 'Poppins-SemiBold',
        fontSize: 14,
    },
    removeCouponButton: {
        marginLeft: 10,
        paddingVertical: 3,
    },
    removeCouponText: {
        color: '#7b857e',
        fontFamily: 'Poppins-Medium',
        fontSize: 9,
        textDecorationLine: 'underline',
    },
    divider: {
        height: 1,
        backgroundColor: '#e8ece9',
        marginVertical: 10,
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

    // Checkout Container below Bill Details
    bottomBar: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#ffffff',
        borderRadius: 20,
        paddingHorizontal: 18,
        paddingVertical: 16,
        marginTop: 4,
        borderWidth: 1,
        borderColor: '#f0f0f0',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 8,
        elevation: 2,
    },
    totalInfo: {
        marginRight: 16,
    },
    bottomTotalLabel: {
        fontSize: 12,
        fontFamily: 'Poppins-Regular',
        color: '#9e9e9e',
    },
    bottomTotalValue: {
        fontSize: 18,
        fontFamily: 'Poppins-Bold',
        color: '#1a1a1a',
    },
    checkoutBtn: {
        flex: 1,
        height: 52,
        backgroundColor: '#258B3E',
        borderRadius: 16,
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
        shadowColor: '#258B3E',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.3,
        shadowRadius: 8,
        elevation: 5,
    },
    checkoutBtnText: {
        fontSize: 15,
        fontFamily: 'Poppins-Bold',
        color: '#ffffff',
    },
    checkoutBtnDisabled: {
        opacity: 0.6,
    },
    checkoutLoadingText: {
        marginLeft: 8,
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
    parkedHint: {
        marginTop: 18,
        fontSize: 12,
        fontFamily: 'Poppins-Medium',
        color: '#7b857e',
        textAlign: 'center',
    },
    headerActionsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    saveBasketBtn: {
        paddingVertical: 2,
    },
    saveBasketText: {
        fontSize: 14,
        fontFamily: 'Poppins-SemiBold',
        color: '#258B3E',
    },
    parkedSection: {
        marginTop: 16,
        alignItems: 'center',
    },
    parkedChipsRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'center',
        gap: 8,
        marginTop: 8,
    },
    parkedInlineRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 10,
    },
    parkedInlineLabel: {
        fontSize: 12,
        fontFamily: 'Poppins-SemiBold',
        color: '#4c5950',
    },
    parkedChip: {
        backgroundColor: '#eef8f0',
        borderWidth: 1,
        borderColor: '#cfe8d5',
        borderRadius: 999,
        paddingHorizontal: 10,
        paddingVertical: 5,
        marginRight: 6,
    },
    parkedChipText: {
        fontSize: 12,
        fontFamily: 'Poppins-SemiBold',
        color: '#1b6d30',
    },
    noOffersText: {
        fontSize: 12,
        fontFamily: 'Poppins-Regular',
        color: '#7b857e',
        paddingVertical: 6,
    },
    checkoutOptionsCard: {
        backgroundColor: '#ffffff',
        borderRadius: 18,
        padding: 16,
        marginBottom: 14,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.04,
        shadowRadius: 8,
        elevation: 2,
    },
    checkoutOptionHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 6,
    },
    checkoutOptionTitle: {
        flex: 1,
        fontSize: 14,
        fontFamily: 'Poppins-SemiBold',
        color: '#1a1a1a',
    },
    changeLink: {
        fontSize: 13,
        fontFamily: 'Poppins-SemiBold',
        color: '#258B3E',
    },
    selectedAddressText: {
        fontSize: 13,
        fontFamily: 'Poppins-Regular',
        color: '#555555',
    },
    missingAddressText: {
        fontSize: 13,
        fontFamily: 'Poppins-Regular',
        color: '#b45309',
    },
    addressOption: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        marginTop: 8,
        padding: 10,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: '#e5e7eb',
    },
    addressOptionSelected: {
        borderColor: '#258B3E',
        backgroundColor: '#ebf7ed',
    },
    addressOptionText: {
        flex: 1,
        fontSize: 12,
        fontFamily: 'Poppins-Regular',
        color: '#444444',
    },
    optionDivider: {
        height: 1,
        backgroundColor: '#f0f0f0',
        marginVertical: 12,
    },
    paymentMethodRow: {
        flexDirection: 'row',
        gap: 10,
        marginTop: 8,
    },
    paymentMethodPill: {
        flex: 1,
        paddingVertical: 10,
        paddingHorizontal: 10,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: '#e5e7eb',
        alignItems: 'center',
        backgroundColor: '#f9fafb',
    },
    paymentMethodPillSelected: {
        borderColor: '#258B3E',
        backgroundColor: '#ebf7ed',
    },
    paymentMethodPillDisabled: {
        opacity: 0.45,
        backgroundColor: '#f0f0f0',
        borderColor: '#e0e0e0',
    },
    paymentMethodTextDisabled: {
        color: '#9e9e9e',
        textDecorationLine: 'line-through',
    },
    paymentMethodText: {
        fontSize: 12,
        fontFamily: 'Poppins-Medium',
        color: '#555555',
    },
    paymentMethodTextSelected: {
        color: '#1A632C',
        fontFamily: 'Poppins-SemiBold',
    },
    paymentReason: {
        marginTop: 6,
        fontSize: 11,
        fontFamily: 'Poppins-Regular',
        color: '#b45309',
    },
    issueBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginTop: 10,
        padding: 10,
        borderRadius: 10,
        backgroundColor: '#fef3c7',
    },
    issueList: {
        flex: 1,
        gap: 2,
    },
    issueBannerText: {
        flex: 1,
        fontSize: 12,
        fontFamily: 'Poppins-Medium',
        color: '#92400e',
    },
    issueItemText: {
        flex: 0,
    },
    quoteRetry: {
        fontSize: 12,
        fontFamily: 'Poppins-Bold',
        color: '#1A632C',
    },
    devRzModalBackdrop: {
        flex: 1,
        backgroundColor: 'rgba(15, 28, 19, 0.56)',
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 24,
    },
    devRzModalCard: {
        width: '100%',
        maxWidth: 360,
        backgroundColor: '#ffffff',
        borderRadius: 24,
        padding: 22,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.2,
        shadowRadius: 20,
        elevation: 16,
    },
    devRzHeader: {
        alignItems: 'center',
        marginBottom: 20,
    },
    devRzBadge: {
        backgroundColor: '#EAF5ED',
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 999,
        marginBottom: 10,
    },
    devRzBadgeText: {
        fontSize: 10,
        fontFamily: 'Poppins-Bold',
        color: '#258B3E',
        letterSpacing: 0.6,
    },
    devRzTitle: {
        fontSize: 16,
        fontFamily: 'Poppins-SemiBold',
        color: '#1a1a1a',
    },
    devRzAmount: {
        fontSize: 28,
        fontFamily: 'Poppins-Bold',
        color: '#258B3E',
        marginTop: 4,
    },
    devRzSubtitle: {
        fontSize: 12,
        fontFamily: 'Poppins-Regular',
        color: '#6b7280',
        textAlign: 'center',
        marginTop: 6,
        lineHeight: 18,
    },
    devRzSuccessBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        backgroundColor: '#258B3E',
        borderRadius: 14,
        height: 48,
        marginBottom: 10,
    },
    devRzSuccessBtnText: {
        color: '#ffffff',
        fontSize: 14,
        fontFamily: 'Poppins-SemiBold',
    },
    devRzCancelBtn: {
        alignItems: 'center',
        justifyContent: 'center',
        height: 44,
        borderRadius: 14,
        backgroundColor: '#f3f4f6',
    },
    devRzCancelBtnText: {
        color: '#4b5563',
        fontSize: 13,
        fontFamily: 'Poppins-Medium',
    },
});

export default CartScreen;