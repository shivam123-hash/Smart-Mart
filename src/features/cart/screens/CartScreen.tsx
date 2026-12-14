import React, { useState, useRef, useEffect, useCallback } from 'react';
import LocalizedText from '../../../shared/i18n/LocalizedText';
import { View, StyleSheet, ScrollView, Image, StatusBar, Animated, Platform, Easing, ActivityIndicator, TextInput, KeyboardAvoidingView } from 'react-native';
import TouchableOpacity from '../../../shared/components/AnimatedTouchableOpacity';
import Icon from '@react-native-vector-icons/feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ProductDetailPressable } from '../../../shared/components/sharedTransition';
import RazorpayCheckout from 'react-native-razorpay';
import { getApiErrorMessage } from '../../../shared/api/apiClient';
import { useAuth } from '../../auth/context/AuthContext';
import { CustomerAddress, homeApi } from '../../home/services/homeApi';
import {
  cartApi,
  CheckoutQuote,
  generateIdempotencyKey,
  PaymentMethod,
  PlacedOrderResponse,
} from '../services/cartApi';
import { useCart } from '../context/CartContext';
import { useFeedback } from '../../../shared/components/feedback/FeedbackProvider';

const FREE_DELIVERY_THRESHOLD = 299;

const CART_OFFERS = [
    { code: 'SAVE10', title: 'Get ₹10 off', detail: 'On orders above ₹199' },
    { code: 'FRESH15', title: 'Get 15% off', detail: 'Up to ₹50 off on orders above ₹299' },
];

const CartScreen = ({ navigation, route }: any) => {
    const insets = useSafeAreaInsets();
    const isInsideTab = route?.name === 'Cart';
    const tabBarClearance = isInsideTab ? 62 + Math.max(insets.bottom, 12) + 12 : 20 + insets.bottom;
    const {
        items: cartItems,
        clearCart: clearSharedCart,
        removeProduct,
        updateQuantity,
        itemCount,
        vendorId,
        store,
        serverPricing,
        refreshCart,
    } = useCart();
    const { isAuthenticated, user } = useAuth();
    const isCustomer = isAuthenticated && user?.role === 'customer';
    const { showDialog, showToast } = useFeedback();

    const bottomBarAnim = useRef(new Animated.Value(0)).current;
    const billAnim = useRef(new Animated.Value(0)).current;
    const emptyAnim = useRef(new Animated.Value(0)).current;
    const checkoutArrowNudge = useRef(new Animated.Value(0)).current;
    const freeDeliveryBounce = useRef(new Animated.Value(1)).current;
    const checkoutRequest = useRef<{ fingerprint: string; key: string } | null>(null);
    const [isProcessingPayment, setIsProcessingPayment] = useState(false);
    const [couponInput, setCouponInput] = useState(
        typeof route?.params?.initialCoupon === 'string' ? route.params.initialCoupon : '',
    );
    const [appliedCoupon, setAppliedCoupon] = useState<string | null>(null);
    const [couponMessage, setCouponMessage] = useState('');
    const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
    const [selectedAddress, setSelectedAddress] = useState<CustomerAddress | null>(null);
    const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('online');
    const [quote, setQuote] = useState<CheckoutQuote | null>(null);
    const [quoteError, setQuoteError] = useState<string | null>(null);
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

    const loadAddresses = useCallback(async () => {
        if (!isCustomer) {
            setAddresses([]);
            setSelectedAddress(null);
            return [];
        }
        try {
            const list = await homeApi.getAddresses();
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
            showToast(getApiErrorMessage(error, 'Could not load your saved addresses.'), 'error');
            return null;
        }
    }, [isCustomer, showToast]);

    useEffect(() => {
        loadAddresses();
        const unsubscribe = navigation?.addListener?.('focus', () => {
            loadAddresses();
        });
        return unsubscribe;
    }, [loadAddresses, navigation]);

    useEffect(() => {
        if (!isCustomer || !vendorId || cartItems.length === 0) {
            setQuote(null);
            setQuoteError(null);
            return;
        }
        let active = true;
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
                if (res.payment?.online?.available === false && paymentMethod === 'online') {
                    setPaymentMethod('cod');
                }
                if (res.couponProblem?.message) {
                    setCouponMessage(res.couponProblem.message);
                } else if (res.coupon) {
                    setCouponMessage(
                        `${res.coupon.code} applied. You saved ₹${(res.coupon.discount / 100).toFixed(2)}.`,
                    );
                }
            })
            .catch((error) => {
                if (active) {
                    setQuote(null);
                    setQuoteError(getApiErrorMessage(error, 'Could not validate your checkout.'));
                }
            });
        return () => {
            active = false;
        };
    }, [isCustomer, vendorId, cartItems.length, selectedAddress?.id, appliedCoupon, paymentMethod, quoteRetry]);

    const removeItem = (id: string) => {
        removeProduct(id);
    };

    const clearCartItems = () => {
        clearSharedCart();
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
    const deliveryFee = quote
        ? quote.pricing.deliveryFee / 100
        : serverPricing
            ? serverPricing.deliveryFee / 100
            : 0;
    const isFreeDeliveryUnlocked = subtotal >= FREE_DELIVERY_THRESHOLD || deliveryFee === 0;
    useEffect(() => {
        if (!isFreeDeliveryUnlocked) return;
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
    const freshDiscount = Math.min(
        15,
        Math.floor(Math.round(localSubtotal * 100) * 15 / 100) / 100,
    );
    const couponDiscount = quote?.coupon
        ? quote.coupon.discount / 100
        : appliedCoupon === 'SAVE10' && subtotal >= 30
            ? 10
            : appliedCoupon === 'FRESH15' && subtotal >= 40
                ? freshDiscount
                : 0;
    const total = quote
        ? quote.pricing.grandTotal / 100
        : serverPricing
            ? serverPricing.grandTotal / 100
            : Math.max(0, subtotal + deliveryFee + taxes - couponDiscount);
    const totalItems = itemCount;

    const applyCoupon = (code: string) => {
        const normalizedCode = code.trim().toUpperCase();
        if (!normalizedCode) {
            return;
        }
        if (isCustomer && vendorId) {
            setAppliedCoupon(normalizedCode);
            setCouponInput(normalizedCode);
            setCouponMessage('Checking coupon...');
            return;
        }
        const offer = CART_OFFERS.find((item) => item.code === normalizedCode);
        if (!offer) {
            setCouponMessage('That coupon code is not valid.');
            setAppliedCoupon(null);
            return;
        }
        const minimumSubtotal = normalizedCode === 'SAVE10' ? 30 : 40;
        if (subtotal < minimumSubtotal) {
            setCouponMessage(`Add items worth ₹${(minimumSubtotal - subtotal).toFixed(2)} more to use ${normalizedCode}.`);
            setAppliedCoupon(null);
            return;
        }
        setAppliedCoupon(normalizedCode);
        setCouponInput(normalizedCode);
        const discount = normalizedCode === 'SAVE10' ? 10 : freshDiscount;
        setCouponMessage(`${normalizedCode} applied. You saved ₹${discount.toFixed(2)}.`);
    };

    const removeCoupon = () => {
        setAppliedCoupon(null);
        setCouponInput('');
        setCouponMessage('Coupon removed.');
    };

    const handleCheckout = async () => {
        if (cartItems.length === 0 || isProcessingPayment) {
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

        if (quote && !quote.checkoutReady && quote.issues.length > 0) {
            showDialog('Cannot place order', quote.issues[0].message);
            return;
        }

        setIsProcessingPayment(true);
        try {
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
            showToast('Order confirmed!', 'success');
            showDialog(
                'Order confirmed!',
                `Order #${displayOrderNo} is paid and placed.\nDelivery OTP: ${placed.deliveryOtp}`,
            );
            navigation.navigate('MyOrdersScreen');
        } catch (error) {
            const message = getApiErrorMessage(error, 'Unable to place your order.');
            showDialog('Checkout failed', message);
        } finally {
            setIsProcessingPayment(false);
        }
    };

    return (
        <View style={[styles.root, { paddingTop: insets.top }]}>
            <StatusBar barStyle="dark-content" />

            {/* Header */}
            <View style={styles.header}>
                <TouchableOpacity
                    onPress={() => navigation.goBack()}
                    style={styles.backButton}
                    hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                    activeOpacity={0.7}
                >
                    <Icon name="chevron-left" size={26} color="#1a1a1a" />
                </TouchableOpacity>

                <LocalizedText style={styles.headerTitle}>My Cart</LocalizedText>

                <View style={styles.headerRight}>
                    {cartItems.length > 0 && (
                        <TouchableOpacity
                            onPress={clearCartItems}
                            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                        >
                            <LocalizedText style={styles.clearText}>Clear</LocalizedText>
                        </TouchableOpacity>
                    )}
                </View>
            </View>

            {isCartEmpty ? (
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
                </Animated.View>
            ) : (
                <KeyboardAvoidingView
                    style={{ flex: 1 }}
                    behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                >
                    <ScrollView
                        showsVerticalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                        contentContainerStyle={[
                            styles.scrollContent,
                            { paddingBottom: 24 + tabBarClearance },
                        ]}
                    >
                        {/* Cart Items */}
                        {cartItems.map((item) => {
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
                                            <LocalizedText style={styles.itemSize}>{item.size}</LocalizedText>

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
                                                style={[styles.qtyBtn, styles.qtyBtnPlus]}
                                                onPress={() => updateQuantity(item.key, 1)}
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
                                    <TouchableOpacity onPress={() => navigation.navigate('AddressScreen')}>
                                        <LocalizedText style={styles.changeLink}>
                                            {selectedAddress ? 'Change' : 'Add'}
                                        </LocalizedText>
                                    </TouchableOpacity>
                                </View>
                                {selectedAddress ? (
                                    <TouchableOpacity
                                        activeOpacity={0.8}
                                        onPress={() => {
                                            if (addresses.length > 1) {
                                                const idx = addresses.findIndex((a) => a.id === selectedAddress.id);
                                                setSelectedAddress(addresses[(idx + 1) % addresses.length]);
                                            }
                                        }}
                                    >
                                        <LocalizedText style={styles.selectedAddressText}>
                                            {[selectedAddress.label, selectedAddress.line1, selectedAddress.city, selectedAddress.pincode]
                                                .filter(Boolean)
                                                .join(' · ')}
                                        </LocalizedText>
                                    </TouchableOpacity>
                                ) : (
                                    <LocalizedText style={styles.missingAddressText}>
                                        No saved address yet. Tap Add to continue.
                                    </LocalizedText>
                                )}

                                <View style={styles.optionDivider} />

                                <LocalizedText style={styles.checkoutOptionTitle}>Payment Method</LocalizedText>
                                <View style={styles.paymentMethodRow}>
                                    {([
                                        ...(quote?.payment?.online?.available !== false
                                            ? [{ id: 'online' as PaymentMethod, label: 'Pay Online (Razorpay)' }]
                                            : []),
                                        { id: 'cod' as PaymentMethod, label: 'Cash on Delivery' },
                                    ] as { id: PaymentMethod; label: string }[]).map((method) => {
                                        const selected = paymentMethod === method.id;
                                        return (
                                            <TouchableOpacity
                                                key={method.id}
                                                style={[
                                                    styles.paymentMethodPill,
                                                    selected && styles.paymentMethodPillSelected,
                                                ]}
                                                onPress={() => setPaymentMethod(method.id)}
                                            >
                                                <LocalizedText
                                                    style={[
                                                        styles.paymentMethodText,
                                                        selected && styles.paymentMethodTextSelected,
                                                    ]}
                                                >
                                                    {method.label}
                                                </LocalizedText>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </View>

                                {quote && quote.issues.length > 0 && (
                                    <View style={styles.issueBanner}>
                                        <Icon name="alert-circle" size={14} color="#b45309" />
                                        <LocalizedText style={styles.issueBannerText}>
                                            {quote.issues[0].message}
                                        </LocalizedText>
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
                                    {subtotal >= FREE_DELIVERY_THRESHOLD || deliveryFee === 0
                                        ? 'Free delivery unlocked on this order!'
                                        : `Add ₹${Math.max(1, Math.ceil(FREE_DELIVERY_THRESHOLD - subtotal))} more for FREE delivery`}
                                </LocalizedText>
                            </View>
                            <View style={styles.savingsTrack}>
                                <View
                                    style={[
                                        styles.savingsFill,
                                        {
                                            width: `${Math.min(
                                                100,
                                                Math.round((subtotal / FREE_DELIVERY_THRESHOLD) * 100),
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
                            {CART_OFFERS.map((offer) => (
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
                            ))}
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
                                <LocalizedText style={styles.billValue}>₹{subtotal.toFixed(2)}</LocalizedText>
                            </View>

                            <View style={styles.billRow}>
                                <LocalizedText style={styles.billLabel}>Delivery Fee</LocalizedText>
                                <LocalizedText style={styles.billValue}>₹{deliveryFee.toFixed(2)}</LocalizedText>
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
                                <LocalizedText style={styles.totalValue}>₹{total.toFixed(2)}</LocalizedText>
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
                                <LocalizedText style={styles.bottomTotalValue}>₹{total.toFixed(2)}</LocalizedText>
                            </View>

                            <TouchableOpacity
                                style={[styles.checkoutBtn, isProcessingPayment && styles.checkoutBtnDisabled]}
                                activeOpacity={0.85}
                                disabled={isProcessingPayment || isCartEmpty}
                                accessibilityState={{ disabled: isProcessingPayment || isCartEmpty }}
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
                                        <LocalizedText style={styles.checkoutBtnText}>Proceed to Checkout</LocalizedText>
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
        opacity: 0.7,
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
    checkoutOptionsCard: {
        backgroundColor: '#ffffff',
        borderRadius: 18,
        padding: 16,
        marginHorizontal: 16,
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
    paymentMethodText: {
        fontSize: 12,
        fontFamily: 'Poppins-Medium',
        color: '#555555',
    },
    paymentMethodTextSelected: {
        color: '#1A632C',
        fontFamily: 'Poppins-SemiBold',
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
    issueBannerText: {
        flex: 1,
        fontSize: 12,
        fontFamily: 'Poppins-Medium',
        color: '#92400e',
    },
   quoteRetry: {
       fontSize: 12,
       fontFamily: 'Poppins-Bold',
       color: '#1A632C',
   },
});

export default CartScreen;