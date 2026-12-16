import React, { useRef, useEffect, useState, useCallback, useMemo } from 'react';
import LocalizedText from '../../../shared/i18n/LocalizedText';
import { View, StyleSheet, ScrollView, RefreshControl, StatusBar, Animated, Easing, Linking } from 'react-native';
import TouchableOpacity from '../../../shared/components/AnimatedTouchableOpacity';
import BackButton from '../../../shared/components/BackButton';
import Icon from '@react-native-vector-icons/feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../auth/context/AuthContext';
import { useFeedback } from '../../../shared/components/feedback/FeedbackProvider';
import { ApiError } from '../../../shared/api/apiClient';
import { ordersApi, formatOrderStatusLabel, TrackView } from '../services/ordersApi';
import { realtimeSocket } from '../../../shared/services/realtimeSocket';

interface TimelineStep {
  title: string;
  time: string;
  done: boolean;
  current?: boolean;
  icon: string;
}

const TIMELINE: TimelineStep[] = [
  { title: 'Order Placed', time: 'Pending', done: false, icon: 'check-circle' },
  { title: 'Order Confirmed', time: 'Pending', done: false, icon: 'check-circle' },
  { title: 'Preparing', time: 'Pending', done: false, icon: 'package' },
  { title: 'Out for Delivery', time: 'Pending', done: false, icon: 'truck' },
  { title: 'Delivered', time: 'Pending', done: false, icon: 'home' },
];

const STAGE_ORDER: { title: string; statuses: string[]; icon: string }[] = [
  { title: 'Order Placed', statuses: ['placed', 'pending'], icon: 'check-circle' },
  { title: 'Order Confirmed', statuses: ['accepted', 'confirmed'], icon: 'check-circle' },
  { title: 'Preparing', statuses: ['processing', 'packing', 'preparing', 'ready_for_pickup'], icon: 'package' },
  { title: 'Out for Delivery', statuses: ['assigned', 'picked_up', 'out_for_delivery'], icon: 'truck' },
  { title: 'Delivered', statuses: ['delivered'], icon: 'home' },
];

function formatStepTime(iso?: string): string {
  if (!iso) return 'Pending';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function buildTimelineFromTrack(track: TrackView | null): TimelineStep[] {
  if (!track) return TIMELINE;
  const rawStatus = (track.status || '').toLowerCase();
  const history = track.statusHistory || [];

  if (rawStatus === 'cancelled' || rawStatus === 'rejected') {
    const cancelMatch = history.find((h) => ['cancelled', 'rejected'].includes((h.to || '').toLowerCase()));
    return [
      {
        title: rawStatus === 'rejected' ? 'Order Rejected' : 'Order Cancelled',
        time: cancelMatch ? formatStepTime(cancelMatch.at) : 'Closed',
        done: true,
        current: false,
        icon: 'x-circle',
      },
    ];
  }

  let activeIdx = STAGE_ORDER.findIndex((s) => s.statuses.includes(rawStatus));
  if (activeIdx < 0) {
    activeIdx = 0;
  }

  return STAGE_ORDER.map((stage, idx) => {
    const match = history.find((h) => stage.statuses.includes((h.to || '').toLowerCase()));
    const isDone = idx <= activeIdx;
    const isCurrent = idx === activeIdx && rawStatus !== 'delivered';
    return {
      title: stage.title,
      time: match ? formatStepTime(match.at) : isDone ? 'Completed' : 'Pending',
      done: isDone,
      current: isCurrent,
      icon: stage.icon,
    };
  });
}

const TrackOrderScreen = ({ route, navigation }: any) => {
  const insets = useSafeAreaInsets();
  const { isAuthenticated, user } = useAuth();
  const { showToast } = useFeedback();
  const isCustomer = isAuthenticated && user?.role === 'customer';
  const order = route?.params?.order || { id: '' };
  const targetOrderId: string | undefined = order?.orderId || route?.params?.orderId;

  const [trackData, setTrackData] = useState<TrackView | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadTracking = useCallback(async () => {
    if (!isCustomer || !targetOrderId) {
      return;
    }
    try {
      const data = await ordersApi.trackOrder(targetOrderId);
      setTrackData(data);
    } catch (error) {
      const msg = error instanceof ApiError ? error.message : 'Unable to load tracking updates';
      showToast(msg, 'error');
    }
  }, [isCustomer, targetOrderId, showToast]);

  useEffect(() => {
    loadTracking();
  }, [loadTracking]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadTracking();
    } finally {
      setRefreshing(false);
    }
  }, [loadTracking]);

  const rawTrackStatus = (trackData?.status || order?.rawStatus || order?.status || '').toLowerCase();
  const isTerminalStatus = ['delivered', 'cancelled', 'rejected'].includes(rawTrackStatus);

  useEffect(() => {
    if (!isCustomer || !targetOrderId || isTerminalStatus) {
      return;
    }
    realtimeSocket.subscribeOrder(targetOrderId);
    const handleOrderEvent = (payload: any) => {
      if (payload?.orderId && payload.orderId !== targetOrderId) return;
      loadTracking();
    };
    const handleLocationEvent = (payload: any) => {
      if (payload?.orderId && payload.orderId !== targetOrderId) return;
      if (typeof payload?.lat === 'number' && typeof payload?.lng === 'number') {
        setTrackData((prev) =>
          prev
            ? {
                ...prev,
                rider: {
                  ...prev.rider,
                  location: { lat: payload.lat, lng: payload.lng },
                  lastSeenAt: new Date().toISOString(),
                },
              }
            : prev,
        );
      }
    };
    const unsubStatus = realtimeSocket.on('order.status_changed', handleOrderEvent);
    const unsubAccepted = realtimeSocket.on('order.accepted', handleOrderEvent);
    const unsubPayment = realtimeSocket.on('payment.updated', handleOrderEvent);
    const unsubLoc = realtimeSocket.on('delivery.location_updated', handleLocationEvent);

    const interval = setInterval(() => {
      loadTracking();
    }, 15000);
    return () => {
      clearInterval(interval);
      unsubStatus();
      unsubAccepted();
      unsubPayment();
      unsubLoc();
      realtimeSocket.unsubscribeOrder(targetOrderId);
    };
  }, [isCustomer, targetOrderId, isTerminalStatus, loadTracking]);

  const timeline = useMemo(() => buildTimelineFromTrack(trackData), [trackData]);
  const statusInfo = useMemo(
    () => formatOrderStatusLabel(trackData?.status || order?.rawStatus || order?.status || 'out_for_delivery'),
    [trackData?.status, order?.rawStatus, order?.status],
  );
  const etaText =
    rawTrackStatus === 'delivered'
      ? 'Delivered'
      : rawTrackStatus === 'cancelled' || rawTrackStatus === 'rejected'
        ? 'Order closed'
        : trackData?.eta?.text ||
          (trackData?.eta?.minutes
            ? `Arriving in ${trackData.eta.minutes} mins`
            : ['placed', 'pending'].includes(rawTrackStatus)
              ? 'Waiting for store confirmation'
              : ['confirmed', 'accepted', 'preparing', 'packing', 'ready_for_pickup'].includes(rawTrackStatus)
                ? 'Your order is being prepared'
                : ['assigned', 'picked_up', 'out_for_delivery'].includes(rawTrackStatus)
                  ? 'Delivery is in progress'
                  : 'Tracking information unavailable');

  // Animations
  const headerAnim = useRef(new Animated.Value(0)).current;
  const etaAnim = useRef(new Animated.Value(0)).current;
  const sectionAnim = useRef(new Animated.Value(0)).current;
  const deliveryAnim = useRef(new Animated.Value(0)).current;
  const stepAnims = useRef(TIMELINE.map(() => new Animated.Value(0))).current;
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const truckDrive = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const driveLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(truckDrive, {
          toValue: 1,
          duration: 900,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(truckDrive, {
          toValue: 0,
          duration: 900,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    driveLoop.start();
    return () => driveLoop.stop();
  }, [truckDrive]);

  useEffect(() => {
    // Entrance sequence
    Animated.stagger(80, [
      Animated.timing(headerAnim, {
        toValue: 1,
        duration: 380,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(etaAnim, {
        toValue: 1,
        friction: 7,
        tension: 50,
        useNativeDriver: true,
      }),
      Animated.timing(sectionAnim, {
        toValue: 1,
        duration: 400,
        useNativeDriver: true,
      }),
    ]).start();

    // Staggered timeline steps
    const stepAnimations = stepAnims.map((anim, index) =>
      Animated.timing(anim, {
        toValue: 1,
        duration: 420,
        delay: 280 + index * 90,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      })
    );
    Animated.stagger(50, stepAnimations).start();

    // Delivery card
    Animated.timing(deliveryAnim, {
      toValue: 1,
      duration: 400,
      delay: 700,
      useNativeDriver: true,
    }).start();

    // Pulse animation for current step
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.25,
          duration: 800,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 800,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );
    pulse.start();

    return () => pulse.stop();
  }, [deliveryAnim, etaAnim, headerAnim, pulseAnim, sectionAnim, stepAnims]);

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <StatusBar barStyle="dark-content"/>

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
        <LocalizedText style={styles.headerTitle}>Track Order</LocalizedText>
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
        {/* ETA Card */}
        <Animated.View
          style={[
            styles.etaCard,
            {
              opacity: etaAnim,
              transform: [
                {
                  translateY: etaAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [24, 0],
                  }),
                },
                {
                  scale: etaAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.94, 1],
                  }),
                },
              ],
            },
          ]}
        >
          <Animated.View
            style={[
              styles.etaIconWrapper,
              {
                transform: [
                  {
                    translateX: truckDrive.interpolate({
                      inputRange: [0, 1],
                      outputRange: [-3, 3],
                    }),
                  },
                  {
                    translateY: truckDrive.interpolate({
                      inputRange: [0, 0.5, 1],
                      outputRange: [0, -2, 0],
                    }),
                  },
                ],
              },
            ]}
          >
            <Icon name="truck" size={28} color="#258B3E" />
          </Animated.View>
          <LocalizedText style={styles.orderId}>{trackData?.orderNo || order.id}</LocalizedText>
          <LocalizedText style={styles.etaText}>{etaText}</LocalizedText>
          <View style={styles.etaBadge}>
            <Animated.View style={[styles.liveDot, { transform: [{ scale: pulseAnim }] }]} />
            <LocalizedText style={styles.etaBadgeText}>{statusInfo.label}</LocalizedText>
          </View>
          {trackData?.rider?.name ? (
            <LocalizedText style={{ marginTop: 8, fontSize: 12, color: '#6b7280' }}>
              Rider: {trackData.rider.name}{trackData.rider.phone ? ` (${trackData.rider.phone})` : ''}
            </LocalizedText>
          ) : null}
          {trackData?.rider?.location ? (
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => {
                const { lat, lng } = trackData.rider!.location!;
                void Linking.openURL(
                  `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
                ).catch(() => {});
              }}
              style={{ marginTop: 6, flexDirection: 'row', alignItems: 'center', gap: 5 }}
            >
              <Icon name="map-pin" size={12} color="#258B3E" />
              <LocalizedText style={{ fontSize: 11, color: '#258B3E', fontFamily: 'Poppins-SemiBold' }}>
                Live GPS: {trackData.rider.location.lat.toFixed(4)}, {trackData.rider.location.lng.toFixed(4)} · View Map
              </LocalizedText>
            </TouchableOpacity>
          ) : null}
          {trackData?.vendor?.name ? (
            <LocalizedText style={{ marginTop: 4, fontSize: 11, color: '#6b7280' }}>
              Store: {trackData.vendor.name}
            </LocalizedText>
          ) : null}
        </Animated.View>

        {/* Section Title */}
        <Animated.Text
          style={[
            styles.sectionTitle,
            {
              opacity: sectionAnim,
              transform: [
                {
                  translateY: sectionAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [12, 0],
                  }),
                },
              ],
            },
          ]}
        >
          Order Status
        </Animated.Text>

        {/* Timeline */}
        <View style={styles.timelineContainer}>
          {timeline.map((step, index) => {
            const anim = stepAnims[index];
            const isLast = index === timeline.length - 1;

            return (
              <Animated.View
                key={index}
                style={[
                  styles.timelineRow,
                  {
                    opacity: anim,
                    transform: [
                      {
                        translateX: anim.interpolate({
                          inputRange: [0, 1],
                          outputRange: [-20, 0],
                        }),
                      },
                    ],
                  },
                ]}
              >
                {/* Left: Dot + Line */}
                <View style={styles.timelineLeft}>
                  {step.current ? (
                    <Animated.View
                      style={[
                        styles.dotCurrentOuter,
                        { transform: [{ scale: pulseAnim }] },
                      ]}
                    >
                      <View style={styles.dotCurrentInner}>
                        <Icon name={step.icon as any} size={14} color="#ffffff" />
                      </View>
                    </Animated.View>
                  ) : (
                    <View
                      style={[
                        styles.dot,
                        step.done && styles.dotDone,
                        !step.done && styles.dotPending,
                      ]}
                    >
                      {step.done ? (
                        <Icon name="check" size={13} color="#ffffff" />
                      ) : (
                        <Icon name={step.icon as any} size={13} color="#c0c0c0" />
                      )}
                    </View>
                  )}

                  {!isLast && (
                    <View
                      style={[
                        styles.line,
                        step.done && styles.lineDone,
                      ]}
                    />
                  )}
                </View>

                {/* Content */}
                <View style={[styles.timelineContent, isLast && { paddingBottom: 0 }]}>
                  <LocalizedText
                    style={[
                      styles.stepTitle,
                      step.current && styles.stepTitleCurrent,
                      !step.done && !step.current && styles.stepTitlePending,
                    ]}
                  >
                    {step.title}
                  </LocalizedText>
                  <LocalizedText
                    style={[
                      styles.stepTime,
                      step.current && styles.stepTimeCurrent,
                    ]}
                  >
                    {step.time}
                  </LocalizedText>
                </View>
              </Animated.View>
            );
          })}
        </View>

        {/* Delivery Address */}
        <Animated.View
          style={[
            styles.deliveryCard,
            {
              opacity: deliveryAnim,
              transform: [
                {
                  translateY: deliveryAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [20, 0],
                  }),
                },
              ],
            },
          ]}
        >
          <View style={styles.deliveryIconWrapper}>
            <Icon name="map-pin" size={18} color="#258B3E" />
          </View>
          <View style={styles.deliveryInfo}>
            <LocalizedText style={styles.deliveryLabel}>Delivery Address</LocalizedText>
            <LocalizedText style={styles.deliveryText}>
              {order.address
                || (trackData?.drop
                  ? [trackData.drop.line1, trackData.drop.city, trackData.drop.pincode]
                      .filter(Boolean)
                      .join(', ')
                  : 'Address not available')}
            </LocalizedText>
          </View>
        </Animated.View>

        {/* Help Card */}
        <Animated.View
          style={[
            {
              opacity: deliveryAnim,
              transform: [
                {
                  translateY: deliveryAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [20, 0],
                  }),
                },
              ],
            },
          ]}
        >
          <TouchableOpacity
            style={styles.helpCard}
            activeOpacity={0.85}
            onPress={() =>
              navigation.navigate('LiveChatScreen', {
                orderId: targetOrderId,
                orderNo: trackData?.orderNo || order.id,
              })
            }
          >
            <Icon name="headphones" size={20} color="#258B3E" style={{ marginRight: 12 }} />
            <View style={{ flex: 1 }}>
              <LocalizedText style={styles.helpTitle}>Need Help?</LocalizedText>
              <LocalizedText style={styles.helpSubtitle}>Contact support regarding this order</LocalizedText>
            </View>
            <Icon name="chevron-right" size={20} color="#c0c0c0" />
          </TouchableOpacity>
        </Animated.View>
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
  },
  headerTitle: {
    fontSize: 18,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 20,
  },

  // ETA Card
  etaCard: {
    backgroundColor: '#ffffff',
    borderRadius: 24,
    paddingVertical: 28,
    paddingHorizontal: 20,
    alignItems: 'center',
    marginBottom: 28,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 4,
  },
  etaIconWrapper: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(85, 204, 112, 0.12)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  orderId: {
    fontSize: 15,
    fontFamily: 'Poppins-SemiBold',
    color: '#7a7a7a',
    marginBottom: 6,
  },
  etaText: {
    fontSize: 22,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
    marginBottom: 14,
  },
  etaBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(74, 144, 226, 0.12)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#4A90E2',
    marginRight: 8,
  },
  etaBadgeText: {
    fontSize: 13,
    fontFamily: 'Poppins-SemiBold',
    color: '#4A90E2',
  },

  sectionTitle: {
    fontSize: 16,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
    marginBottom: 20,
  },

  // Timeline
  timelineContainer: {
    backgroundColor: '#ffffff',
    borderRadius: 20,
    padding: 20,
    marginBottom: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  timelineRow: {
    flexDirection: 'row',
  },
  timelineLeft: {
    alignItems: 'center',
    width: 36,
  },
  dot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#e8e8e8',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 1,
  },
  dotDone: {
    backgroundColor: '#258B3E',
  },
  dotPending: {
    backgroundColor: '#f0f0f0',
    borderWidth: 1.5,
    borderColor: '#e0e0e0',
  },
  dotCurrentOuter: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(74, 144, 226, 0.2)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 1,
  },
  dotCurrentInner: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#4A90E2',
    justifyContent: 'center',
    alignItems: 'center',
  },
  line: {
    width: 2.5,
    flex: 1,
    backgroundColor: '#e8e8e8',
    minHeight: 36,
  },
  lineDone: {
    backgroundColor: '#258B3E',
  },
  timelineContent: {
    flex: 1,
    paddingLeft: 14,
    paddingBottom: 28,
    justifyContent: 'center',
  },
  stepTitle: {
    fontSize: 15,
    fontFamily: 'Poppins-SemiBold',
    color: '#1a1a1a',
  },
  stepTitleCurrent: {
    color: '#4A90E2',
  },
  stepTitlePending: {
    color: '#b0b0b0',
  },
  stepTime: {
    fontSize: 12,
    fontFamily: 'Poppins-Regular',
    color: '#9e9e9e',
    marginTop: 3,
  },
  stepTimeCurrent: {
    color: '#4A90E2',
    fontFamily: 'Poppins-Medium',
  },

  // Delivery Card
  deliveryCard: {
    flexDirection: 'row',
    alignItems: 'center',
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
  deliveryIconWrapper: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: 'rgba(85, 204, 112, 0.12)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14,
  },
  deliveryInfo: {
    flex: 1,
  },
  deliveryLabel: {
    fontSize: 13,
    fontFamily: 'Poppins-SemiBold',
    color: '#1a1a1a',
  },
  deliveryText: {
    fontSize: 13,
    fontFamily: 'Poppins-Regular',
    color: '#7a7a7a',
    marginTop: 2,
    lineHeight: 18,
  },

  // Help Card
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

export default TrackOrderScreen;