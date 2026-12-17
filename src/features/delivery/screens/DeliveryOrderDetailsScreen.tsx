import React, { useEffect, useRef, useState } from 'react';
import LocalizedText from '../../../shared/i18n/LocalizedText';
import LocalizedTextInput from '../../../shared/i18n/LocalizedTextInput';
import { Animated, Easing, Image, KeyboardAvoidingView, Linking, Modal, Platform, RefreshControl, ScrollView, StatusBar, StyleSheet, View } from 'react-native';
import { launchImageLibrary } from 'react-native-image-picker';
import TouchableOpacity from '../../../shared/components/AnimatedTouchableOpacity';
import BackButton from '../../../shared/components/BackButton';
import Icon from '@react-native-vector-icons/feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalization } from '../../../shared/i18n/LocalizationProvider';
import { useFeedback } from '../../../shared/components/feedback/FeedbackProvider';
import { ApiError } from '../../../shared/api/apiClient';
import { deliveryApi } from '../services/deliveryApi';

interface DeliveryOrder {
  orderId: string;
  backendOrderId?: string;
  rawStatus?: string;
  customer: string;
  customerPhone?: string;
  pickup: string;
  dropoff: string;
  distance: string;
  eta: string;
  earning: string;
  items?: {
    name: string;
    qty: number;
    unit: string;
    image: string | null;
  }[];
  codAmountPaise?: number;
  pickupCode?: string | null;
  pickupHandover?: {
    required: boolean;
    verifiedAt: string | null;
  };
  status: 'Active' | 'Completed';
  time: string;
}

function stageFromRawStatus(rawStatus?: string, fallbackStatus?: 'Active' | 'Completed'): number {
  const s = (rawStatus || '').toLowerCase();
  if (s === 'delivered') return 3;
  if (s === 'out_for_delivery') return 2;
  if (s === 'picked_up') return 1;
  if (s === 'assigned') return 0;
  return fallbackStatus === 'Completed' ? 3 : 0;
}

const ORDER_STAGES = [
  {
    title: 'Order accepted',
    detail: 'This delivery is assigned to you.',
    icon: 'check',
  },
  {
    title: 'Picked up',
    detail: 'The order has been collected from the store.',
    icon: 'package',
  },
  {
    title: 'On the way',
    detail: 'You’re heading to the customer.',
    icon: 'navigation',
  },
  {
    title: 'Delivered',
    detail: 'The order has been delivered successfully.',
    icon: 'check-circle',
  },
] as const;

// Order items come from route.params.order.items when available.

const FAIL_REASONS = [
  'Customer unreachable',
  'Wrong or incomplete address',
  'Customer refused order',
  'Unsafe delivery area',
];

const DeliveryOrderDetailsScreen = ({
  navigation,
  route,
}: {
  navigation: any;
  route: { params?: { order?: DeliveryOrder } };
}) => {
  const insets = useSafeAreaInsets();
  const { t } = useLocalization();
  const { showDialog, showToast } = useFeedback();
  const order = route.params?.order;
  const [currentStage, setCurrentStage] = useState(
    stageFromRawStatus(order?.rawStatus, order?.status),
  );
  const [updatingStage, setUpdatingStage] = useState(false);
  const [showOtpModal, setShowOtpModal] = useState(false);
  const [showFailModal, setShowFailModal] = useState(false);
  const [selectedFailReason, setSelectedFailReason] = useState(FAIL_REASONS[0]);
  const [customFailReason, setCustomFailReason] = useState('');
  const [deliveryOtp, setDeliveryOtp] = useState('');
  const [proofPhoto, setProofPhoto] = useState<{ uri: string; type: string; fileSize: number } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [livePickupCode, setLivePickupCode] = useState<string | null>(order?.pickupCode ?? null);
  const [pickupHandoverRequired, setPickupHandoverRequired] = useState<boolean>(
    Boolean(order?.pickupHandover?.required),
  );
  const headerAnim = useRef(new Animated.Value(0)).current;
  const summaryAnim = useRef(new Animated.Value(0)).current;
  const routeAnim = useRef(new Animated.Value(0)).current;
  const actionAnim = useRef(new Animated.Value(0)).current;
  const stageAnim = useRef(ORDER_STAGES.map(() => new Animated.Value(0))).current;
  const progressAnim = useRef(new Animated.Value(0)).current;
  const currentStepPulse = useRef(new Animated.Value(1)).current;
  const actionScale = useRef(new Animated.Value(1)).current;
  const isCompleted = currentStage === ORDER_STAGES.length - 1;

  useEffect(() => {
    const entrance = Animated.stagger(90, [
      Animated.timing(headerAnim, {
        toValue: 1,
        duration: 420,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(summaryAnim, {
        toValue: 1,
        friction: 8,
        tension: 50,
        useNativeDriver: true,
      }),
      Animated.timing(routeAnim, {
        toValue: 1,
        duration: 440,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(actionAnim, {
        toValue: 1,
        duration: 380,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    entrance.start();

    return () => entrance.stop();
  }, [actionAnim, headerAnim, routeAnim, summaryAnim]);

  useEffect(() => {
    Animated.timing(progressAnim, {
      toValue: currentStage / (ORDER_STAGES.length - 1),
      duration: 550,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();

    stageAnim.forEach((anim, index) => {
      Animated.spring(anim, {
        toValue: index <= currentStage ? 1 : 0,
        friction: 8,
        tension: 55,
        useNativeDriver: true,
      }).start();
    });
  }, [currentStage, progressAnim, stageAnim]);

  useEffect(() => {
    if (isCompleted) {
      currentStepPulse.setValue(1);
      return;
    }

    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(currentStepPulse, {
          toValue: 1.12,
          duration: 750,
          useNativeDriver: true,
        }),
        Animated.timing(currentStepPulse, {
          toValue: 1,
          duration: 750,
          useNativeDriver: true,
        }),
      ]),
    );
    pulse.start();
    return () => pulse.stop();
  }, [currentStepPulse, isCompleted]);

  if (!order) {
    return (
      <View style={[styles.safeArea, { paddingTop: insets.top }]}>
        <StatusBar barStyle="dark-content" />
        <View style={styles.missingOrder}>
          <Icon name="alert-circle" size={36} color="#d49a2a" />
          <LocalizedText style={styles.missingTitle}>Order details unavailable</LocalizedText>
          <LocalizedText style={styles.missingCopy}>
            Go back to your deliveries and select an order to view its details.
          </LocalizedText>
          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => navigation.goBack()}
            style={styles.missingButton}
          >
            <LocalizedText style={styles.missingButtonText}>Back to deliveries</LocalizedText>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const advanceStage = async () => {
    if (currentStage >= ORDER_STAGES.length - 1 || updatingStage) {
      return;
    }
    const backendId = order?.backendOrderId;
    if (!backendId) {
      showDialog('Live order required', 'Accept a live delivery offer to update order status.');
      return;
    }

    if (currentStage === 2) {
      setDeliveryOtp('');
      setProofPhoto(null);
      setShowOtpModal(true);
      return;
    }

    setUpdatingStage(true);
    try {
      const updated =
        currentStage === 0
          ? await deliveryApi.markPickedUp(backendId)
          : await deliveryApi.markOutForDelivery(backendId);
      setCurrentStage(stageFromRawStatus(updated.status, 'Active'));
      setLivePickupCode(updated.pickupCode ?? null);
      setPickupHandoverRequired(Boolean(updated.pickupHandover?.required));
      showToast('Delivery status updated', 'success');
    } catch (error) {
      if (error instanceof ApiError && error.code === 'PICKUP_HANDOVER_REQUIRED') {
        showDialog(
          'Store Handover Required',
          livePickupCode
            ? `Show code ${livePickupCode} at the store counter. The store must confirm pickup handover before moving to Picked Up.`
            : 'The store must verify your 4-digit handover code before this order is marked picked up.',
        );
      } else {
        const msg = error instanceof ApiError ? error.message : 'Unable to update status';
        showDialog('Status update failed', msg);
      }
    } finally {
      setUpdatingStage(false);
    }
  };

  const pickProofPhoto = async () => {
    try {
      const result = await launchImageLibrary({
        mediaType: 'photo',
        quality: 0.8,
        selectionLimit: 1,
      });
      const asset = result.assets?.[0];
      if (!asset?.uri) return;
      setProofPhoto({
        uri: asset.uri,
        type: asset.type || 'image/jpeg',
        fileSize: asset.fileSize || 500_000,
      });
    } catch {
      showToast('Could not open photo library', 'error');
    }
  };

  const submitDeliveryOtp = async () => {
    const backendId = order?.backendOrderId;
    const trimmed = deliveryOtp.trim();
    if (!backendId || trimmed.length < 4 || updatingStage) {
      showToast('Enter the 4-digit customer OTP', 'info');
      return;
    }
    setUpdatingStage(true);
    try {
      let photoUrl: string | undefined;
      if (proofPhoto) {
        try {
          const presigned = await deliveryApi.presignProofPhoto(
            backendId,
            proofPhoto.type,
            proofPhoto.fileSize,
          );
          const blobResponse = await fetch(proofPhoto.uri);
          if (blobResponse.ok) {
            const putRes = await fetch(presigned.uploadUrl, {
              method: 'PUT',
              headers: { 'Content-Type': proofPhoto.type },
              body: await blobResponse.blob(),
            });
            if (putRes.ok) {
              photoUrl = presigned.publicUrl;
            }
          }
        } catch (uploadErr) {
          if (uploadErr instanceof ApiError && uploadErr.status === 503) {
            showToast('Proof photo storage unavailable; completing OTP delivery.', 'info');
          } else {
            throw uploadErr;
          }
        }
      }
      const updated = await deliveryApi.deliverOrder(backendId, trimmed, photoUrl);
      setShowOtpModal(false);
      setProofPhoto(null);
      setCurrentStage(stageFromRawStatus(updated.status, 'Completed'));
      showToast('Order marked as delivered!', 'success');
    } catch (error) {
      const msg = error instanceof ApiError ? error.message : 'Invalid OTP';
      showDialog('Verification failed', msg);
    } finally {
      setUpdatingStage(false);
    }
  };

  const handleFailDelivery = () => {
    const backendId = order?.backendOrderId;
    if (!backendId || updatingStage) return;
    setSelectedFailReason(FAIL_REASONS[0]);
    setCustomFailReason('');
    setShowFailModal(true);
  };

  const confirmFailDelivery = async () => {
    const backendId = order?.backendOrderId;
    const reasonText = customFailReason.trim() || selectedFailReason;
    if (!backendId || updatingStage || !reasonText) return;
    setUpdatingStage(true);
    try {
      await deliveryApi.failOrder(backendId, reasonText);
      setShowFailModal(false);
      showToast('Delivery marked as failed', 'info');
      navigation.goBack();
    } catch (error) {
      const msg = error instanceof ApiError ? error.message : 'Unable to mark failed';
      showDialog('Action failed', msg);
    } finally {
      setUpdatingStage(false);
    }
  };

  const openContactApp = async (url: string, appName: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      showDialog(
        `${appName} ${t('unavailable')}`,
        `${t('Couldn’t open')} ${appName.toLowerCase()} ${t('on this device')}.`,
      );
    }
  };

  const primaryAction =
    currentStage === 0
      ? 'Confirm pickup'
      : currentStage === 1
        ? 'Start delivery'
        : currentStage === 2
          ? 'Mark as delivered'
          : 'Delivery complete';
  const primaryIcon =
    currentStage === 0 ? 'package' : currentStage === 1 ? 'navigation' : 'check';

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const activeOrder = await deliveryApi.getActiveOrder();
      if (activeOrder && (!order?.backendOrderId || activeOrder.orderId === order.backendOrderId)) {
        const nextStage =
          activeOrder.status === 'delivered'
            ? 3
            : activeOrder.status === 'out_for_delivery'
              ? 2
              : activeOrder.status === 'picked_up'
                ? 1
                : 0;
        setCurrentStage(nextStage);
        setLivePickupCode(activeOrder.pickupCode ?? null);
        setPickupHandoverRequired(Boolean(activeOrder.pickupHandover?.required));
      }
    } catch {
      // Ignore refresh failure if order is already completed/inactive
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <View style={styles.safeArea}>
      <StatusBar barStyle="light-content" />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: Math.max(insets.bottom + 20, 26) }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={['#258B3E']}
            tintColor="#258B3E"
          />
        }
      >
        <Animated.View
          style={[
            styles.hero,
            { paddingTop: insets.top + 10 },
            {
              opacity: headerAnim,
              transform: [{
                translateY: headerAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [-20, 0],
                }),
              }],
            },
          ]}
        >
          <View style={styles.heroDecorationOne} />
          <View style={styles.heroDecorationTwo} />
          <BackButton
            variant="hero"
            accessibilityLabel="Go back to deliveries"
            onPress={() => navigation.goBack()}
            style={{ marginBottom: 14 }}
          />
          <View style={styles.heroLabelRow}>
            <LocalizedText style={styles.heroEyebrow}>DELIVERY DETAILS</LocalizedText>
          </View>
          <View style={styles.heroTitleRow}>
            <View>
              <LocalizedText style={styles.heroTitle}>Order #{order.orderId}</LocalizedText>
              <LocalizedText style={styles.heroSubtitle}>Assigned to your route</LocalizedText>
            </View>
            <View style={[styles.heroStatus, isCompleted && styles.heroStatusComplete]}>
              <View style={[styles.heroStatusDot, isCompleted && styles.heroStatusDotComplete]} />
              <LocalizedText style={styles.heroStatusText}>
                {isCompleted ? 'Completed' : 'Active'}
              </LocalizedText>
            </View>
          </View>
          <View style={styles.heroMeta}>
            <View style={styles.heroMetaItem}>
              <Icon name="navigation" size={14} color="rgba(255,255,255,0.85)" />
              <LocalizedText style={styles.heroMetaText}>{order.distance}</LocalizedText>
            </View>
            <View style={styles.heroMetaDivider} />
            <View style={styles.heroMetaItem}>
              <Icon name="clock" size={14} color="rgba(255,255,255,0.85)" />
              <LocalizedText style={styles.heroMetaText}>
                {isCompleted ? order.time : `${order.eta} estimated`}
              </LocalizedText>
            </View>
            <View style={styles.heroEarned}>
              <LocalizedText style={styles.heroEarnedLabel}>EARNING</LocalizedText>
              <LocalizedText style={styles.heroEarnedValue}>{order.earning}</LocalizedText>
            </View>
          </View>
        </Animated.View>

        <Animated.View
          style={[
            styles.progressCard,
            {
              opacity: summaryAnim,
              transform: [{
                translateY: summaryAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [20, 0],
                }),
              }],
            },
          ]}
        >
          <View style={styles.sectionHeading}>
            <View>
              <LocalizedText style={styles.sectionTitle}>Delivery progress</LocalizedText>
              <LocalizedText style={styles.sectionSubtitle}>
                {isCompleted ? 'Order delivered' : 'Update the status as you go'}
              </LocalizedText>
            </View>
            <LocalizedText style={styles.stageCount}>
              {currentStage + 1}/{ORDER_STAGES.length}
            </LocalizedText>
          </View>

          {currentStage === 0 && livePickupCode ? (
            <View
              style={{
                backgroundColor: '#f0fdf4',
                borderColor: '#bbf7d0',
                borderWidth: 1,
                borderRadius: 14,
                padding: 12,
                marginBottom: 14,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <View style={{ flex: 1, marginRight: 10 }}>
                <LocalizedText style={{ fontSize: 11, fontFamily: 'Poppins-SemiBold', color: '#166534' }}>
                  {pickupHandoverRequired ? 'STORE HANDOVER CODE REQUIRED' : 'PICKUP HANDOVER CODE'}
                </LocalizedText>
                <LocalizedText style={{ fontSize: 11, color: '#4b5563', marginTop: 2 }}>
                  {pickupHandoverRequired
                    ? 'Show this code at the store counter so they can release the order.'
                    : 'Share this code with the store counter if asked.'}
                </LocalizedText>
              </View>
              <LocalizedText style={{ fontSize: 22, fontFamily: 'Poppins-Bold', color: '#166534', letterSpacing: 3 }}>
                {livePickupCode}
              </LocalizedText>
            </View>
          ) : null}

          <View style={styles.progressTrack}>
            <Animated.View
              style={[
                styles.progressFill,
                {
                  width: progressAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: ['0%', '100%'],
                  }),
                },
              ]}
            />
          </View>

          <View style={styles.timeline}>
            {ORDER_STAGES.map((stage, index) => {
              const isReached = index <= currentStage;
              const stageValue = stageAnim[index];
              return (
                <Animated.View
                  key={stage.title}
                  style={[
                    styles.timelineRow,
                    {
                      opacity: stageValue.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0.58, 1],
                      }),
                      transform: [{
                        translateX: stageValue.interpolate({
                          inputRange: [0, 1],
                          outputRange: [-8, 0],
                        }),
                      }],
                    },
                  ]}
                >
                  <View style={styles.timelineMarkerColumn}>
                    <Animated.View
                      style={[
                        styles.timelineMarker,
                        isReached && styles.timelineMarkerReached,
                        {
                          transform: [{
                            scale: stageValue.interpolate({
                              inputRange: [0, 1],
                              outputRange: [0.86, 1],
                            }),
                          }],
                        },
                      ]}
                    >
                      <Icon
                        name={isReached ? 'check' : stage.icon}
                        size={13}
                        color={isReached ? '#ffffff' : '#a4ada5'}
                      />
                    </Animated.View>
                    {index < ORDER_STAGES.length - 1 && (
                      <View
                        style={[
                          styles.timelineLine,
                          index < currentStage && styles.timelineLineReached,
                        ]}
                      />
                    )}
                  </View>
                  <View style={styles.timelineCopy}>
                    <LocalizedText style={[styles.timelineTitle, isReached && styles.timelineTitleReached]}>
                      {stage.title}
                    </LocalizedText>
                    <LocalizedText style={styles.timelineDetail}>{stage.detail}</LocalizedText>
                  </View>
                  {index === currentStage && !isCompleted && (
                    <Animated.View
                      style={[
                        styles.currentStepBadge,
                        { transform: [{ scale: currentStepPulse }] },
                      ]}
                    >
                      <LocalizedText style={styles.currentStepText}>CURRENT</LocalizedText>
                    </Animated.View>
                  )}
                </Animated.View>
              );
            })}
          </View>
        </Animated.View>

        <Animated.View
          style={[
            styles.routeCard,
            {
              opacity: routeAnim,
              transform: [{
                translateY: routeAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [18, 0],
                }),
              }],
            },
          ]}
        >
          <View style={styles.sectionHeading}>
            <View>
              <LocalizedText style={styles.sectionTitle}>Route & customer</LocalizedText>
              <LocalizedText style={styles.sectionSubtitle}>Pickup and drop-off information</LocalizedText>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Open route in Google Maps"
              style={styles.routeIcon}
              activeOpacity={0.8}
              onPress={() =>
                openContactApp(
                  `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(order.pickup)}&destination=${encodeURIComponent(order.dropoff)}&travelmode=driving`,
                  'Google Maps',
                )
              }
            >
              <Icon name="map" size={17} color="#258B3E" />
            </TouchableOpacity>
          </View>
          <View style={styles.addressRow}>
            <View style={styles.addressMarkerColumn}>
              <View style={styles.pickupMarker} />
              <View style={styles.addressLine} />
              <View style={styles.dropoffMarker}>
                <Icon name="map-pin" size={10} color="#ffffff" />
              </View>
            </View>
            <View style={styles.addressCopy}>
              <View style={styles.addressBlock}>
                <LocalizedText style={styles.addressLabel}>PICKUP FROM</LocalizedText>
                <LocalizedText style={styles.addressTitle}>{order.pickup}</LocalizedText>
                <LocalizedText style={styles.addressNote}>Ready for collection</LocalizedText>
              </View>
              <View style={styles.addressBlock}>
                <LocalizedText style={styles.addressLabel}>DELIVER TO</LocalizedText>
                <LocalizedText style={styles.addressTitle}>{order.dropoff}</LocalizedText>
                <LocalizedText style={styles.addressNote}>Customer delivery address</LocalizedText>
              </View>
            </View>
          </View>
          <View style={styles.distanceBanner}>
            <Icon name="navigation" size={15} color="#258B3E" />
            <LocalizedText style={styles.distanceText}>{order.distance} total route</LocalizedText>
            <View style={styles.distanceBannerSpacer} />
            <Icon name="clock" size={14} color="#258B3E" />
            <LocalizedText style={styles.distanceText}>{order.eta}</LocalizedText>
          </View>
        </Animated.View>

        <Animated.View
          style={[
            styles.customerCard,
            {
              opacity: routeAnim,
              transform: [{
                translateY: routeAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [18, 0],
                }),
              }],
            },
          ]}
        >
          <View style={styles.sectionHeading}>
            <View>
              <LocalizedText style={styles.sectionTitle}>Customer</LocalizedText>
              <LocalizedText style={styles.sectionSubtitle}>Delivery contact</LocalizedText>
            </View>
            <View style={styles.customerAvatar}>
              <Icon name="user" size={18} color="#258B3E" />
            </View>
          </View>
          <View style={styles.customerInfo}>
            <View style={styles.customerIdentity}>
              <LocalizedText style={styles.customerName}>{order.customer}</LocalizedText>
              <LocalizedText style={styles.customerPhone}>
                {order.customerPhone || 'Phone unavailable'}
              </LocalizedText>
            </View>
            <View style={styles.contactButtons}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Call customer"
                style={styles.contactButton}
                activeOpacity={0.8}
                onPress={() => {
                  if (!order.customerPhone) {
                    showToast('Customer phone unavailable', 'info');
                    return;
                  }
                  openContactApp(`tel:${order.customerPhone}`, 'Phone app');
                }}
              >
                <Icon name="phone" size={15} color="#258B3E" />
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Message customer"
                style={styles.contactButton}
                activeOpacity={0.8}
                onPress={() => {
                  if (!order.customerPhone) {
                    showToast('Customer phone unavailable', 'info');
                    return;
                  }
                  openContactApp(`sms:${order.customerPhone}`, 'Messaging app');
                }}
              >
                <Icon name="message-circle" size={15} color="#258B3E" />
              </TouchableOpacity>
            </View>
          </View>
          {order.codAmountPaise ? (
            <View style={styles.instructionsBox}>
              <Icon name="info" size={14} color="#c08a26" />
              <LocalizedText style={styles.instructionsText}>
                {`Collect Cash on Delivery: ₹${(order.codAmountPaise / 100).toFixed(2)}`}
              </LocalizedText>
            </View>
          ) : null}
        </Animated.View>

        <Animated.View
          style={[
            styles.itemsCard,
            {
              opacity: routeAnim,
              transform: [{
                translateY: routeAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [18, 0],
                }),
              }],
            },
          ]}
        >
          <View style={styles.sectionHeading}>
            <View>
              <LocalizedText style={styles.sectionTitle}>Order information</LocalizedText>
              <LocalizedText style={styles.sectionSubtitle}>What you’re delivering</LocalizedText>
            </View>
            <View style={styles.itemsBadge}>
              <LocalizedText style={styles.itemsBadgeText}>
                {`${(order.items ?? []).reduce((sum, i) => sum + (i.qty || 1), 0)} ITEMS`}
              </LocalizedText>
            </View>
          </View>
          {(order.items ?? []).length === 0 ? (
            <View style={styles.itemRow}>
              <View style={styles.itemIcon}>
                <Icon name="shopping-bag" size={15} color="#258B3E" />
              </View>
              <View style={styles.itemCopy}>
                <LocalizedText style={styles.itemTitle}>Order items</LocalizedText>
                <LocalizedText style={styles.itemDescription}>
                  Itemized list is shown for active deliveries
                </LocalizedText>
              </View>
            </View>
          ) : (
            (order.items ?? []).map((item, index) => (
              <View key={`${item.name}-${index}`} style={[styles.itemRow, index > 0 && styles.itemRowBorder]}>
                <View style={styles.itemIcon}>
                  <Icon name="shopping-bag" size={15} color="#258B3E" />
                </View>
                <View style={styles.itemCopy}>
                  <LocalizedText style={styles.itemTitle}>{item.name}</LocalizedText>
                  <LocalizedText style={styles.itemDescription}>
                    {`${item.qty} × ${item.unit || 'unit'}`}
                  </LocalizedText>
                </View>
              </View>
            ))
          )}
          <View style={styles.earningRow}>
            <LocalizedText style={styles.earningRowLabel}>Your delivery earning</LocalizedText>
            <LocalizedText style={styles.earningRowAmount}>{order.earning}</LocalizedText>
          </View>
        </Animated.View>

        <Animated.View
          style={[
            styles.actionContainer,
            {
              opacity: actionAnim,
              transform: [{
                translateY: actionAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [16, 0],
                }),
              }],
            },
          ]}
        >
          <View style={styles.statusNote}>
            <Icon name="info" size={13} color="#74839a" />
            <LocalizedText style={styles.statusNoteText}>
              {order?.backendOrderId
                ? 'Live delivery updates are synced with SmartMartKart.'
                : 'Demo preview mode: sign in as a delivery partner to sync live.'}
            </LocalizedText>
          </View>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityState={{ disabled: isCompleted || updatingStage }}
            disabled={isCompleted || updatingStage}
            onPress={advanceStage}
            onPressIn={() =>
              Animated.spring(actionScale, {
                toValue: 0.975,
                useNativeDriver: true,
              }).start()
            }
            onPressOut={() =>
              Animated.spring(actionScale, {
                toValue: 1,
                friction: 5,
                tension: 80,
                useNativeDriver: true,
              }).start()
            }
            activeOpacity={0.85}
            style={[
              styles.primaryAction,
              isCompleted && styles.primaryActionComplete,
              { transform: [{ scale: actionScale }] },
            ]}
          >
            <Icon name={isCompleted ? 'check-circle' : primaryIcon} size={18} color="#ffffff" />
            <LocalizedText style={styles.primaryActionText}>{primaryAction}</LocalizedText>
            {!isCompleted && <Icon name="arrow-right" size={16} color="#ffffff" />}
          </TouchableOpacity>
          {order.backendOrderId && currentStage < ORDER_STAGES.length - 1 ? (
            <TouchableOpacity
              accessibilityRole="button"
              activeOpacity={0.8}
              onPress={handleFailDelivery}
              style={{ alignItems: 'center', paddingVertical: 12, marginTop: 4 }}
            >
              <LocalizedText style={{ color: '#dc2626', fontSize: 13, fontWeight: '600' }}>
                Report failed delivery
              </LocalizedText>
            </TouchableOpacity>
          ) : null}
        </Animated.View>
      </ScrollView>

      <Modal
        transparent
        visible={showOtpModal}
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setShowOtpModal(false)}
      >
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 24 }}>
          <View style={{ backgroundColor: '#ffffff', borderRadius: 20, padding: 20 }}>
            <LocalizedText style={{ fontSize: 17, fontWeight: '700', color: '#1a1a1a' }}>
              Customer Delivery OTP
            </LocalizedText>
            <LocalizedText style={{ fontSize: 13, color: '#6b7280', marginTop: 6 }}>
              Ask the customer for their 4 to 6-digit delivery OTP to complete this order.
            </LocalizedText>
            <LocalizedTextInput
              style={{
                borderWidth: 1,
                borderColor: '#d1d5db',
                borderRadius: 12,
                paddingHorizontal: 14,
                paddingVertical: 12,
                fontSize: 18,
                letterSpacing: 6,
                textAlign: 'center',
                marginTop: 16,
                color: '#1a1a1a',
              }}
              keyboardType="number-pad"
              maxLength={6}
              placeholder="0000"
              placeholderTextColor="#9ca3af"
              value={deliveryOtp}
              onChangeText={setDeliveryOtp}
            />
            <TouchableOpacity
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                marginTop: 12,
                paddingVertical: 10,
                paddingHorizontal: 12,
                borderRadius: 12,
                backgroundColor: '#f3f7f3',
                borderWidth: 1,
                borderColor: '#d7e7da',
              }}
              onPress={pickProofPhoto}
              activeOpacity={0.85}
            >
              <Icon name="camera" size={16} color="#258B3E" />
              <LocalizedText style={{ color: '#258B3E', fontSize: 12, fontWeight: '600' }}>
                {proofPhoto ? 'Change handover photo' : 'Attach handover photo (optional)'}
              </LocalizedText>
            </TouchableOpacity>
            {proofPhoto ? (
              <Image
                source={{ uri: proofPhoto.uri }}
                style={{ width: '100%', height: 90, borderRadius: 10, marginTop: 8 }}
                resizeMode="cover"
              />
            ) : null}
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
              <TouchableOpacity
                style={{
                  flex: 1,
                  paddingVertical: 12,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: '#d1d5db',
                  alignItems: 'center',
                }}
                onPress={() => setShowOtpModal(false)}
              >
                <LocalizedText style={{ color: '#4b5563', fontWeight: '600' }}>Cancel</LocalizedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={{
                  flex: 1,
                  paddingVertical: 12,
                  borderRadius: 12,
                  backgroundColor: '#258B3E',
                  alignItems: 'center',
                }}
                disabled={updatingStage}
                onPress={submitDeliveryOtp}
              >
                <LocalizedText style={{ color: '#ffffff', fontWeight: '700' }}>
                  {updatingStage ? 'Verifying...' : 'Confirm'}
                </LocalizedText>
              </TouchableOpacity>
            </View>
          </View>
        </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        transparent
        visible={showFailModal}
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setShowFailModal(false)}
      >
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 24 }}>
            <View style={{ backgroundColor: '#ffffff', borderRadius: 20, padding: 20 }}>
              <LocalizedText style={{ fontSize: 17, fontWeight: '700', color: '#1a1a1a' }}>
                Report Failed Delivery
              </LocalizedText>
              <LocalizedText style={{ fontSize: 13, color: '#6b7280', marginTop: 6, marginBottom: 12 }}>
                Select a reason or enter details below.
              </LocalizedText>
              {FAIL_REASONS.map((reason) => {
                const selected = selectedFailReason === reason && !customFailReason.trim();
                return (
                  <TouchableOpacity
                    key={reason}
                    onPress={() => {
                      setSelectedFailReason(reason);
                      setCustomFailReason('');
                    }}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      paddingVertical: 10,
                      paddingHorizontal: 12,
                      borderRadius: 10,
                      marginBottom: 6,
                      borderWidth: 1,
                      borderColor: selected ? '#258B3E' : '#e5e7eb',
                      backgroundColor: selected ? '#eef8f0' : '#ffffff',
                    }}
                  >
                    <Icon
                      name={selected ? 'check-circle' : 'circle'}
                      size={16}
                      color={selected ? '#258B3E' : '#9ca3af'}
                      style={{ marginRight: 8 }}
                    />
                    <LocalizedText style={{ fontSize: 13, color: '#1f2937' }}>{reason}</LocalizedText>
                  </TouchableOpacity>
                );
              })}
              <LocalizedTextInput
                style={{
                  borderWidth: 1,
                  borderColor: '#d1d5db',
                  borderRadius: 12,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  fontSize: 13,
                  marginTop: 6,
                  color: '#111827',
                }}
                placeholder="Or enter a custom reason..."
                placeholderTextColor="#9ca3af"
                value={customFailReason}
                onChangeText={setCustomFailReason}
              />
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
                <TouchableOpacity
                  style={{
                    flex: 1,
                    paddingVertical: 12,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: '#d1d5db',
                    alignItems: 'center',
                  }}
                  onPress={() => setShowFailModal(false)}
                >
                  <LocalizedText style={{ color: '#4b5563', fontWeight: '600' }}>Cancel</LocalizedText>
                </TouchableOpacity>
                <TouchableOpacity
                  style={{
                    flex: 1,
                    paddingVertical: 12,
                    borderRadius: 12,
                    backgroundColor: '#dc2626',
                    alignItems: 'center',
                  }}
                  disabled={updatingStage}
                  onPress={confirmFailDelivery}
                >
                  <LocalizedText style={{ color: '#ffffff', fontWeight: '700' }}>
                    {updatingStage ? 'Submitting...' : 'Submit'}
                  </LocalizedText>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#ffffff' },
  content: { paddingBottom: 26 },
  hero: {
    backgroundColor: '#258B3E',
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    overflow: 'hidden',
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 19,
  },
  heroDecorationOne: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 100,
    height: 200,
    position: 'absolute',
    right: -75,
    top: -112,
    width: 200,
  },
  heroDecorationTwo: {
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 65,
    bottom: -55,
    height: 130,
    position: 'absolute',
    right: 90,
    width: 130,
  },
  backButton: {
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderRadius: 12,
    height: 40,
    justifyContent: 'center',
    marginBottom: 16,
    width: 40,
  },
  heroLabelRow: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  heroEyebrow: {
    color: 'rgba(255,255,255,0.75)',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 9,
    letterSpacing: 1,
  },
  heroTitleRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  heroTitle: { color: '#ffffff', fontFamily: 'Poppins-Bold', fontSize: 22 },
  heroSubtitle: { color: 'rgba(255,255,255,0.75)', fontFamily: 'Poppins-Regular', fontSize: 10, marginTop: 1 },
  heroStatus: {
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.17)',
    borderRadius: 10,
    flexDirection: 'row',
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  heroStatusComplete: { backgroundColor: 'rgba(255,255,255,0.24)' },
  heroStatusDot: { backgroundColor: '#f4c64d', borderRadius: 4, height: 7, marginRight: 5, width: 7 },
  heroStatusDotComplete: { backgroundColor: '#b9ef5b' },
  heroStatusText: { color: '#ffffff', fontFamily: 'Poppins-SemiBold', fontSize: 9 },
  heroMeta: { alignItems: 'center', flexDirection: 'row', marginTop: 18 },
  heroMetaItem: { alignItems: 'center', flexDirection: 'row' },
  heroMetaText: { color: '#ffffff', fontFamily: 'Poppins-Medium', fontSize: 10, marginLeft: 5 },
  heroMetaDivider: { backgroundColor: 'rgba(255,255,255,0.3)', height: 15, marginHorizontal: 12, width: StyleSheet.hairlineWidth },
  heroEarned: { alignItems: 'flex-end', marginLeft: 'auto' },
  heroEarnedLabel: { color: 'rgba(255,255,255,0.72)', fontFamily: 'Poppins-SemiBold', fontSize: 8, letterSpacing: 0.6 },
  heroEarnedValue: { color: '#ffffff', fontFamily: 'Poppins-Bold', fontSize: 16 },
  progressCard: {
    backgroundColor: '#ffffff',
    borderColor: '#edf0ed',
    borderRadius: 19,
    borderWidth: 1,
    marginHorizontal: 16,
    marginTop: 15,
    padding: 15,
    shadowColor: '#1A632C',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  sectionHeading: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  sectionTitle: { color: '#202820', fontFamily: 'Poppins-SemiBold', fontSize: 13 },
  sectionSubtitle: { color: '#89918a', fontFamily: 'Poppins-Regular', fontSize: 9, marginTop: 2 },
  stageCount: { color: '#258B3E', fontFamily: 'Poppins-Bold', fontSize: 12 },
  progressTrack: { backgroundColor: '#eaf1eb', borderRadius: 3, height: 5, marginTop: 15, overflow: 'hidden' },
  progressFill: { backgroundColor: '#258B3E', borderRadius: 3, height: 5 },
  timeline: { marginTop: 17 },
  timelineRow: { alignItems: 'flex-start', flexDirection: 'row', minHeight: 57 },
  timelineMarkerColumn: { alignItems: 'center', marginRight: 11, width: 25 },
  timelineMarker: {
    alignItems: 'center',
    backgroundColor: '#f0f3f0',
    borderColor: '#e4e9e4',
    borderRadius: 13,
    borderWidth: 1,
    height: 26,
    justifyContent: 'center',
    width: 26,
  },
  timelineMarkerReached: { backgroundColor: '#258B3E', borderColor: '#258B3E' },
  timelineLine: { backgroundColor: '#e2e9e3', flex: 1, marginVertical: 3, width: 2 },
  timelineLineReached: { backgroundColor: '#85d194' },
  timelineCopy: { flex: 1, paddingTop: 2 },
  timelineTitle: { color: '#89918a', fontFamily: 'Poppins-Medium', fontSize: 10 },
  timelineTitleReached: { color: '#28372b', fontFamily: 'Poppins-SemiBold' },
  timelineDetail: { color: '#9ba39c', fontFamily: 'Poppins-Regular', fontSize: 8, marginTop: 2 },
  currentStepBadge: { backgroundColor: '#EAF5ED', borderRadius: 7, marginTop: 3, paddingHorizontal: 7, paddingVertical: 4 },
  currentStepText: { color: '#258B3E', fontFamily: 'Poppins-SemiBold', fontSize: 7, letterSpacing: 0.4 },
  routeCard: {
    backgroundColor: '#ffffff',
    borderColor: '#edf0ed',
    borderRadius: 19,
    borderWidth: 1,
    marginHorizontal: 16,
    marginTop: 13,
    padding: 15,
    shadowColor: '#1A632C',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  routeIcon: { alignItems: 'center', backgroundColor: '#EAF5ED', borderRadius: 11, height: 35, justifyContent: 'center', width: 35 },
  addressRow: { flexDirection: 'row', marginTop: 17, minHeight: 94 },
  addressMarkerColumn: { alignItems: 'center', marginLeft: 3, marginRight: 12, paddingTop: 3, width: 17 },
  pickupMarker: { backgroundColor: '#258B3E', borderColor: '#dff3e4', borderRadius: 7, borderWidth: 3, height: 14, width: 14 },
  addressLine: { borderColor: '#EAF5ED', borderStyle: 'dashed', borderLeftWidth: 1, flex: 1, marginVertical: 3 },
  dropoffMarker: { alignItems: 'center', backgroundColor: '#e5a72f', borderRadius: 9, height: 18, justifyContent: 'center', width: 18 },
  addressCopy: { flex: 1, justifyContent: 'space-between' },
  addressBlock: { minHeight: 43 },
  addressLabel: { color: '#9aa39b', fontFamily: 'Poppins-SemiBold', fontSize: 8, letterSpacing: 0.7 },
  addressTitle: { color: '#303a32', fontFamily: 'Poppins-SemiBold', fontSize: 10, marginTop: 2 },
  addressNote: { color: '#929a93', fontFamily: 'Poppins-Regular', fontSize: 8, marginTop: 1 },
  distanceBanner: { alignItems: 'center', backgroundColor: '#f1faf3', borderRadius: 11, flexDirection: 'row', marginTop: 12, paddingHorizontal: 11, paddingVertical: 10 },
  distanceText: { color: '#526b56', fontFamily: 'Poppins-Medium', fontSize: 9, marginLeft: 5 },
  distanceBannerSpacer: { flex: 1 },
  customerCard: {
    backgroundColor: '#ffffff',
    borderColor: '#edf0ed',
    borderRadius: 19,
    borderWidth: 1,
    marginHorizontal: 16,
    marginTop: 13,
    padding: 15,
    shadowColor: '#1A632C',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  customerAvatar: { alignItems: 'center', backgroundColor: '#EAF5ED', borderRadius: 11, height: 35, justifyContent: 'center', width: 35 },
  customerInfo: { alignItems: 'center', flexDirection: 'row', marginTop: 14 },
  customerIdentity: { flex: 1 },
  customerName: { color: '#303a32', fontFamily: 'Poppins-SemiBold', fontSize: 12 },
  customerPhone: { color: '#818b83', fontFamily: 'Poppins-Regular', fontSize: 9, marginTop: 2 },
  contactButtons: { flexDirection: 'row', gap: 8 },
  contactButton: { alignItems: 'center', backgroundColor: '#EAF5ED', borderRadius: 11, height: 36, justifyContent: 'center', width: 36 },
  instructionsBox: { alignItems: 'center', backgroundColor: '#fff8e9', borderRadius: 10, flexDirection: 'row', marginTop: 13, padding: 10 },
  instructionsText: { color: '#8e713a', flex: 1, fontFamily: 'Poppins-Medium', fontSize: 9, marginLeft: 7 },
  itemsCard: {
    backgroundColor: '#ffffff',
    borderColor: '#edf0ed',
    borderRadius: 19,
    borderWidth: 1,
    marginHorizontal: 16,
    marginTop: 13,
    paddingHorizontal: 15,
    paddingTop: 15,
    shadowColor: '#1A632C',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  itemsBadge: { backgroundColor: '#f0f3f0', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5 },
  itemsBadgeText: { color: '#747e76', fontFamily: 'Poppins-SemiBold', fontSize: 8, letterSpacing: 0.4 },
  itemRow: { alignItems: 'center', flexDirection: 'row', paddingVertical: 12 },
  itemRowBorder: { borderTopColor: '#edf0ed', borderTopWidth: StyleSheet.hairlineWidth },
  itemIcon: { alignItems: 'center', backgroundColor: '#EAF5ED', borderRadius: 10, height: 34, justifyContent: 'center', marginRight: 9, width: 34 },
  itemCopy: { flex: 1 },
  itemTitle: { color: '#303a32', fontFamily: 'Poppins-Medium', fontSize: 10 },
  itemDescription: { color: '#929a93', fontFamily: 'Poppins-Regular', fontSize: 8, marginTop: 2 },
  earningRow: { alignItems: 'center', borderTopColor: '#edf0ed', borderTopWidth: StyleSheet.hairlineWidth, flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 13 },
  earningRowLabel: { color: '#667168', fontFamily: 'Poppins-Medium', fontSize: 10 },
  earningRowAmount: { color: '#258B3E', fontFamily: 'Poppins-Bold', fontSize: 14 },
  actionContainer: { marginHorizontal: 16, marginTop: 14 },
  statusNote: { alignItems: 'center', flexDirection: 'row', justifyContent: 'center', marginBottom: 10 },
  statusNoteText: { color: '#8794a4', fontFamily: 'Poppins-Regular', fontSize: 8, marginLeft: 5 },
  primaryAction: { alignItems: 'center', backgroundColor: '#258B3E', borderRadius: 15, flexDirection: 'row', justifyContent: 'space-between', minHeight: 52, paddingHorizontal: 17, shadowColor: '#258B3E', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.22, shadowRadius: 8, elevation: 4 },
  primaryActionComplete: { backgroundColor: '#849188', shadowOpacity: 0, elevation: 0 },
  primaryActionText: { color: '#ffffff', flex: 1, fontFamily: 'Poppins-SemiBold', fontSize: 12, marginLeft: 9 },
  missingOrder: { alignItems: 'center', flex: 1, justifyContent: 'center', padding: 28 },
  missingTitle: { color: '#1A632C', fontFamily: 'Poppins-SemiBold', fontSize: 17, marginTop: 15 },
  missingCopy: { color: '#778078', fontFamily: 'Poppins-Regular', fontSize: 12, lineHeight: 19, marginTop: 7, textAlign: 'center' },
  missingButton: { backgroundColor: '#258B3E', borderRadius: 12, marginTop: 20, paddingHorizontal: 18, paddingVertical: 12 },
  missingButtonText: { color: '#ffffff', fontFamily: 'Poppins-SemiBold', fontSize: 11 },
});

export default DeliveryOrderDetailsScreen;
