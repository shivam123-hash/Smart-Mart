import React, { useState, useRef, useEffect } from 'react';
import LocalizedText from '../../../shared/i18n/LocalizedText';
import { View, StyleSheet, ScrollView, RefreshControl, StatusBar, Animated, Easing, Modal } from 'react-native';
import TouchableOpacity from '../../../shared/components/AnimatedTouchableOpacity';
import Icon from '@react-native-vector-icons/feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import LogoutBottomSheet from '../components/LogoutBottomSheet';
import { useAuth } from '../../auth/context/AuthContext';
import type { VehicleType } from '../../auth/services/authApi';
import { useCart } from '../../cart/context/CartContext';
import { useFeedback } from '../../../shared/components/feedback/FeedbackProvider';
import { ApiError, getApiErrorMessage } from '../../../shared/api/apiClient';
import { profileApi } from '../services/profileApi';

const APP_VERSION = '1.0.0';

// Maps each menu item to its route name. Change names here if your routes differ.
const MENU_ROUTES: Record<string, string> = {
    orders: 'MyOrdersScreen',
    addresses: 'AddressScreen',
    favourites: 'Favorites',
    notifications: 'NotificationsScreen',
    help: 'HelpScreen',
    settings: 'SettingsScreen',
};

const MENU_ITEMS = [
    {
        id: 'orders',
        title: 'My Orders',
        subtitle: 'Track, return or buy again',
        icon: 'package',
        color: '#258B3E',
    },
    {
        id: 'addresses',
        title: 'Saved Addresses',
        subtitle: 'Manage delivery locations',
        icon: 'map-pin',
        color: '#4A90E2',
    },
    {
        id: 'favourites',
        title: 'Favourites',
        subtitle: 'Your liked products',
        icon: 'heart',
        color: '#FF6B6B',
    },
    {
        id: 'notifications',
        title: 'Notifications',
        subtitle: 'Offers & order updates',
        icon: 'bell',
        color: '#F39C12',
    },
    {
        id: 'help',
        title: 'Help & Support',
        subtitle: 'FAQs, chat & call us',
        icon: 'help-circle',
        color: '#1ABC9C',
    },
    {
        id: 'settings',
        title: 'Settings',
        subtitle: 'Language, privacy & more',
        icon: 'settings',
        color: '#7F8C8D',
    },
];

const ProfileScreen = ({ navigation }: any) => {
    const insets = useSafeAreaInsets();
    const { user: authUser, logout, isAuthenticated, refreshProfile, applyToDeliver, switchRole } = useAuth();
    const { showToast, showDialog } = useFeedback();

    const [showVehicleModal, setShowVehicleModal] = useState(false);
    const [selectedVehicle, setSelectedVehicle] = useState<VehicleType>('motorcycle');
    const [switchingDelivery, setSwitchingDelivery] = useState(false);
    const [vehicleError, setVehicleError] = useState<string | null>(null);

    const user = {
        name: authUser?.name ?? '',
        phone: authUser?.phone ?? '',
        email: authUser?.email ?? '',
    };
    const { itemCount: cartCount } = useCart();

    const [showLogout, setShowLogout] = useState(false);
    const [loggingOut, setLoggingOut] = useState(false);
    const [refreshingProfile, setRefreshingProfile] = useState(false);
    const hasFetchedProfileRef = useRef(false);

    const handleRefreshProfile = async () => {
        if (!isAuthenticated) return;
        setRefreshingProfile(true);
        try {
            const profile = await profileApi.getProfile();
            await refreshProfile(profile);
        } catch (error) {
            showToast(
                getApiErrorMessage(error, 'Could not refresh your profile.'),
                'error',
            );
        } finally {
            setRefreshingProfile(false);
        }
    };

    useEffect(() => {
        if (!isAuthenticated || hasFetchedProfileRef.current) return;
        hasFetchedProfileRef.current = true;
        let active = true;
        profileApi
            .getProfile()
            .then((profile) => {
                if (active) void refreshProfile(profile);
            })
            .catch((error) => {
                if (active) {
                    hasFetchedProfileRef.current = false;
                    showToast(
                        getApiErrorMessage(error, 'Could not refresh your profile.'),
                        'error',
                    );
                }
            });
        return () => {
            active = false;
        };
    }, [isAuthenticated, refreshProfile, showToast]);

    // Animations
    const headerAnim = useRef(new Animated.Value(0)).current;
    const profileAnim = useRef(new Animated.Value(0)).current;
    const menuAnims = useRef(MENU_ITEMS.map(() => new Animated.Value(0))).current;
    const logoutAnim = useRef(new Animated.Value(0)).current;

    useEffect(() => {
        Animated.stagger(70, [
            Animated.timing(headerAnim, {
                toValue: 1,
                duration: 400,
                easing: Easing.out(Easing.cubic),
                useNativeDriver: true,
            }),
            Animated.spring(profileAnim, {
                toValue: 1,
                friction: 7,
                tension: 50,
                useNativeDriver: true,
            }),
        ]).start();

        const menuAnimations = menuAnims.map((anim, index) =>
            Animated.timing(anim, {
                toValue: 1,
                duration: 380,
                delay: 200 + index * 60,
                easing: Easing.out(Easing.cubic),
                useNativeDriver: true,
            })
        );
        Animated.stagger(40, menuAnimations).start();

        Animated.timing(logoutAnim, {
            toValue: 1,
            duration: 400,
            delay: 550,
            useNativeDriver: true,
        }).start();
    }, [headerAnim, logoutAnim, menuAnims, profileAnim]);

    const handleMenuPress = (id: string) => {
        const route = MENU_ROUTES[id];
        if (!route) return;

        const tabRoutes = ['Home', 'Favorites', 'Cart', 'Profile'];
        if (tabRoutes.includes(route)) {
            navigation.navigate('MainNavigation', { screen: route });
            return;
        }

        navigation.navigate(route);
    };

    const handleLogout = async () => {
        setLoggingOut(true);
        try {
            await logout();
            setShowLogout(false);
            navigation.reset({ index: 0, routes: [{ name: 'LoginScreen' }] });
        } catch {
            setShowLogout(false);
            navigation.reset({ index: 0, routes: [{ name: 'LoginScreen' }] });
        } finally {
            setLoggingOut(false);
        }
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
                <LocalizedText style={styles.headerTitle}>My Profile</LocalizedText>
                <TouchableOpacity
                    style={styles.cartIconWrapper}
                    activeOpacity={0.85}
                    onPress={() => navigation.navigate('MainNavigation', { screen: 'Cart' })}
                >
                    <View style={styles.cartButton}>
                        <Icon name="shopping-bag" size={20} color="#1a1a1a" />
                        {cartCount > 0 && (
                            <View style={styles.cartBadge}>
                                <LocalizedText style={styles.cartBadgeText}>
                                    {cartCount > 99 ? '99+' : cartCount}
                                </LocalizedText>
                            </View>
                        )}
                    </View>
                </TouchableOpacity>
            </Animated.View>

            <ScrollView
                showsVerticalScrollIndicator={false}
                refreshControl={
                    <RefreshControl
                        refreshing={refreshingProfile}
                        onRefresh={handleRefreshProfile}
                        colors={['#258B3E']}
                        tintColor="#258B3E"
                    />
                }
                contentContainerStyle={[
                    styles.scrollContent,
                    { paddingBottom: insets.bottom + 96 },
                ]}
            >
                {/* Profile Card */}
                <Animated.View
                    style={[
                        styles.profileCard,
                        {
                            opacity: profileAnim,
                            transform: [
                                {
                                    translateY: profileAnim.interpolate({
                                        inputRange: [0, 1],
                                        outputRange: [24, 0],
                                    }),
                                },
                                {
                                    scale: profileAnim.interpolate({
                                        inputRange: [0, 1],
                                        outputRange: [0.96, 1],
                                    }),
                                },
                            ],
                        },
                    ]}
                >
                    <View style={styles.avatarWrapper}>
                        <View style={styles.avatar}>
                            <Icon name="user" size={36} color="#258B3E" />
                        </View>
                    </View>

                    <LocalizedText style={styles.userName}>{user.name}</LocalizedText>
                    <LocalizedText style={styles.userPhone}>{user.phone}</LocalizedText>
                    <LocalizedText style={styles.userEmail}>{user.email}</LocalizedText>

                    <TouchableOpacity
                        style={styles.editProfileBtn}
                        activeOpacity={0.85}
                        onPress={() => navigation.navigate('EditProfileScreen')}
                    >
                        <Icon name="edit-2" size={15} color="#258B3E" style={{ marginRight: 8 }} />
                        <LocalizedText style={styles.editProfileText}>Edit Profile</LocalizedText>
                    </TouchableOpacity>

                    <TouchableOpacity
                        accessibilityRole="button"
                        disabled={switchingDelivery}
                        onPress={async () => {
                            if (!isAuthenticated || !authUser) {
                                navigation.navigate('LoginScreen');
                                return;
                            }
                            if (authUser.role === 'delivery') {
                                const canGoOnline = authUser.riderApplication?.canGoOnline === true;
                                (navigation.getParent() ?? navigation).reset(
                                    canGoOnline
                                        ? { index: 0, routes: [{ name: 'DeliveryNavigation' }] }
                                        : {
                                              index: 1,
                                              routes: [
                                                  { name: 'DeliveryNavigation' },
                                                  { name: 'DeliveryVehicleDocumentsScreen' },
                                              ],
                                          },
                                );
                                return;
                            }
                            if (!authUser.roles?.includes('delivery') && !authUser.riderApplication) {
                                setVehicleError(null);
                                setShowVehicleModal(true);
                                return;
                            }
                            setSwitchingDelivery(true);
                            try {
                                const updated = await switchRole('delivery');
                                const canGoOnline = updated.riderApplication?.canGoOnline === true;
                                (navigation.getParent() ?? navigation).reset(
                                    canGoOnline
                                        ? { index: 0, routes: [{ name: 'DeliveryNavigation' }] }
                                        : {
                                              index: 1,
                                              routes: [
                                                  { name: 'DeliveryNavigation' },
                                                  { name: 'DeliveryVehicleDocumentsScreen' },
                                              ],
                                          },
                                );
                            } catch (error) {
                                showDialog(
                                    'Unable to switch',
                                    getApiErrorMessage(error, 'Could not switch to delivery mode.'),
                                );
                            } finally {
                                setSwitchingDelivery(false);
                            }
                        }}
                        activeOpacity={0.85}
                        style={styles.switchRoleButton}
                    >
                        <View style={styles.switchRoleIcon}>
                            <Icon name="truck" size={17} color="#258B3E" />
                        </View>
                        <View style={styles.switchRoleCopy}>
                            <LocalizedText style={styles.switchRoleTitle}>
                                {authUser?.riderApplication && !authUser.riderApplication.canGoOnline
                                    ? 'Complete Delivery Verification'
                                    : authUser?.riderApplication
                                      ? 'Switch to delivery'
                                      : 'Become a delivery partner'}
                            </LocalizedText>
                            <LocalizedText style={styles.switchRoleSubtitle}>
                                {authUser?.riderApplication?.kycStatus === 'submitted'
                                    ? 'KYC & vehicle verification under review'
                                    : authUser?.riderApplication
                                      ? 'Open your delivery partner space'
                                      : 'Add your vehicle & KYC documents to start'}
                            </LocalizedText>
                        </View>
                        <Icon name="arrow-right" size={17} color="#258B3E" />
                    </TouchableOpacity>
                </Animated.View>

                {/* Menu Items */}
                <View style={styles.menuSection}>
                    {MENU_ITEMS.map((item, index) => {
                        const anim = menuAnims[index];
                        return (
                            <Animated.View
                                key={item.id}
                                style={{
                                    opacity: anim,
                                    transform: [
                                        {
                                            translateY: anim.interpolate({
                                                inputRange: [0, 1],
                                                outputRange: [20, 0],
                                            }),
                                        },
                                    ],
                                }}
                            >
                                <TouchableOpacity
                                    style={styles.menuItem}
                                    activeOpacity={0.75}
                                    onPress={() => handleMenuPress(item.id)}
                                >
                                    <View
                                        style={[
                                            styles.menuIconWrapper,
                                            { backgroundColor: `${item.color}15` },
                                        ]}
                                    >
                                        <Icon name={item.icon as any} size={20} color={item.color} />
                                    </View>

                                    <View style={styles.menuTextWrapper}>
                                        <LocalizedText style={styles.menuTitle}>{item.title}</LocalizedText>
                                        <LocalizedText style={styles.menuSubtitle}>{item.subtitle}</LocalizedText>
                                    </View>

                                    <Icon name="chevron-right" size={20} color="#c0c0c0" />
                                </TouchableOpacity>
                            </Animated.View>
                        );
                    })}
                </View>

                {/* Logout */}
                <Animated.View
                    style={{
                        opacity: logoutAnim,
                        transform: [
                            {
                                translateY: logoutAnim.interpolate({
                                    inputRange: [0, 1],
                                    outputRange: [16, 0],
                                }),
                            },
                        ],
                    }}
                >
                    <TouchableOpacity
                        style={styles.logoutBtn}
                        activeOpacity={0.85}
                        onPress={() => setShowLogout(true)}
                    >
                        <Icon name="log-out" size={18} color="#ff4d4f" style={{ marginRight: 10 }} />
                        <LocalizedText style={styles.logoutText}>Logout</LocalizedText>
                    </TouchableOpacity>
                </Animated.View>

                <LocalizedText style={styles.versionText}>App Version {APP_VERSION}</LocalizedText>
            </ScrollView>

            {/* Logout confirmation */}
            <LogoutBottomSheet
                visible={showLogout}
                onClose={() => setShowLogout(false)}
                onConfirm={handleLogout}
                loading={loggingOut}
            />

            {/* Customer -> Delivery Partner Vehicle Picker */}
            <Modal
                visible={showVehicleModal}
                transparent
                animationType="fade"
                onRequestClose={() => {
                    if (!switchingDelivery) {
                        setShowVehicleModal(false);
                    }
                }}
            >
                <View style={styles.modalBackdrop}>
                    <View style={styles.modalCard}>
                        <LocalizedText style={styles.modalTitle}>Become a Delivery Partner</LocalizedText>
                        <LocalizedText style={styles.modalSubtitle}>
                            Select your vehicle type first. Next, submit your Aadhaar, PAN, Driving Licence,
                            and vehicle RC/insurance documents for admin approval before receiving orders.
                        </LocalizedText>
                        {vehicleError ? (
                            <View style={styles.modalErrorBox}>
                                <Icon name="alert-circle" size={16} color="#b91c1c" />
                                <LocalizedText style={styles.modalErrorText}>
                                    {vehicleError}
                                </LocalizedText>
                            </View>
                        ) : null}
                        {(
                            [
                                { id: 'bicycle', label: 'Bicycle' },
                                { id: 'scooter', label: 'Scooter' },
                                { id: 'motorcycle', label: 'Motorcycle' },
                                { id: 'ev_scooter', label: 'EV Scooter' },
                            ] as { id: VehicleType; label: string }[]
                        ).map((opt) => {
                            const active = selectedVehicle === opt.id;
                            return (
                                <TouchableOpacity
                                    key={opt.id}
                                    style={[styles.vehicleOption, active && styles.vehicleOptionActive]}
                                    onPress={() => {
                                        setSelectedVehicle(opt.id);
                                        if (vehicleError) setVehicleError(null);
                                    }}
                                >
                                    <LocalizedText
                                        style={[
                                            styles.vehicleOptionText,
                                            active && styles.vehicleOptionTextActive,
                                        ]}
                                    >
                                        {opt.label}
                                    </LocalizedText>
                                    {active && <Icon name="check" size={16} color="#258B3E" />}
                                </TouchableOpacity>
                            );
                        })}
                        <View style={styles.modalActions}>
                            <TouchableOpacity
                                style={styles.modalCancelBtn}
                                disabled={switchingDelivery}
                                onPress={() => setShowVehicleModal(false)}
                            >
                                <LocalizedText style={styles.modalCancelText}>Cancel</LocalizedText>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={styles.modalConfirmBtn}
                                disabled={switchingDelivery}
                                onPress={async () => {
                                    setSwitchingDelivery(true);
                                    setVehicleError(null);
                                    try {
                                        await applyToDeliver(selectedVehicle);
                                        await switchRole('delivery');
                                        setShowVehicleModal(false);
                                        (navigation.getParent() ?? navigation).reset({
                                            index: 1,
                                            routes: [
                                                { name: 'DeliveryNavigation' },
                                                { name: 'DeliveryVehicleDocumentsScreen' },
                                            ],
                                        });
                                    } catch (error) {
                                        const isNotDeployed404 =
                                            error instanceof ApiError && error.status === 404;
                                        const message = isNotDeployed404
                                            ? 'Live server is not updated yet (POST /auth/me/rider-application returned 404). Please rebuild/restart Tokri on the server.'
                                            : getApiErrorMessage(
                                                  error,
                                                  'Could not start delivery partner onboarding.',
                                              );
                                        setVehicleError(message);
                                    } finally {
                                        setSwitchingDelivery(false);
                                    }
                                }}
                            >
                                <LocalizedText style={styles.modalConfirmText}>
                                    {switchingDelivery ? 'Starting...' : 'Continue to Docs'}
                                </LocalizedText>
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>
            </Modal>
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
        paddingHorizontal: 20,
        paddingVertical: 14,
        backgroundColor: '#ffffff',
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: '#f0f0f0',
    },
    headerTitle: {
        fontSize: 20,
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
        shadowOpacity: 0.1,
        shadowRadius: 4,
        elevation: 3,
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
        paddingHorizontal: 16,
        paddingTop: 20,
    },

    // Profile Card
    profileCard: {
        backgroundColor: '#ffffff',
        borderRadius: 24,
        paddingVertical: 28,
        paddingHorizontal: 20,
        alignItems: 'center',
        marginBottom: 24,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.06,
        shadowRadius: 12,
        elevation: 4,
    },
    avatarWrapper: {
        position: 'relative',
        marginBottom: 16,
    },
    avatar: {
        width: 90,
        height: 90,
        borderRadius: 45,
        backgroundColor: 'rgba(85, 204, 112, 0.12)',
        justifyContent: 'center',
        alignItems: 'center',
    },
    userName: {
        fontSize: 22,
        fontFamily: 'Poppins-Bold',
        color: '#1a1a1a',
        marginBottom: 4,
    },
    userPhone: {
        fontSize: 14,
        fontFamily: 'Poppins-Medium',
        color: '#7a7a7a',
        marginBottom: 2,
    },
    userEmail: {
        fontSize: 13,
        fontFamily: 'Poppins-Regular',
        color: '#9e9e9e',
        marginBottom: 18,
    },
    editProfileBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 20,
        paddingVertical: 10,
        borderRadius: 12,
        backgroundColor: 'rgba(85, 204, 112, 0.1)',
    },
    editProfileText: {
        fontSize: 14,
        fontFamily: 'Poppins-SemiBold',
        color: '#258B3E',
    },
    switchRoleButton: {
        alignItems: 'center',
        alignSelf: 'stretch',
        backgroundColor: '#f1faf3',
        borderColor: '#EAF5ED',
        borderRadius: 14,
        borderWidth: 1,
        flexDirection: 'row',
        marginTop: 16,
        paddingHorizontal: 12,
        paddingVertical: 10,
    },
    switchRoleIcon: {
        alignItems: 'center',
        backgroundColor: '#ffffff',
        borderRadius: 11,
        height: 38,
        justifyContent: 'center',
        marginRight: 10,
        width: 38,
    },
    switchRoleCopy: {
        flex: 1,
        alignItems: 'flex-start',
    },
    switchRoleTitle: {
        color: '#258B3E',
        fontFamily: 'Poppins-SemiBold',
        fontSize: 12,
    },
    switchRoleSubtitle: {
        color: '#7a8d7e',
        fontFamily: 'Poppins-Regular',
        fontSize: 9,
        marginTop: 1,
    },

    // Menu
    menuSection: {
        backgroundColor: '#ffffff',
        borderRadius: 20,
        paddingVertical: 8,
        marginBottom: 20,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.04,
        shadowRadius: 8,
        elevation: 2,
    },
    menuItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 14,
    },
    menuIconWrapper: {
        width: 44,
        height: 44,
        borderRadius: 14,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 14,
    },
    menuTextWrapper: {
        flex: 1,
    },
    menuTitle: {
        fontSize: 15,
        fontFamily: 'Poppins-SemiBold',
        color: '#1a1a1a',
        marginBottom: 2,
    },
    menuSubtitle: {
        fontSize: 12,
        fontFamily: 'Poppins-Regular',
        color: '#9e9e9e',
    },

    // Logout
    logoutBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#ffffff',
        borderRadius: 16,
        paddingVertical: 16,
        marginBottom: 20,
        borderWidth: 1,
        borderColor: '#ffe0e0',
    },
    logoutText: {
        fontSize: 15,
        fontFamily: 'Poppins-SemiBold',
        color: '#ff4d4f',
    },
    versionText: {
        textAlign: 'center',
        fontSize: 12,
        fontFamily: 'Poppins-Regular',
        color: '#b0b0b0',
        marginBottom: 10,
    },
    modalBackdrop: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.45)',
        justifyContent: 'center',
        paddingHorizontal: 20,
    },
    modalCard: {
        backgroundColor: '#ffffff',
        borderRadius: 20,
        padding: 20,
    },
    modalTitle: {
        fontSize: 17,
        fontFamily: 'Poppins-Bold',
        color: '#1a1a1a',
        marginBottom: 6,
    },
    modalSubtitle: {
        fontSize: 12,
        fontFamily: 'Poppins-Regular',
        color: '#6b7280',
        lineHeight: 18,
        marginBottom: 14,
    },
    modalErrorBox: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 8,
        padding: 10,
        borderRadius: 10,
        backgroundColor: '#fef2f2',
        borderWidth: 1,
        borderColor: '#fecaca',
        marginBottom: 12,
    },
    modalErrorText: {
        flex: 1,
        fontSize: 12,
        fontFamily: 'Poppins-Medium',
        color: '#b91c1c',
        lineHeight: 17,
    },
    vehicleOption: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 14,
        paddingVertical: 12,
        borderRadius: 12,
        backgroundColor: '#f5f6f8',
        marginBottom: 8,
        borderWidth: 1,
        borderColor: '#e5e7eb',
    },
    vehicleOptionActive: {
        backgroundColor: '#e8f5ec',
        borderColor: '#258B3E',
    },
    vehicleOptionText: {
        fontSize: 14,
        fontFamily: 'Poppins-Medium',
        color: '#374151',
    },
    vehicleOptionTextActive: {
        color: '#258B3E',
        fontFamily: 'Poppins-SemiBold',
    },
    modalActions: {
        flexDirection: 'row',
        justifyContent: 'flex-end',
        gap: 10,
        marginTop: 10,
    },
    modalCancelBtn: {
        paddingHorizontal: 16,
        paddingVertical: 10,
        borderRadius: 10,
        backgroundColor: '#f3f4f6',
    },
    modalCancelText: {
        fontSize: 13,
        fontFamily: 'Poppins-SemiBold',
        color: '#4b5563',
    },
    modalConfirmBtn: {
        paddingHorizontal: 16,
        paddingVertical: 10,
        borderRadius: 10,
        backgroundColor: '#258B3E',
    },
    modalConfirmText: {
        fontSize: 13,
        fontFamily: 'Poppins-SemiBold',
        color: '#ffffff',
    },
});

export default ProfileScreen;