import React, { useEffect, useRef, useState } from 'react';
import LocalizedText from '../../shared/i18n/LocalizedText';
import { Animated, Easing, Platform, RefreshControl, ScrollView, StatusBar, StyleSheet, View } from 'react-native';
import TouchableOpacity from '../../shared/components/AnimatedTouchableOpacity';
import { AnimatedCardEntrance } from '../../shared/components/AnimatedCardEntrance';
import { createBottomTabNavigator, BottomTabBarProps } from '@react-navigation/bottom-tabs';
import Icon from '@react-native-vector-icons/feather';
import FloatingPillTabBar from './FloatingPillTabBar';
import { useFocusCooldown } from '../../shared/hooks/useFocusCooldown';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import LogoutBottomSheet from '../../features/account/components/LogoutBottomSheet';
import { useAuth } from '../../features/auth/context/AuthContext';
import { profileApi } from '../../features/account/services/profileApi';
import { getApiErrorMessage } from '../../shared/api/apiClient';
import { OrderListSkeleton } from '../../shared/components/ShimmerSkeleton';
import {
  formatPaiseToRupees,
} from '../../features/home/services/homeApi';
import {
  ActiveDeliveryOrderDetail,
  deliveryApi,
  DeliveryOffer,
  DeliveryRiderProfile,
  filterOffersWithinRadius,
  LatLngDto,
  RiderKycView,
} from '../../features/delivery/services/deliveryApi';

import { getCurrentDeviceLocation } from '../../shared/services/deviceLocation';
import { realtimeSocket } from '../../shared/services/realtimeSocket';

const OFFER_RADIUS_KM = 10;
import { useFeedback } from '../../shared/components/feedback/FeedbackProvider';
import { ApiError } from '../../shared/api/apiClient';

const Tab = createBottomTabNavigator();

type DeliveryStatus = 'Active' | 'Completed';
type DeliveryFilter = 'All' | DeliveryStatus;

type DeliveryOrder = {
  orderId: string;
  customer: string;
  pickup: string;
  dropoff: string;
  distance: string;
  eta: string;
  earning: string;
  status: DeliveryStatus;
  time: string;
};

const ACTIVE_DELIVERY: Omit<DeliveryOrder, 'status' | 'time'> = {
  orderId: '',
  customer: '',
  pickup: '',
  dropoff: '',
  distance: '—',
  eta: '—',
  earning: '₹0',
};

type FeatherIconName = React.ComponentProps<typeof Icon>['name'];

const getDeliveryTabIcon = (routeName: string): FeatherIconName => {
  if (routeName === 'Dashboard') return 'home';
  if (routeName === 'Deliveries') return 'package';
  return 'user';
};

const renderDeliveryTabBar = (props: BottomTabBarProps) => (
  <FloatingPillTabBar {...props} getIconName={getDeliveryTabIcon} />
);

const DeliveryDashboard = ({ navigation }: { navigation: any }) => {
  const insets = useSafeAreaInsets();
  const { isAuthenticated, user } = useAuth();
  const isDelivery = isAuthenticated && user?.role === 'delivery';
  const { showDialog, showToast } = useFeedback();
  const [isOnline, setIsOnline] = useState(false);
  const [togglingOnline, setTogglingOnline] = useState(false);
  const [riderProfile, setRiderProfile] = useState<DeliveryRiderProfile | null>(null);
  const [kyc, setKyc] = useState<RiderKycView | null>(null);
  const [activeOrder, setActiveOrder] = useState<ActiveDeliveryOrderDetail | null>(null);
  const [offers, setOffers] = useState<DeliveryOffer[]>([]);
  const [answeringOfferId, setAnsweringOfferId] = useState<string | null>(null);
  const [refreshingDashboard, setRefreshingDashboard] = useState(false);
  const { shouldFetchOnFocus: shouldFetchDashboardOnFocus, markFetched: markDashboardFetched } = useFocusCooldown();
  const headerAnim = useRef(new Animated.Value(0)).current;
  const statusAnim = useRef(new Animated.Value(0)).current;
  const statsAnim = useRef(new Animated.Value(0)).current;
  const activityAnim = useRef(new Animated.Value(0)).current;
  const onlinePulse = useRef(new Animated.Value(1)).current;
  const radarAnim = useRef(new Animated.Value(0)).current;
  const radarAnim2 = useRef(new Animated.Value(0)).current;
  const toggleScale = useRef(new Animated.Value(1)).current;
  const orbitSpin = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const spinLoop = Animated.loop(
      Animated.timing(orbitSpin, {
        toValue: 1,
        duration: 12000,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    spinLoop.start();
    return () => spinLoop.stop();
  }, [orbitSpin]);
  const heroFloat = useRef(new Animated.Value(0)).current;
  const activityPulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const entrance = Animated.stagger(100, [
      Animated.parallel([
        Animated.timing(headerAnim, {
          toValue: 1,
          duration: 560,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]),
      Animated.spring(statusAnim, {
        toValue: 1,
        friction: 8,
        tension: 55,
        useNativeDriver: true,
      }),
      Animated.timing(statsAnim, {
        toValue: 1,
        duration: 480,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(activityAnim, {
        toValue: 1,
        duration: 480,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);

    entrance.start();
    return () => entrance.stop();
  }, [activityAnim, headerAnim, statsAnim, statusAnim]);

  useEffect(() => {
    const float = Animated.loop(
      Animated.sequence([
        Animated.timing(heroFloat, {
          toValue: 1,
          duration: 1500,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(heroFloat, {
          toValue: 0,
          duration: 1500,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    float.start();
    return () => float.stop();
  }, [heroFloat]);

  useEffect(() => {
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(activityPulse, {
          toValue: 1.35,
          duration: 900,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(activityPulse, {
          toValue: 1,
          duration: 900,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    pulse.start();
    return () => pulse.stop();
  }, [activityPulse]);

  useEffect(() => {
    if (!isDelivery) {
      return;
    }
    let mounted = true;
    const loadDashboard = () => {
      Promise.allSettled([
        deliveryApi.getProfile(),
        deliveryApi.getActiveOrder(),
        deliveryApi.getOffers(),
        deliveryApi.getKyc(),
      ]).then(([profileRes, activeRes, offersRes, kycRes]) => {
        if (!mounted) {
          return;
        }
        if (profileRes.status === 'fulfilled') {
          setRiderProfile(profileRes.value);
          setIsOnline(profileRes.value.isOnline);
        }
        if (activeRes.status === 'fulfilled') {
          setActiveOrder(activeRes.value);
        }
        if (offersRes.status === 'fulfilled') {
          setOffers(filterOffersWithinRadius(offersRes.value || [], OFFER_RADIUS_KM));
        }
        if (kycRes.status === 'fulfilled') {
          setKyc(kycRes.value);
        }
        markDashboardFetched();
      });
    };
    loadDashboard();
    const unsub = navigation?.addListener?.('focus', () => {
      if (shouldFetchDashboardOnFocus()) {
        loadDashboard();
      }
    });
    return () => {
      mounted = false;
      if (typeof unsub === 'function') unsub();
    };
  }, [isDelivery, markDashboardFetched, navigation, shouldFetchDashboardOnFocus]);

  useEffect(() => {
    if (!isDelivery) return;
    const reloadSilent = () => {
      Promise.allSettled([
        deliveryApi.getProfile(),
        deliveryApi.getActiveOrder(),
        deliveryApi.getOffers(),
        deliveryApi.getKyc(),
      ]).then(([profileRes, activeRes, offersRes, kycRes]) => {
        if (profileRes.status === 'fulfilled') {
          setRiderProfile(profileRes.value);
          setIsOnline(profileRes.value.isOnline);
        }
        if (activeRes.status === 'fulfilled') setActiveOrder(activeRes.value);
        if (offersRes.status === 'fulfilled') {
          setOffers(filterOffersWithinRadius(offersRes.value || [], OFFER_RADIUS_KM));
        }
        if (kycRes.status === 'fulfilled') setKyc(kycRes.value);
      });
    };

    const unsubAssigned = realtimeSocket.on('delivery.assigned', () => {
      showToast('New delivery assigned!', 'success');
      reloadSilent();
    });
    const unsubWallet = realtimeSocket.on('wallet.updated', () => {
      reloadSilent();
    });
    const unsubLowWallet = realtimeSocket.on('wallet.low_balance', () => {
      showToast('Wallet balance is low. Top up to accept more offers.', 'info');
      reloadSilent();
    });
    const unsubKyc = realtimeSocket.on('kyc.status_changed', (payload: any) => {
      const nextStatus = typeof payload?.status === 'string' ? payload.status : '';
      showToast(
        nextStatus === 'verified'
          ? 'KYC verified! You can now go online.'
          : 'KYC status updated.',
        nextStatus === 'verified' ? 'success' : 'info',
      );
      reloadSilent();
    });

    return () => {
      unsubAssigned();
      unsubWallet();
      unsubLowWallet();
      unsubKyc();
    };
  }, [isDelivery, showToast]);

  useEffect(() => {
    if (!isDelivery || !isOnline) return;
    realtimeSocket.sendRiderHeartbeat();
    const heartbeat = setInterval(() => {
      realtimeSocket.sendRiderHeartbeat();
    }, 30000);
    const interval = setInterval(() => {
      deliveryApi
        .getOffers()
        .then((list) => setOffers(filterOffersWithinRadius(list || [], OFFER_RADIUS_KM)))
        .catch(() => {});
    }, 10000);
    return () => {
      clearInterval(heartbeat);
      clearInterval(interval);
    };
  }, [isDelivery, isOnline]);

  useEffect(() => {
    if (!isDelivery || activeOrder?.status !== 'out_for_delivery') return;
    const interval = setInterval(async () => {
      const loc = await getCurrentDeviceLocation();
      if (loc) {
        deliveryApi.recordLocation(loc.lat, loc.lng).catch(() => {});
      }
    }, 10000);
    return () => clearInterval(interval);
  }, [isDelivery, activeOrder?.status]);

  const handleAcceptOffer = async (offerId: string) => {
    if (answeringOfferId) return;
    setAnsweringOfferId(offerId);
    try {
      const detail = await deliveryApi.getOfferDetail(offerId).catch(() => null);
      if (detail && detail.canAfford === false) {
        const shortfallText =
          typeof detail.shortfallPaise === 'number' && detail.shortfallPaise > 0
            ? ` Please add at least ${formatPaiseToRupees(detail.shortfallPaise)} to your rider wallet.`
            : ' Please top up your rider wallet before accepting.';
        showDialog('Insufficient wallet balance', `You cannot afford the pick fee for this order.${shortfallText}`);
        navigation.navigate('PayoutHistoryScreen');
        return;
      }
      const accepted = await deliveryApi.acceptOffer(offerId);
      setActiveOrder(accepted.order);
      setOffers((prev) => prev.filter((o) => o.id !== offerId));
      showToast('Delivery offer accepted!', 'success');
    } catch (error) {
      const msg = error instanceof ApiError ? error.message : 'Unable to accept offer';
      showDialog('Accept failed', msg);
    } finally {
      setAnsweringOfferId(null);
    }
  };

  const handleRejectOffer = async (offerId: string) => {
    if (answeringOfferId) return;
    setAnsweringOfferId(offerId);
    try {
      const remaining = await deliveryApi.rejectOffer(offerId);
      setOffers(filterOffersWithinRadius(remaining || [], OFFER_RADIUS_KM));
    } catch (error) {
      const msg = error instanceof ApiError ? error.message : 'Unable to reject offer';
      showDialog('Reject failed', msg);
    } finally {
      setAnsweringOfferId(null);
    }
  };

  const kycStatusLower = (kyc?.status || riderProfile?.kycStatus || 'not_started').toLowerCase();
  const isKycVerified =
    !isDelivery ||
    Boolean(riderProfile?.canGoOnline) ||
    (kyc !== null && kycStatusLower === 'verified');

  const handleToggleOnline = async () => {
    if (togglingOnline) {
      return;
    }
    const nextOnline = !isOnline;
    if (nextOnline && !isKycVerified) {
      const message =
        kycStatusLower === 'submitted'
          ? 'Your documents are currently under admin review. You can go online and receive orders once approved.'
          : 'Please submit your vehicle & KYC documents first. An admin must approve them before you can receive orders.';
      showDialog('Verification required', message);
      if (kycStatusLower !== 'submitted') {
        navigation.navigate('DeliveryVehicleDocumentsScreen');
      }
      return;
    }
    setTogglingOnline(true);
    setIsOnline(nextOnline);
    try {
      let coords: LatLngDto | null = null;
      if (nextOnline) {
        coords = (await getCurrentDeviceLocation()) ?? riderProfile?.currentLocation ?? null;
      }
      const updated = await deliveryApi.setAvailability(nextOnline, nextOnline, coords);
      setRiderProfile(updated);
      setIsOnline(updated.isOnline);
      if (updated.isOnline && isDelivery) {
        const nearbyOffers = await deliveryApi.getOffers().catch(() => []);
        setOffers(filterOffersWithinRadius(nearbyOffers, OFFER_RADIUS_KM));
      } else {
        setOffers([]);
      }
    } catch (error) {
      setIsOnline(!nextOnline);
      const code = error instanceof ApiError ? error.code : undefined;
      if (code === 'RIDER_NOT_APPROVED' || code === 'KYC_NOT_VERIFIED') {
        showDialog(
          'Verification required',
          error instanceof ApiError
            ? error.message
            : 'Complete your KYC & vehicle documents to go online.',
        );
        navigation.navigate('DeliveryVehicleDocumentsScreen');
      } else {
        const message =
          error instanceof ApiError
            ? error.message
            : 'Unable to update availability right now.';
        showDialog('Status update failed', message);
      }
    } finally {
      setTogglingOnline(false);
    }
  };

  useEffect(() => {
    if (!isOnline) {
      onlinePulse.setValue(1);
      radarAnim.setValue(0);
      return;
    }

    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(onlinePulse, {
          toValue: 1.08,
          duration: 850,
          useNativeDriver: true,
        }),
        Animated.timing(onlinePulse, {
          toValue: 1,
          duration: 850,
          useNativeDriver: true,
        }),
      ]),
    );
    const radar = Animated.loop(
      Animated.sequence([
        Animated.timing(radarAnim, {
          toValue: 1,
          duration: 1500,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(radarAnim, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
      ]),
    );
    const radar2 = Animated.loop(
      Animated.sequence([
        Animated.delay(750),
        Animated.timing(radarAnim2, {
          toValue: 1,
          duration: 1500,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(radarAnim2, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
      ]),
    );
    pulse.start();
    radar.start();
    radar2.start();

    return () => {
      pulse.stop();
      radar.stop();
      radar2.stop();
    };
  }, [isOnline, onlinePulse, radarAnim, radarAnim2]);

  return (
    <View style={styles.safeArea}>
      <StatusBar barStyle="light-content" />
      <ScrollView
        contentContainerStyle={[styles.dashboardContent, { paddingBottom: insets.bottom + 110 }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshingDashboard}
            onRefresh={() => {
              if (!isDelivery) return;
              setRefreshingDashboard(true);
              Promise.allSettled([
                deliveryApi.getProfile(),
                deliveryApi.getActiveOrder(),
                deliveryApi.getOffers(),
                deliveryApi.getKyc(),
              ])
                .then(([profileRes, activeRes, offersRes, kycRes]) => {
                  if (profileRes.status === 'fulfilled') {
                    setRiderProfile(profileRes.value);
                    setIsOnline(profileRes.value.isOnline);
                  }
                  if (activeRes.status === 'fulfilled') setActiveOrder(activeRes.value);
                  if (offersRes.status === 'fulfilled') {
                    setOffers(filterOffersWithinRadius(offersRes.value || [], OFFER_RADIUS_KM));
                  }
                  if (kycRes.status === 'fulfilled') setKyc(kycRes.value);
                })
                .finally(() => setRefreshingDashboard(false));
            }}
            colors={['#258B3E']}
            tintColor="#258B3E"
          />
        }
      >
        <Animated.View
          style={[
            styles.dashboardHeader,
            { paddingTop: insets.top + 20 },
            {
              opacity: headerAnim,
              transform: [
                {
                  translateY: headerAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [-36, 0],
                  }),
                },
              ],
            },
          ]}
        >
          <View style={styles.headerDecorationLarge} />
          <View style={styles.headerDecorationSmall} />
          <View style={styles.headerTopRow}>
            <View>
              <LocalizedText style={styles.headerEyebrow}>SMART MART • DELIVERY</LocalizedText>
              <LocalizedText style={styles.headerTitle}>Your delivery hub</LocalizedText>
            </View>
            <Animated.View
              style={[
                styles.heroIllustration,
                {
                  transform: [
                    {
                      translateY: heroFloat.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0, -7],
                      }),
                    },
                  ],
                },
              ]}
            >
              <Animated.View
                style={[
                  styles.heroOrbit,
                  {
                    transform: [
                      {
                        rotate: orbitSpin.interpolate({
                          inputRange: [0, 1],
                          outputRange: ['0deg', '360deg'],
                        }),
                      },
                    ],
                  },
                ]}
              />
              <View style={styles.heroRoute}>
                <View style={styles.routeDot} />
                <View style={styles.routeDash} />
                <View style={styles.routeDash} />
                <View style={styles.routeDotEnd}>
                  <Icon name="map-pin" size={11} color="#ffffff" />
                </View>
              </View>
              <View style={styles.heroAvatar}>
                <Icon name="truck" size={30} color="#258B3E" />
              </View>
              <Animated.View
                style={[
                  styles.heroSparkle,
                  { transform: [{ scale: onlinePulse }] },
                ]}
              >
                <Icon name="star" size={12} color="#f3bc4d" />
              </Animated.View>
            </Animated.View>
          </View>
          <LocalizedText style={styles.headerSubtitle}>
            Ready when you are. Let’s make today count.
          </LocalizedText>
          <View style={styles.headerFooter}>
            <View style={styles.todayBadge}>
              <Icon name="star" size={13} color="#f3bc4d" />
              <LocalizedText style={styles.todayBadgeText}>
                {`${(riderProfile?.rating ?? 5).toFixed(1)} • ${riderProfile?.completedCount ?? 0} TRIPS`}
              </LocalizedText>
            </View>
            <View style={styles.todayBadge}>
              <View
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: 4,
                  backgroundColor: isOnline ? '#b9ef5b' : 'rgba(255,255,255,0.45)',
                  marginRight: 6,
                }}
              />
              <LocalizedText style={styles.todayBadgeText}>
                {isOnline ? 'LIVE' : 'STANDBY'}
              </LocalizedText>
            </View>
          </View>
        </Animated.View>

        <Animated.View
          style={[
            styles.statusCard,
            isOnline && { borderWidth: 1, borderColor: 'rgba(37, 139, 62, 0.25)' },
            {
              opacity: statusAnim,
              transform: [
                {
                  translateY: statusAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [28, 0],
                  }),
                },
                {
                  scale: statusAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.96, 1],
                  }),
                },
              ],
            },
          ]}
        >
          <View style={{ position: 'relative', justifyContent: 'center', alignItems: 'center' }}>
            {isOnline && (
              <>
                <Animated.View
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    width: 48,
                    height: 48,
                    borderRadius: 24,
                    backgroundColor: 'rgba(37, 139, 62, 0.25)',
                    opacity: radarAnim.interpolate({ inputRange: [0, 1], outputRange: [0.75, 0] }),
                    transform: [{ scale: radarAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 1.65] }) }],
                  }}
                />
                <Animated.View
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    width: 48,
                    height: 48,
                    borderRadius: 24,
                    borderWidth: 1.5,
                    borderColor: 'rgba(37, 139, 62, 0.45)',
                    opacity: radarAnim2.interpolate({ inputRange: [0, 1], outputRange: [0.8, 0] }),
                    transform: [{ scale: radarAnim2.interpolate({ inputRange: [0, 1], outputRange: [1, 1.85] }) }],
                  }}
                />
              </>
            )}
            <Animated.View
              style={[
                styles.statusIconWrap,
                isOnline && styles.statusIconOnline,
                { transform: [{ scale: onlinePulse }] },
              ]}
            >
              {isOnline && <View style={styles.statusOnlineDot} />}
              <Icon
                name={isOnline ? 'radio' : 'power'}
                size={21}
                color={isOnline ? '#ffffff' : '#818b83'}
              />
            </Animated.View>
          </View>
          <View style={styles.statusCopy}>
            <LocalizedText style={styles.cardTitle}>
              {isOnline ? 'You’re online' : 'You’re offline'}
            </LocalizedText>
            <LocalizedText style={styles.cardSubtitle}>
              {isOnline
                ? 'You can receive delivery requests.'
                : 'Go online when you’re ready to work.'}
            </LocalizedText>
          </View>
          <Animated.View style={{ transform: [{ scale: toggleScale }] }}>
            <TouchableOpacity
              accessibilityRole="switch"
              accessibilityState={{ checked: isOnline }}
              onPress={() => {
                Animated.sequence([
                  Animated.spring(toggleScale, { toValue: 0.9, friction: 6, tension: 220, useNativeDriver: true }),
                  Animated.spring(toggleScale, { toValue: 1, friction: 4, tension: 160, useNativeDriver: true }),
                ]).start();
                handleToggleOnline();
              }}
              disabled={togglingOnline}
              style={[
                styles.statusButton,
                isOnline && styles.onlineButton,
                !isOnline && styles.statusButtonReady,
              ]}
              activeOpacity={0.8}
            >
              {!isOnline && <View style={styles.buttonStatusDot} />}
              <LocalizedText
                style={[
                  styles.statusButtonText,
                  isOnline ? styles.onlineButtonText : styles.readyButtonText,
                ]}
              >
                {isOnline ? 'Go offline' : 'Go online'}
              </LocalizedText>
            </TouchableOpacity>
          </Animated.View>
        </Animated.View>

        {isDelivery && kyc && kycStatusLower !== 'verified' && (
          <AnimatedCardEntrance index={1}>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => navigation.navigate('DeliveryVehicleDocumentsScreen')}
            style={{
              backgroundColor: kycStatusLower === 'rejected' ? '#fef2f2' : '#fffbeb',
              borderWidth: 1,
              borderColor: kycStatusLower === 'rejected' ? '#fecaca' : '#fde68a',
              borderRadius: 16,
              padding: 14,
              marginBottom: 14,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
            }}
          >
            <Icon
              name={kycStatusLower === 'rejected' ? 'alert-circle' : 'shield'}
              size={20}
              color={kycStatusLower === 'rejected' ? '#dc2626' : '#d97706'}
            />
            <View style={{ flex: 1 }}>
              <LocalizedText style={{ fontWeight: '700', fontSize: 13, color: '#1a1a1a' }}>
                {kycStatusLower === 'submitted'
                  ? 'Documents pending admin approval'
                  : kycStatusLower === 'rejected'
                    ? 'Documents rejected — action needed'
                    : 'Submit your documents to receive orders'}
              </LocalizedText>
              <LocalizedText style={{ fontSize: 12, color: '#4b5563', marginTop: 2 }}>
                {kycStatusLower === 'submitted'
                  ? 'Tap to view your submitted KYC details.'
                  : kyc?.rejectedReason || 'Tap to add Aadhaar, PAN, Driving Licence & Vehicle details.'}
              </LocalizedText>
            </View>
            <Icon name="chevron-right" size={18} color="#6b7280" />
          </TouchableOpacity>
          </AnimatedCardEntrance>
        )}

        <Animated.View
          style={{
            opacity: statsAnim,
            transform: [
              {
                translateY: statsAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [24, 0],
                }),
              },
            ],
          }}
        >
          <View style={styles.sectionHeadingRow}>
            <View>
              <LocalizedText style={styles.sectionTitle}>Today at a glance</LocalizedText>
              <LocalizedText style={styles.sectionHint}>Your delivery activity</LocalizedText>
            </View>
            <View style={styles.dateBadge}>
              <Icon name="calendar" size={13} color="#258B3E" />
              <LocalizedText style={styles.dateBadgeText}>Today</LocalizedText>
            </View>
          </View>

          <View style={styles.statsRow}>
            <AnimatedCardEntrance index={1} style={{ flex: 1 }}>
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => navigation.navigate('Deliveries')}
                style={[styles.statCard, styles.deliveryStatCard]}
              >
                <Animated.View
                  style={[
                    styles.statIcon,
                    styles.deliveryStatIcon,
                    {
                      transform: [
                        {
                          translateY: heroFloat.interpolate({
                            inputRange: [0, 1],
                            outputRange: [0, -3],
                          }),
                        },
                      ],
                    },
                  ]}
                >
                  <Icon name="package" size={19} color="#258B3E" />
                </Animated.View>
                <LocalizedText style={styles.statValue}>
                  {String(riderProfile?.today?.deliveries ?? 0)}
                </LocalizedText>
                <LocalizedText style={styles.statLabel}>Deliveries</LocalizedText>
                <LocalizedText style={styles.statFootnote}>today →</LocalizedText>
              </TouchableOpacity>
            </AnimatedCardEntrance>
            <AnimatedCardEntrance index={2} style={{ flex: 1 }}>
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => navigation.navigate('EarningsScreen')}
                style={[styles.statCard, styles.earningsStatCard]}
              >
                <Animated.View
                  style={[
                    styles.statIcon,
                    styles.earningsStatIcon,
                    {
                      transform: [
                        {
                          translateY: heroFloat.interpolate({
                            inputRange: [0, 1],
                            outputRange: [-3, 0],
                          }),
                        },
                      ],
                    },
                  ]}
                >
                  <Icon name="dollar-sign" size={19} color="#dc9b23" />
                </Animated.View>
              <LocalizedText style={styles.statValue}>
                {formatPaiseToRupees(riderProfile?.today?.earningsPaise ?? 0)}
              </LocalizedText>
              <LocalizedText style={styles.statLabel}>Earnings</LocalizedText>
              <LocalizedText style={styles.statFootnote}>earned today →</LocalizedText>
            </TouchableOpacity>
            </AnimatedCardEntrance>
          </View>
        </Animated.View>

        <Animated.View
          style={{
            opacity: activityAnim,
            transform: [
              {
                translateY: activityAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [24, 0],
                }),
              },
            ],
          }}
        >
          <View style={styles.sectionHeadingRow}>
            <View>
              <LocalizedText style={styles.sectionTitle}>Active delivery</LocalizedText>
              <LocalizedText style={styles.sectionHint}>
                {isDelivery && !activeOrder
                  ? offers.length > 0
                    ? 'New delivery offers waiting'
                    : 'No order assigned yet'
                  : 'Order assigned to your route'}
              </LocalizedText>
            </View>
            {activeOrder && (
              <View style={styles.nextDeliveryBadge}>
                <Animated.View
                  style={[
                    styles.orderStatusDot,
                    { transform: [{ scale: activityPulse }] },
                  ]}
                />
                <LocalizedText style={styles.nextDeliveryBadgeText}>IN PROGRESS</LocalizedText>
              </View>
            )}
          </View>
          {!activeOrder ? (
            offers.length > 0 ? (
              offers.map((offer, idx) => (
                <AnimatedCardEntrance key={offer.id} index={idx}>
                <View style={[styles.deliveryCard, { marginBottom: 12 }]}>
                  <View style={styles.deliveryCardTop}>
                    <View style={styles.orderIcon}>
                      <Icon name="bell" size={21} color="#258B3E" />
                    </View>
                    <View style={styles.orderDetails}>
                      <LocalizedText style={styles.orderId}>Offer #{offer.orderNo}</LocalizedText>
                      <LocalizedText style={styles.orderCustomer}>
                        {offer.itemCount} items · {offer.distanceKm != null ? `${offer.distanceKm.toFixed(1)} km` : 'Nearby'}
                      </LocalizedText>
                    </View>
                    <View style={styles.earningBadge}>
                      <LocalizedText style={styles.earningAmount}>
                        {formatPaiseToRupees(offer.payoutPaise)}
                      </LocalizedText>
                      <LocalizedText style={styles.earningCaption}>PAYOUT</LocalizedText>
                    </View>
                  </View>
                  <View style={styles.routeDivider} />
                  <View style={styles.routeLocations}>
                    <View style={styles.routeLocation}>
                      <LocalizedText style={styles.routeLabel}>PICK UP</LocalizedText>
                      <LocalizedText style={styles.routeAddress}>{offer.pickup?.address || offer.pickup?.label}</LocalizedText>
                    </View>
                    <View style={styles.routeLocation}>
                      <LocalizedText style={styles.routeLabel}>DROP OFF</LocalizedText>
                      <LocalizedText style={styles.routeAddress}>{offer.drop?.address || offer.drop?.label}</LocalizedText>
                    </View>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                    <TouchableOpacity
                      style={{ flex: 1, paddingVertical: 11, borderRadius: 12, borderWidth: 1, borderColor: '#d1d5db', alignItems: 'center' }}
                      disabled={answeringOfferId === offer.id}
                      onPress={() => handleRejectOffer(offer.id)}
                    >
                      <LocalizedText style={{ color: '#4b5563', fontWeight: '600' }}>Decline</LocalizedText>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={{ flex: 1, paddingVertical: 11, borderRadius: 12, backgroundColor: '#258B3E', alignItems: 'center' }}
                      disabled={answeringOfferId === offer.id}
                      onPress={() => handleAcceptOffer(offer.id)}
                    >
                      <LocalizedText style={{ color: '#ffffff', fontWeight: '700' }}>
                        {answeringOfferId === offer.id ? 'Accepting...' : 'Accept'}
                      </LocalizedText>
                    </TouchableOpacity>
                  </View>
                </View>
                </AnimatedCardEntrance>
              ))
            ) : (
              <View style={[styles.deliveryCard, { alignItems: 'center', paddingVertical: 28 }]}>
                <Animated.View
                  style={{
                    transform: [
                      {
                        translateY: heroFloat.interpolate({
                          inputRange: [0, 1],
                          outputRange: [0, -6],
                        }),
                      },
                    ],
                  }}
                >
                  <Icon name="package" size={32} color={isOnline ? '#258B3E' : '#9ca3af'} />
                </Animated.View>
                <LocalizedText style={[styles.orderId, { marginTop: 10 }]}>
                  No active delivery
                </LocalizedText>
                <LocalizedText style={[styles.orderCustomer, { textAlign: 'center', marginTop: 4 }]}>
                  {isOnline
                    ? 'You are online. New delivery requests will appear here.'
                    : 'Go online when you are ready to receive delivery requests.'}
                </LocalizedText>
              </View>
            )
          ) : (
          <View style={styles.deliveryCard}>
            <View style={styles.deliveryCardTop}>
              <View style={styles.orderIcon}>
                <Icon name="package" size={21} color="#258B3E" />
              </View>
              <View style={styles.orderDetails}>
                <LocalizedText style={styles.orderId}>
                  Order #{activeOrder?.orderNo ?? ACTIVE_DELIVERY.orderId}
                </LocalizedText>
                <LocalizedText style={styles.orderCustomer}>
                  {activeOrder?.customerName ?? ACTIVE_DELIVERY.customer}
                </LocalizedText>
              </View>
              <View style={styles.earningBadge}>
                <LocalizedText style={styles.earningAmount}>
                  {activeOrder?.payoutPaise !== undefined
                    ? formatPaiseToRupees(activeOrder.payoutPaise)
                    : ACTIVE_DELIVERY.earning}
                </LocalizedText>
                <LocalizedText style={styles.earningCaption}>EARNING</LocalizedText>
              </View>
            </View>

            <View style={styles.routeDivider} />
            <View style={styles.routeRow}>
              <View style={styles.routeTimeline}>
                <View style={styles.pickupDot} />
                <View style={styles.routeLine} />
                <View style={styles.dropoffDot}>
                  <Icon name="map-pin" size={9} color="#ffffff" />
                </View>
              </View>
              <View style={styles.routeLocations}>
                <View style={styles.routeLocation}>
                  <LocalizedText style={styles.routeLabel}>PICK UP</LocalizedText>
                  <LocalizedText style={styles.routeAddress}>
                    {activeOrder?.pickup?.address || activeOrder?.pickup?.label || ACTIVE_DELIVERY.pickup}
                  </LocalizedText>
                </View>
                <View style={styles.routeLocation}>
                  <LocalizedText style={styles.routeLabel}>DROP OFF</LocalizedText>
                  <LocalizedText style={styles.routeAddress}>
                    {activeOrder?.drop?.address || activeOrder?.drop?.label || ACTIVE_DELIVERY.dropoff}
                  </LocalizedText>
                </View>
              </View>
            </View>

            {activeOrder.status === 'assigned' && activeOrder.pickupCode ? (
              <View
                style={{
                  marginTop: 12,
                  paddingHorizontal: 12,
                  paddingVertical: 9,
                  borderRadius: 12,
                  backgroundColor: '#f0fdf4',
                  borderWidth: 1,
                  borderColor: '#bbf7d0',
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <View>
                  <LocalizedText style={{ fontSize: 10, fontFamily: 'Poppins-SemiBold', color: '#166534' }}>
                    {activeOrder.pickupHandover?.required ? 'STORE HANDOVER CODE REQUIRED' : 'PICKUP HANDOVER CODE'}
                  </LocalizedText>
                  <LocalizedText style={{ fontSize: 11, color: '#4b5563' }}>
                    Show this 4-digit code at store counter
                  </LocalizedText>
                </View>
                <LocalizedText style={{ fontSize: 19, fontFamily: 'Poppins-Bold', color: '#166534', letterSpacing: 3 }}>
                  {activeOrder.pickupCode}
                </LocalizedText>
              </View>
            ) : null}

            <View style={styles.deliveryCardFooter}>
              <View style={styles.deliveryMeta}>
                <Icon name="navigation" size={14} color="#258B3E" />
                <LocalizedText style={styles.deliveryMetaText}>
                  {activeOrder?.distanceKm != null ? `${activeOrder.distanceKm.toFixed(1)} km` : ACTIVE_DELIVERY.distance}
                </LocalizedText>
              </View>
              <View style={styles.metaDivider} />
              <View style={styles.deliveryMeta}>
                <Icon name="clock" size={14} color="#258B3E" />
                <LocalizedText style={styles.deliveryMetaText}>
                  {activeOrder?.etaMinutes != null ? `${activeOrder.etaMinutes} min` : ACTIVE_DELIVERY.eta} away
                </LocalizedText>
              </View>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() =>
                  navigation.navigate('DeliveryOrderDetailsScreen', {
                    order: activeOrder
                      ? {
                          orderId: activeOrder.orderNo,
                          backendOrderId: activeOrder.orderId,
                          rawStatus: activeOrder.status,
                          customer: activeOrder.customerName || 'Customer',
                          customerPhone: activeOrder.customerPhone,
                          pickup: activeOrder.pickup?.address || activeOrder.pickup?.label || 'Store',
                          dropoff: activeOrder.drop?.address || activeOrder.drop?.label || 'Customer address',
                          distance: activeOrder.distanceKm != null ? `${activeOrder.distanceKm.toFixed(1)} km` : '—',
                          eta: activeOrder.etaMinutes != null ? `${activeOrder.etaMinutes} min` : '—',
                          earning: formatPaiseToRupees(activeOrder.payoutPaise),
                          items: activeOrder.items,
                          codAmountPaise: activeOrder.payment?.codAmountPaise ?? 0,
                          pickupCode: activeOrder.pickupCode ?? null,
                          pickupHandover: activeOrder.pickupHandover,
                          status: 'Active',
                          time: 'In progress',
                        }
                      : { ...ACTIVE_DELIVERY, status: 'Active', time: 'In progress' },
                  })
                }
                style={styles.orderDetailsButton}
              >
                <LocalizedText style={styles.orderDetailsText}>View details</LocalizedText>
                <Icon name="arrow-right" size={12} color="#258B3E" />
              </TouchableOpacity>
            </View>
          </View>
          )}
        </Animated.View>
      </ScrollView>
    </View>
  );
};

const DeliveryOrderCard = ({
  order,
  index,
  onPress,
}: {
  order: DeliveryOrder;
  index: number;
  onPress: () => void;
}) => {
  const entrance = useRef(new Animated.Value(0)).current;
  const pressScale = useRef(new Animated.Value(1)).current;
  const isActive = order.status === 'Active';

  useEffect(() => {
    const animation = Animated.spring(entrance, {
      toValue: 1,
      delay: index * 90,
      friction: 8,
      tension: 55,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [entrance, index]);

  return (
    <Animated.View
      style={[
        {
          opacity: entrance,
          transform: [
            {
              translateY: entrance.interpolate({
                inputRange: [0, 1],
                outputRange: [20, 0],
              }),
            },
          ],
        },
      ]}
    >
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={`View order ${order.orderId}`}
        onPress={onPress}
        onPressIn={() =>
          Animated.spring(pressScale, {
            toValue: 0.985,
            useNativeDriver: true,
          }).start()
        }
        onPressOut={() =>
          Animated.spring(pressScale, {
            toValue: 1,
            friction: 5,
            tension: 80,
            useNativeDriver: true,
          }).start()
        }
        activeOpacity={0.82}
        style={[styles.listOrderCard, { transform: [{ scale: pressScale }] }]}
      >
      <View style={styles.listCardHeader}>
        <View style={styles.listOrderIcon}>
          <Icon name="package" size={18} color="#258B3E" />
        </View>
        <View style={styles.listOrderIdentity}>
          <LocalizedText style={styles.listOrderId}>Order #{order.orderId}</LocalizedText>
          <LocalizedText style={styles.listCustomer}>{order.customer}</LocalizedText>
        </View>
        <View
          style={[
            styles.listStatusBadge,
            isActive ? styles.activeStatusBadge : styles.completedStatusBadge,
          ]}
        >
          <View
            style={[
              styles.listStatusDot,
              isActive ? styles.activeStatusDot : styles.completedStatusDot,
            ]}
          />
          <LocalizedText
            style={[
              styles.listStatusText,
              isActive ? styles.activeStatusText : styles.completedStatusText,
            ]}
          >
            {order.status}
          </LocalizedText>
        </View>
      </View>

      <View style={styles.listRoute}>
        <View style={styles.listRouteMarkerColumn}>
          <View style={styles.listPickupMarker} />
          <View style={styles.listRouteLine} />
          <Icon name="map-pin" size={15} color="#e5a72f" />
        </View>
        <View style={styles.listRouteCopy}>
          <View style={styles.listRouteStop}>
            <LocalizedText style={styles.listRouteLabel}>PICK UP</LocalizedText>
            <LocalizedText style={styles.listRouteAddress}>{order.pickup}</LocalizedText>
          </View>
          <View style={styles.listRouteStop}>
            <LocalizedText style={styles.listRouteLabel}>DROP OFF</LocalizedText>
            <LocalizedText style={styles.listRouteAddress}>{order.dropoff}</LocalizedText>
          </View>
        </View>
      </View>

      <View style={styles.listCardFooter}>
        <View style={styles.listMetaGroup}>
          <View style={styles.deliveryMeta}>
            <Icon name="navigation" size={13} color="#7a857c" />
            <LocalizedText style={styles.listMetaText}>{order.distance}</LocalizedText>
          </View>
          <View style={styles.listMetaDivider} />
          <View style={styles.deliveryMeta}>
            <Icon name={isActive ? 'clock' : 'check-circle'} size={13} color="#7a857c" />
            <LocalizedText style={styles.listMetaText}>{order.time}</LocalizedText>
          </View>
        </View>
        <LocalizedText style={styles.listEarning}>{order.earning}</LocalizedText>
      </View>
      <View style={styles.listCardAction}>
        <LocalizedText style={styles.listViewDetails}>View details</LocalizedText>
        <Icon name="arrow-right" size={12} color="#258B3E" />
      </View>
      </TouchableOpacity>
    </Animated.View>
  );
};

const DeliveriesScreen = ({ navigation }: { navigation: any }) => {
  const insets = useSafeAreaInsets();
  const { isAuthenticated, user } = useAuth();
  const isDelivery = isAuthenticated && user?.role === 'delivery';
  const [filter, setFilter] = useState<DeliveryFilter>('All');
  const [orders, setOrders] = useState<DeliveryOrder[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(isDelivery);
  const [refreshingDeliveries, setRefreshingDeliveries] = useState(false);
  const { shouldFetchOnFocus: shouldFetchDeliveriesOnFocus, markFetched: markDeliveriesFetched } = useFocusCooldown();
  const [riderProfile, setRiderProfile] = useState<DeliveryRiderProfile | null>(null);

  const fetchDeliveries = React.useCallback(async () => {
    if (!isDelivery) {
      setOrders([]);
      setRiderProfile(null);
      return;
    }
    const [profileRes, activeRes, historyRes] = await Promise.allSettled([
      deliveryApi.getProfile(),
      deliveryApi.getActiveOrder(),
      deliveryApi.getHistory(1, 20),
    ]);
    if (profileRes.status === 'fulfilled') {
      setRiderProfile(profileRes.value);
    }
    const list: DeliveryOrder[] = [];
    if (activeRes.status === 'fulfilled' && activeRes.value) {
      const a = activeRes.value;
      list.push({
        orderId: a.orderNo,
        backendOrderId: a.orderId,
        rawStatus: a.status,
        customer: a.customerName || 'Customer',
        customerPhone: a.customerPhone,
        pickup: a.pickup?.address || a.pickup?.label || 'Store',
        dropoff: a.drop?.address || a.drop?.label || 'Customer address',
        distance: a.distanceKm != null ? `${a.distanceKm.toFixed(1)} km` : '—',
        eta: a.etaMinutes != null ? `${a.etaMinutes} min` : '—',
        earning: formatPaiseToRupees(a.payoutPaise),
        items: a.items,
        codAmountPaise: a.payment?.codAmountPaise ?? 0,
        status: 'Active',
        time: 'In progress',
      } as DeliveryOrder);
    }
    if (historyRes.status === 'fulfilled') {
      for (const h of historyRes.value.data || []) {
        list.push({
          orderId: h.orderNo,
          customer: `${h.city} (${h.pincode})`,
          pickup: 'Store pickup',
          dropoff: `${h.city} - ${h.pincode}`,
          distance: h.distanceKm != null ? `${h.distanceKm.toFixed(1)} km` : '—',
          eta: h.status === 'delivered' ? 'Delivered' : h.status,
          earning: formatPaiseToRupees(h.payoutPaise),
          status: 'Completed',
          time: h.deliveredAt ? new Date(h.deliveredAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Completed',
        });
      }
    }
    setOrders(list);
    setLoadingOrders(false);
    markDeliveriesFetched();
  }, [isDelivery, markDeliveriesFetched]);

  useEffect(() => {
    fetchDeliveries();
    const unsub = navigation?.addListener?.('focus', () => {
      if (shouldFetchDeliveriesOnFocus()) {
        fetchDeliveries();
      }
    });
    return () => {
      if (typeof unsub === 'function') unsub();
    };
  }, [fetchDeliveries, navigation, shouldFetchDeliveriesOnFocus]);

  const handleRefreshDeliveries = async () => {
    setRefreshingDeliveries(true);
    try {
      await fetchDeliveries();
    } finally {
      setRefreshingDeliveries(false);
    }
  };

  const completedCount = orders.filter((o) => o.status === 'Completed').length;
  const activeCount = orders.filter((o) => o.status === 'Active').length;
  const todayDeliveries = isDelivery
    ? (riderProfile?.today?.deliveries ?? 0)
    : orders.length;
  const todayEarnings = isDelivery
    ? formatPaiseToRupees(riderProfile?.today?.earningsPaise ?? 0)
    : '₹0';

  const visibleDeliveries =
    filter === 'All'
      ? orders
      : orders.filter((order) => order.status === filter);

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar barStyle="dark-content" />
      <ScrollView
        contentContainerStyle={[styles.deliveriesContent, { paddingBottom: insets.bottom + 110 }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshingDeliveries}
            onRefresh={handleRefreshDeliveries}
            colors={['#258B3E']}
            tintColor="#258B3E"
          />
        }
      >
        <View style={styles.deliveriesHeader}>
          <LocalizedText style={styles.eyebrow}>YOUR WORK</LocalizedText>
          <LocalizedText style={styles.heading}>Deliveries</LocalizedText>
          <LocalizedText style={styles.deliveriesSubtitle}>
            Keep track of your current and completed orders.
          </LocalizedText>
        </View>

        <View style={styles.deliveriesSummary}>
          <View style={styles.summaryIcon}>
            <Icon name="layers" size={19} color="#258B3E" />
          </View>
          <View style={styles.summaryCopy}>
            <LocalizedText style={styles.summaryTitle}>
              {todayDeliveries} {todayDeliveries === 1 ? 'delivery' : 'deliveries'} today
            </LocalizedText>
            <LocalizedText style={styles.summaryCaption}>
              {completedCount} completed · {activeCount} in progress
            </LocalizedText>
          </View>
          <LocalizedText style={styles.summaryEarnings}>{todayEarnings}</LocalizedText>
        </View>

        <View style={styles.filterRow}>
          {(['All', 'Active', 'Completed'] as const).map((option) => {
            const isSelected = filter === option;
            const count =
              option === 'All'
                ? orders.length
                : orders.filter((order) => order.status === option).length;

            return (
              <TouchableOpacity
                key={option}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                onPress={() => setFilter(option)}
                activeOpacity={0.8}
                style={[styles.filterChip, isSelected && styles.filterChipSelected]}
              >
                <LocalizedText style={[styles.filterText, isSelected && styles.filterTextSelected]}>
                  {option}
                </LocalizedText>
                <View style={[styles.filterCount, isSelected && styles.filterCountSelected]}>
                  <LocalizedText
                    style={[
                      styles.filterCountText,
                      isSelected && styles.filterCountTextSelected,
                    ]}
                  >
                    {count}
                  </LocalizedText>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.deliveryListHeading}>
          <LocalizedText style={styles.listSectionTitle}>
            {filter === 'All' ? 'All orders' : `${filter} orders`}
          </LocalizedText>
        </View>

        {loadingOrders && orders.length === 0 ? (
          <OrderListSkeleton count={4} />
        ) : visibleDeliveries.length === 0 ? (
          <View style={[styles.deliveryCard, { alignItems: 'center', paddingVertical: 32 }]}>
            <Icon name="package" size={32} color="#9ca3af" />
            <LocalizedText style={[styles.orderId, { marginTop: 10 }]}>
              No deliveries yet
            </LocalizedText>
            <LocalizedText style={[styles.orderCustomer, { textAlign: 'center', marginTop: 4 }]}>
              {filter === 'All'
                ? 'Your active and completed deliveries will appear here.'
                : `No ${filter.toLowerCase()} deliveries found.`}
            </LocalizedText>
          </View>
        ) : (
          visibleDeliveries.map((order, index) => (
            <AnimatedCardEntrance key={order.orderId} index={index}>
              <DeliveryOrderCard
                order={order}
                index={index}
                onPress={() => navigation.navigate('DeliveryOrderDetailsScreen', { order })}
              />
            </AnimatedCardEntrance>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

type DeliveryProfileOption = {
  id: string;
  title: string;
  subtitle: string;
  icon: React.ComponentProps<typeof Icon>['name'];
  color: string;
  route?: string;
};

const DELIVERY_PROFILE_OPTIONS: DeliveryProfileOption[] = [
  {
    id: 'deliveries',
    title: 'My deliveries',
    subtitle: 'View active and completed orders',
    icon: 'package',
    color: '#258B3E',
    route: 'Deliveries',
  },
  {
    id: 'earnings',
    title: 'Earnings & payouts',
    subtitle: 'Review your delivery earnings',
    icon: 'dollar-sign',
    color: '#d49a2a',
    route: 'EarningsScreen',
  },
  {
    id: 'vehicle',
    title: 'Vehicle & documents',
    subtitle: 'Manage your delivery details',
    icon: 'truck',
    color: '#4A90E2',
    route: 'DeliveryVehicleDocumentsScreen',
  },
  {
    id: 'notifications',
    title: 'Notifications',
    subtitle: 'Delivery updates and alerts',
    icon: 'bell',
    color: '#9B59B6',
    route: 'NotificationsScreen',
  },
  {
    id: 'help',
    title: 'Help & support',
    subtitle: 'Get help with a delivery',
    icon: 'help-circle',
    color: '#1ABC9C',
    route: 'HelpScreen',
  },
  {
    id: 'settings',
    title: 'Settings',
    subtitle: 'Preferences, privacy and security',
    icon: 'settings',
    color: '#7F8C8D',
    route: 'SettingsScreen',
  },
];

const DeliveryProfileScreen = ({ navigation }: { navigation: any }) => {
  const insets = useSafeAreaInsets();
  const { user, logout, refreshProfile, switchRole } = useAuth();
  const { showDialog, showToast } = useFeedback();
  const [showLogout, setShowLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [switchingRole, setSwitchingRole] = useState(false);
  const [refreshingProfile, setRefreshingProfile] = useState(false);
  const hasFetchedProfileRef = useRef(false);

  const handleRefreshProfile = async () => {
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
  const headerAnim = useRef(new Animated.Value(0)).current;
  const profileAnim = useRef(new Animated.Value(0)).current;
  const optionAnims = useRef(
    DELIVERY_PROFILE_OPTIONS.map(() => new Animated.Value(0)),
  ).current;
  const optionPressScales = useRef(
    DELIVERY_PROFILE_OPTIONS.map(() => new Animated.Value(1)),
  ).current;

  useEffect(() => {
    if (hasFetchedProfileRef.current) return;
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
  }, [refreshProfile, showToast]);

  useEffect(() => {
    const entrance = Animated.stagger(80, [
      Animated.timing(headerAnim, {
        toValue: 1,
        duration: 420,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(profileAnim, {
        toValue: 1,
        friction: 8,
        tension: 50,
        useNativeDriver: true,
      }),
    ]);
    entrance.start();

    const optionAnimations = optionAnims.map((anim, index) =>
      Animated.timing(anim, {
        toValue: 1,
        duration: 360,
        delay: 180 + index * 45,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    );
    Animated.stagger(35, optionAnimations).start();

    return () => {
      entrance.stop();
      optionAnimations.forEach((animation) => animation.stop());
    };
  }, [headerAnim, optionAnims, profileAnim]);

  const openProfileOption = (option: DeliveryProfileOption) => {
    if (option.route) {
      navigation.navigate(option.route);
    }
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      setShowLogout(false);
      navigation.getParent()?.reset({
        index: 0,
        routes: [{ name: 'LoginScreen' }],
      });
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar barStyle="dark-content" />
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
        contentContainerStyle={[styles.profileContent, { paddingBottom: insets.bottom + 110 }]}
      >
        <Animated.View
          style={[
            styles.profileHeader,
            {
              opacity: headerAnim,
              transform: [
                {
                  translateY: headerAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [-14, 0],
                  }),
                },
              ],
            },
          ]}
        >
          <LocalizedText style={styles.profileHeaderEyebrow}>DELIVERY PARTNER</LocalizedText>
          <LocalizedText style={styles.profileHeading}>My account</LocalizedText>
          <LocalizedText style={styles.profileHeaderSubtitle}>
            Your details, deliveries and preferences.
          </LocalizedText>
        </Animated.View>

        <Animated.View
          style={[
            styles.deliveryProfileCard,
            {
              opacity: profileAnim,
              transform: [
                {
                  translateY: profileAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [20, 0],
                  }),
                },
                {
                  scale: profileAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.97, 1],
                  }),
                },
              ],
            },
          ]}
        >
          <View style={styles.deliveryProfileAvatar}>
            <Icon name="user" size={30} color="#258B3E" />
          </View>
          <View style={styles.deliveryProfileCopy}>
            <LocalizedText style={styles.deliveryProfileName}>
              {user?.name || 'Delivery partner'}
            </LocalizedText>
            <LocalizedText style={styles.deliveryProfileDescription}>
              {user?.phone || user?.email || 'Manage your delivery account'}
            </LocalizedText>
            <View style={styles.partnerBadge}>
              <Icon name="check-circle" size={12} color="#258B3E" />
              <LocalizedText style={styles.partnerBadgeText}>PARTNER ACCOUNT</LocalizedText>
            </View>
          </View>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Edit profile"
            onPress={() => navigation.navigate('EditProfileScreen')}
            style={styles.profileEditButton}
          >
            <Icon name="edit-2" size={16} color="#258B3E" />
          </TouchableOpacity>
        </Animated.View>

        <TouchableOpacity
          accessibilityRole="button"
          disabled={switchingRole}
          onPress={async () => {
            if (switchingRole) return;
            setSwitchingRole(true);
            try {
              await switchRole('customer');
              (navigation.getParent() ?? navigation).reset({
                index: 0,
                routes: [{ name: 'MainNavigation' }],
              });
            } catch (error) {
              showDialog(
                'Cannot switch mode',
                getApiErrorMessage(
                  error,
                  'Complete or hand off your active delivery before switching to customer mode.',
                ),
              );
            } finally {
              setSwitchingRole(false);
            }
          }}
          activeOpacity={0.85}
          style={[styles.switchRoleButton, switchingRole && { opacity: 0.65 }]}
        >
          <View style={styles.switchRoleIcon}>
            <Icon name="shopping-bag" size={17} color="#258B3E" />
          </View>
          <View style={styles.switchRoleCopy}>
            <LocalizedText style={styles.switchRoleTitle}>
              {switchingRole ? 'Switching to customer...' : 'Switch to customer'}
            </LocalizedText>
            <LocalizedText style={styles.switchRoleSubtitle}>
              Open your grocery shopping space
            </LocalizedText>
          </View>
          <Icon name="arrow-right" size={17} color="#258B3E" />
        </TouchableOpacity>

        <View style={styles.profileOptionsHeading}>
          <LocalizedText style={styles.profileOptionsTitle}>Account options</LocalizedText>
          <LocalizedText style={styles.profileOptionsHint}>Manage your work profile</LocalizedText>
        </View>

        <View style={styles.profileOptionsList}>
          {DELIVERY_PROFILE_OPTIONS.map((item, index) => {
            const anim = optionAnims[index];
            return (
              <Animated.View
                key={item.id}
                style={{
                  opacity: anim,
                  transform: [
                    {
                      translateY: anim.interpolate({
                        inputRange: [0, 1],
                        outputRange: [16, 0],
                      }),
                    },
                  ],
                }}
              >
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => openProfileOption(item)}
                  onPressIn={() =>
                    Animated.spring(optionPressScales[index], {
                      toValue: 0.985,
                      useNativeDriver: true,
                    }).start()
                  }
                  onPressOut={() =>
                    Animated.spring(optionPressScales[index], {
                      toValue: 1,
                      friction: 5,
                      tension: 80,
                      useNativeDriver: true,
                    }).start()
                  }
                  activeOpacity={0.75}
                  style={[
                    styles.profileOption,
                    { transform: [{ scale: optionPressScales[index] }] },
                  ]}
                >
                  <View
                    style={[
                      styles.profileOptionIcon,
                      { backgroundColor: `${item.color}16` },
                    ]}
                  >
                    <Icon name={item.icon} size={19} color={item.color} />
                  </View>
                  <View style={styles.profileOptionCopy}>
                    <LocalizedText style={styles.profileOptionTitle}>{item.title}</LocalizedText>
                    <LocalizedText style={styles.profileOptionSubtitle}>{item.subtitle}</LocalizedText>
                  </View>
                  <Icon name="chevron-right" size={19} color="#bdc5be" />
                </TouchableOpacity>
              </Animated.View>
            );
          })}
        </View>

        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => setShowLogout(true)}
          style={styles.profileLogoutButton}
          activeOpacity={0.8}
        >
          <Icon name="log-out" size={18} color="#d64545" />
          <LocalizedText style={styles.profileLogoutText}>Log out</LocalizedText>
        </TouchableOpacity>
        <LocalizedText style={styles.profileVersion}>SmartMartKart Delivery · v1.0.0</LocalizedText>
      </ScrollView>
      <LogoutBottomSheet
        visible={showLogout}
        onClose={() => setShowLogout(false)}
        onConfirm={handleLogout}
        loading={loggingOut}
      />
    </SafeAreaView>
  );
};

const DeliveryNavigation = () => (
  <Tab.Navigator
    backBehavior="history"
    tabBar={renderDeliveryTabBar}
    screenOptions={{
      headerShown: false,
      animation: 'fade',
      transitionSpec: {
        animation: 'timing',
        config: { duration: 160 },
      },
    }}
  >
    <Tab.Screen name="Dashboard" component={DeliveryDashboard} />
    <Tab.Screen name="Deliveries" component={DeliveriesScreen} />
    <Tab.Screen name="Profile" component={DeliveryProfileScreen} />
  </Tab.Navigator>
);

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  dashboardContent: {
    paddingBottom: 28,
  },
  dashboardHeader: {
    backgroundColor: '#258B3E',
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
    minHeight: 228,
    overflow: 'hidden',
    paddingHorizontal: 24,
    paddingTop: 20,
    paddingBottom: 26,
  },
  headerDecorationLarge: {
    position: 'absolute',
    width: 235,
    height: 235,
    borderRadius: 118,
    right: -92,
    top: -105,
    backgroundColor: 'rgba(255,255,255,0.09)',
  },
  headerDecorationSmall: {
    position: 'absolute',
    width: 145,
    height: 145,
    borderRadius: 73,
    right: 54,
    bottom: -100,
    backgroundColor: 'rgba(255,255,255,0.07)',
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerEyebrow: {
    color: 'rgba(255,255,255,0.78)',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 10,
    letterSpacing: 1.1,
    marginBottom: 7,
  },
  headerTitle: {
    color: '#ffffff',
    fontFamily: 'Poppins-Bold',
    fontSize: 25,
  },
  heroIllustration: {
    alignItems: 'center',
    height: 94,
    justifyContent: 'center',
    marginRight: -4,
    width: 98,
  },
  heroOrbit: {
    position: 'absolute',
    width: 88,
    height: 88,
    borderRadius: 44,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(255,255,255,0.35)',
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  heroRoute: {
    position: 'absolute',
    bottom: 5,
    left: 3,
    right: 2,
    height: 25,
    borderRadius: 14,
    backgroundColor: 'rgba(15,105,39,0.28)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
  },
  routeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#ffffff',
  },
  routeDash: {
    width: 7,
    height: 2,
    borderRadius: 1,
    backgroundColor: 'rgba(255,255,255,0.72)',
  },
  routeDotEnd: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f3bc4d',
  },
  heroAvatar: {
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 32,
    height: 64,
    justifyContent: 'center',
    width: 64,
    shadowColor: '#1A632C',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 6,
  },
  heroSparkle: {
    position: 'absolute',
    top: 1,
    right: 4,
    alignItems: 'center',
    justifyContent: 'center',
    width: 23,
    height: 23,
    borderRadius: 12,
    backgroundColor: '#ffffff',
  },
  headerSubtitle: {
    color: 'rgba(255,255,255,0.88)',
    fontFamily: 'Poppins-Regular',
    fontSize: 12,
    marginTop: 7,
  },
  headerFooter: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 22,
  },
  todayBadge: {
    alignItems: 'center',
    backgroundColor: 'rgba(14,95,37,0.28)',
    borderRadius: 20,
    flexDirection: 'row',
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  todayBadgeText: {
    color: '#ffffff',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 9,
    letterSpacing: 0.6,
    marginLeft: 6,
  },
  shiftTime: {
    color: 'rgba(255,255,255,0.84)',
    fontFamily: 'Poppins-Medium',
    fontSize: 11,
  },
  statusIconWrap: {
    alignItems: 'center',
    backgroundColor: '#edf0ed',
    borderRadius: 24,
    height: 46,
    justifyContent: 'center',
    marginRight: 12,
    width: 46,
  },
  statusIconOnline: {
    backgroundColor: '#258B3E',
  },
  statusOnlineDot: {
    position: 'absolute',
    right: 0,
    top: 0,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#ffffff',
    backgroundColor: '#b9ef5b',
  },
  content: {
    flexGrow: 1,
    padding: 24,
  },
  deliveriesContent: {
    paddingBottom: 28,
  },
  deliveriesHeader: {
    backgroundColor: '#ffffff',
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
    paddingHorizontal: 22,
    paddingTop: 20,
    paddingBottom: 23,
  },
  deliveriesSubtitle: {
    color: '#7b857d',
    fontFamily: 'Poppins-Regular',
    fontSize: 12,
    lineHeight: 18,
    marginTop: 1,
  },
  deliveriesSummary: {
    alignItems: 'center',
    backgroundColor: '#eaf7ed',
    borderColor: '#EAF5ED',
    borderRadius: 17,
    borderWidth: 1,
    flexDirection: 'row',
    marginHorizontal: 18,
    marginTop: 16,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  summaryIcon: {
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 13,
    height: 40,
    justifyContent: 'center',
    marginRight: 11,
    width: 40,
  },
  summaryCopy: {
    flex: 1,
  },
  summaryTitle: {
    color: '#27402c',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 12,
  },
  summaryCaption: {
    color: '#6c8972',
    fontFamily: 'Poppins-Regular',
    fontSize: 10,
    marginTop: 2,
  },
  summaryEarnings: {
    color: '#258B3E',
    fontFamily: 'Poppins-Bold',
    fontSize: 14,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 9,
    marginHorizontal: 20,
    marginTop: 22,
    marginBottom: 20,
  },
  filterChip: {
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderColor: '#e7ece7',
    borderRadius: 13,
    borderWidth: 1,
    flexDirection: 'row',
    minHeight: 40,
    paddingHorizontal: 12,
  },
  filterChipSelected: {
    backgroundColor: '#258B3E',
    borderColor: '#258B3E',
  },
  filterText: {
    color: '#717a72',
    fontFamily: 'Poppins-Medium',
    fontSize: 11,
  },
  filterTextSelected: {
    color: '#ffffff',
    fontFamily: 'Poppins-SemiBold',
  },
  filterCount: {
    alignItems: 'center',
    backgroundColor: '#f0f3f0',
    borderRadius: 8,
    height: 19,
    justifyContent: 'center',
    marginLeft: 7,
    minWidth: 19,
    paddingHorizontal: 4,
  },
  filterCountSelected: {
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  filterCountText: {
    color: '#717a72',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 9,
  },
  filterCountTextSelected: {
    color: '#ffffff',
  },
  deliveryListHeading: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginHorizontal: 21,
    marginBottom: 12,
  },
  listSectionTitle: {
    color: '#202820',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 15,
  },
  listOrderCard: {
    backgroundColor: '#ffffff',
    borderColor: '#edf0ed',
    borderRadius: 18,
    borderWidth: 1,
    marginHorizontal: 18,
    marginBottom: 12,
    padding: 14,
    shadowColor: '#1A632C',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.045,
    shadowRadius: 8,
    elevation: 2,
  },
  listCardHeader: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  listOrderIcon: {
    alignItems: 'center',
    backgroundColor: '#EAF5ED',
    borderRadius: 12,
    height: 40,
    justifyContent: 'center',
    marginRight: 10,
    width: 40,
  },
  listOrderIdentity: {
    flex: 1,
  },
  listOrderId: {
    color: '#202820',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 12,
  },
  listCustomer: {
    color: '#818b83',
    fontFamily: 'Poppins-Regular',
    fontSize: 10,
    marginTop: 1,
  },
  listStatusBadge: {
    alignItems: 'center',
    borderRadius: 9,
    flexDirection: 'row',
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  activeStatusBadge: {
    backgroundColor: '#EAF5ED',
  },
  completedStatusBadge: {
    backgroundColor: '#f0f3f0',
  },
  listStatusDot: {
    borderRadius: 4,
    height: 6,
    marginRight: 5,
    width: 6,
  },
  activeStatusDot: {
    backgroundColor: '#258B3E',
  },
  completedStatusDot: {
    backgroundColor: '#8a938c',
  },
  listStatusText: {
    fontFamily: 'Poppins-SemiBold',
    fontSize: 9,
  },
  activeStatusText: {
    color: '#258B3E',
  },
  completedStatusText: {
    color: '#707971',
  },
  listRoute: {
    flexDirection: 'row',
    marginTop: 15,
    minHeight: 68,
  },
  listRouteMarkerColumn: {
    alignItems: 'center',
    marginLeft: 3,
    marginRight: 12,
    paddingTop: 3,
    width: 15,
  },
  listPickupMarker: {
    backgroundColor: '#258B3E',
    borderColor: '#dff3e4',
    borderRadius: 6,
    borderWidth: 3,
    height: 12,
    width: 12,
  },
  listRouteLine: {
    borderColor: '#EAF5ED',
    borderStyle: 'dashed',
    borderLeftWidth: 1,
    flex: 1,
    marginVertical: 2,
  },
  listRouteCopy: {
    flex: 1,
    justifyContent: 'space-between',
  },
  listRouteStop: {
    minHeight: 32,
  },
  listRouteLabel: {
    color: '#a0a7a1',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 8,
    letterSpacing: 0.7,
    marginBottom: 1,
  },
  listRouteAddress: {
    color: '#38423a',
    fontFamily: 'Poppins-Medium',
    fontSize: 10,
  },
  listCardFooter: {
    alignItems: 'center',
    borderTopColor: '#edf0ed',
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 11,
  },
  listMetaGroup: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  listMetaText: {
    color: '#747e76',
    fontFamily: 'Poppins-Medium',
    fontSize: 9,
    marginLeft: 4,
  },
  listMetaDivider: {
    backgroundColor: '#dfe5df',
    height: 14,
    marginHorizontal: 8,
    width: StyleSheet.hairlineWidth,
  },
  listEarning: {
    color: '#258B3E',
    fontFamily: 'Poppins-Bold',
    fontSize: 13,
  },
  listCardAction: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 8,
  },
  listViewDetails: {
    color: '#258B3E',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 9,
    marginRight: 4,
  },
  eyebrow: {
    color: '#258B3E',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 11,
    letterSpacing: 1.2,
    marginBottom: 6,
  },
  heading: {
    color: '#1a1a1a',
    fontFamily: 'Poppins-Bold',
    fontSize: 27,
    marginBottom: 6,
  },
  subtitle: {
    color: '#777777',
    fontFamily: 'Poppins-Regular',
    fontSize: 13,
    lineHeight: 20,
    marginBottom: 24,
  },
  statusCard: {
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 20,
    elevation: 7,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginHorizontal: 20,
    marginTop: -20,
    marginBottom: 26,
    padding: 15,
    shadowColor: '#1A632C',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.08,
    shadowRadius: 14,
  },
  statusCopy: {
    flex: 1,
    marginRight: 8,
  },
  cardTitle: {
    color: '#1a1a1a',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 15,
    marginBottom: 4,
  },
  cardSubtitle: {
    color: '#777777',
    fontFamily: 'Poppins-Regular',
    fontSize: 12,
    lineHeight: 18,
  },
  statusButton: {
    alignItems: 'center',
    backgroundColor: '#e8f7eb',
    borderRadius: 13,
    flexDirection: 'row',
    justifyContent: 'center',
    minHeight: 42,
    paddingHorizontal: 13,
  },
  statusButtonReady: {
    backgroundColor: '#258B3E',
    shadowColor: '#258B3E',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 6,
    elevation: 3,
  },
  onlineButton: {
    backgroundColor: '#f0f2f0',
  },
  statusButtonText: {
    color: '#258B3E',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 11,
  },
  onlineButtonText: {
    color: '#626b64',
  },
  readyButtonText: {
    color: '#ffffff',
  },
  buttonStatusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#ffffff',
    marginRight: 6,
  },
  sectionHeadingRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginHorizontal: 22,
    marginBottom: 13,
  },
  sectionTitle: {
    color: '#1a1a1a',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 16,
  },
  sectionHint: {
    color: '#8a938c',
    fontFamily: 'Poppins-Regular',
    fontSize: 11,
    marginTop: 1,
  },
  dateBadge: {
    alignItems: 'center',
    backgroundColor: '#eaf6ed',
    borderRadius: 12,
    flexDirection: 'row',
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  dateBadgeText: {
    color: '#258B3E',
    fontFamily: 'Poppins-Medium',
    fontSize: 10,
    marginLeft: 5,
  },
  nextDeliveryBadge: {
    alignItems: 'center',
    backgroundColor: '#EAF5ED',
    borderRadius: 10,
    flexDirection: 'row',
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  nextDeliveryBadgeText: {
    color: '#258B3E',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 9,
    letterSpacing: 0.4,
    marginLeft: 5,
  },
  orderStatusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#258B3E',
  },
  statsRow: {
    flexDirection: 'row',
    gap: 13,
    marginHorizontal: 20,
    marginBottom: 25,
  },
  statCard: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    elevation: 3,
    flex: 1,
    minHeight: 154,
    padding: 15,
    shadowColor: '#1A632C',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
  },
  deliveryStatCard: {
    borderBottomColor: '#258B3E',
    borderBottomWidth: 3,
  },
  earningsStatCard: {
    borderBottomColor: '#f0bd53',
    borderBottomWidth: 3,
  },
  statIcon: {
    alignItems: 'center',
    borderRadius: 13,
    height: 38,
    justifyContent: 'center',
    marginBottom: 9,
    width: 38,
  },
  deliveryStatIcon: {
    backgroundColor: '#e9f8ed',
  },
  earningsStatIcon: {
    backgroundColor: '#fff6e3',
  },
  statValue: {
    color: '#1a1a1a',
    fontFamily: 'Poppins-Bold',
    fontSize: 21,
  },
  statLabel: {
    color: '#4e5750',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 11,
  },
  statFootnote: {
    color: '#a0a7a1',
    fontFamily: 'Poppins-Regular',
    fontSize: 9,
    marginTop: 2,
  },
  deliveryCard: {
    backgroundColor: '#ffffff',
    borderRadius: 20,
    elevation: 3,
    marginHorizontal: 20,
    padding: 17,
    shadowColor: '#1A632C',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.05,
    shadowRadius: 9,
  },
  deliveryCardTop: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  orderIcon: {
    alignItems: 'center',
    backgroundColor: '#EAF5ED',
    borderRadius: 14,
    height: 46,
    justifyContent: 'center',
    marginRight: 11,
    width: 46,
  },
  orderDetails: {
    flex: 1,
  },
  orderId: {
    color: '#202820',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 13,
  },
  orderCustomer: {
    color: '#818b83',
    fontFamily: 'Poppins-Regular',
    fontSize: 11,
    marginTop: 2,
  },
  earningBadge: {
    alignItems: 'flex-end',
    backgroundColor: '#fff7e7',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  earningAmount: {
    color: '#a87512',
    fontFamily: 'Poppins-Bold',
    fontSize: 14,
  },
  earningCaption: {
    color: '#b08b49',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 8,
    letterSpacing: 0.6,
  },
  routeDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: '#e9eee9',
    marginVertical: 15,
  },
  routeRow: {
    flexDirection: 'row',
    minHeight: 86,
  },
  routeTimeline: {
    alignItems: 'center',
    marginRight: 13,
    paddingTop: 4,
    width: 15,
  },
  pickupDot: {
    backgroundColor: '#258B3E',
    borderColor: '#dff3e4',
    borderRadius: 6,
    borderWidth: 3,
    height: 12,
    width: 12,
  },
  routeLine: {
    borderColor: '#EAF5ED',
    borderStyle: 'dashed',
    borderLeftWidth: 1,
    flex: 1,
    marginVertical: 3,
  },
  dropoffDot: {
    alignItems: 'center',
    backgroundColor: '#f1b844',
    borderRadius: 9,
    height: 18,
    justifyContent: 'center',
    width: 18,
  },
  routeLocations: {
    flex: 1,
    justifyContent: 'space-between',
    paddingBottom: 1,
  },
  routeLocation: {
    minHeight: 36,
  },
  routeLabel: {
    color: '#a0a7a1',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 8,
    letterSpacing: 0.8,
    marginBottom: 2,
  },
  routeAddress: {
    color: '#38423a',
    fontFamily: 'Poppins-Medium',
    fontSize: 11,
  },
  deliveryCardFooter: {
    alignItems: 'center',
    borderTopColor: '#e9eee9',
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    marginTop: 13,
    paddingTop: 13,
  },
  deliveryMeta: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  deliveryMetaText: {
    color: '#68736a',
    fontFamily: 'Poppins-Medium',
    fontSize: 10,
    marginLeft: 5,
  },
  metaDivider: {
    backgroundColor: '#dfe5df',
    height: 16,
    marginHorizontal: 11,
    width: StyleSheet.hairlineWidth,
  },
  orderDetailsButton: {
    alignItems: 'center',
    flexDirection: 'row',
    marginLeft: 'auto',
    gap: 5,
    paddingVertical: 3,
  },
  orderDetailsText: {
    color: '#258B3E',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 10,
    letterSpacing: 0.4,
  },
  profileCard: {
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 16,
    flexDirection: 'row',
    marginTop: 16,
    padding: 18,
  },
  avatar: {
    alignItems: 'center',
    backgroundColor: '#e8f7eb',
    borderRadius: 28,
    height: 56,
    justifyContent: 'center',
    marginRight: 14,
    width: 56,
  },
  profileCopy: {
    flex: 1,
  },
  profileContent: {
    paddingBottom: 28,
  },
  profileHeader: {
    backgroundColor: '#ffffff',
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
    paddingHorizontal: 22,
    paddingTop: 20,
    paddingBottom: 22,
  },
  profileHeaderEyebrow: {
    color: '#258B3E',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 10,
    letterSpacing: 1.1,
    marginBottom: 5,
  },
  profileHeading: {
    color: '#1a1a1a',
    fontFamily: 'Poppins-Bold',
    fontSize: 25,
  },
  profileHeaderSubtitle: {
    color: '#7b857d',
    fontFamily: 'Poppins-Regular',
    fontSize: 12,
    marginTop: 2,
  },
  deliveryProfileCard: {
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderColor: '#edf0ed',
    borderRadius: 19,
    borderWidth: 1,
    flexDirection: 'row',
    marginHorizontal: 18,
    marginTop: 16,
    padding: 15,
    shadowColor: '#1A632C',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  deliveryProfileAvatar: {
    alignItems: 'center',
    backgroundColor: '#EAF5ED',
    borderRadius: 29,
    height: 58,
    justifyContent: 'center',
    marginRight: 12,
    width: 58,
  },
  deliveryProfileCopy: {
    flex: 1,
  },
  deliveryProfileName: {
    color: '#202820',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 14,
  },
  deliveryProfileDescription: {
    color: '#818b83',
    fontFamily: 'Poppins-Regular',
    fontSize: 10,
    marginTop: 1,
  },
  partnerBadge: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: '#EAF5ED',
    borderRadius: 8,
    flexDirection: 'row',
    marginTop: 7,
    paddingHorizontal: 7,
    paddingVertical: 4,
  },
  partnerBadgeText: {
    color: '#258B3E',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 7,
    letterSpacing: 0.4,
    marginLeft: 4,
  },
  profileEditButton: {
    alignItems: 'center',
    backgroundColor: '#f4f8f4',
    borderRadius: 12,
    height: 38,
    justifyContent: 'center',
    width: 38,
  },
  profileOptionsHeading: {
    marginHorizontal: 22,
    marginTop: 23,
    marginBottom: 12,
  },
  switchRoleButton: {
    alignItems: 'center',
    backgroundColor: '#f1faf3',
    borderColor: '#EAF5ED',
    borderRadius: 15,
    borderWidth: 1,
    flexDirection: 'row',
    marginHorizontal: 18,
    marginTop: 14,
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
  profileOptionsTitle: {
    color: '#202820',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 15,
  },
  profileOptionsHint: {
    color: '#8a938c',
    fontFamily: 'Poppins-Regular',
    fontSize: 10,
    marginTop: 2,
  },
  profileOptionsList: {
    backgroundColor: '#ffffff',
    borderColor: '#edf0ed',
    borderRadius: 18,
    borderWidth: 1,
    marginHorizontal: 18,
    overflow: 'hidden',
  },
  profileOption: {
    alignItems: 'center',
    flexDirection: 'row',
    minHeight: 74,
    paddingHorizontal: 13,
  },
  profileOptionIcon: {
    alignItems: 'center',
    borderRadius: 12,
    height: 42,
    justifyContent: 'center',
    marginRight: 11,
    width: 42,
  },
  profileOptionCopy: {
    flex: 1,
    paddingVertical: 10,
  },
  profileOptionTitle: {
    color: '#29322b',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 12,
  },
  profileOptionSubtitle: {
    color: '#89918a',
    fontFamily: 'Poppins-Regular',
    fontSize: 9,
    marginTop: 2,
  },
  profileLogoutButton: {
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderColor: '#f0dddd',
    borderRadius: 15,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    marginHorizontal: 18,
    marginTop: 18,
    minHeight: 50,
  },
  profileLogoutText: {
    color: '#d64545',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 13,
    marginLeft: 8,
  },
  profileVersion: {
    color: '#a3aaa4',
    fontFamily: 'Poppins-Regular',
    fontSize: 9,
    marginTop: 14,
    textAlign: 'center',
  },
  logoutButton: {
    alignItems: 'center',
    borderColor: '#f0dada',
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 20,
    minHeight: 52,
  },
  logoutText: {
    color: '#d64545',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 14,
    marginLeft: 8,
  },
  tabBar: {
    backgroundColor: '#ffffff',
    borderTopWidth: 0,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    elevation: 18,
    shadowColor: '#1A632C',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    height: Platform.OS === 'ios' ? 84 : 72,
    paddingBottom: Platform.OS === 'ios' ? 20 : 8,
    paddingTop: 8,
  },
  tabLabel: {
    fontFamily: 'Poppins-Medium',
    fontSize: 10,
  },
});

export default DeliveryNavigation;
