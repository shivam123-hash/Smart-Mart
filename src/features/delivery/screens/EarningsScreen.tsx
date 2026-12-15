import React, { useEffect, useRef, useState } from 'react';
import LocalizedText from '../../../shared/i18n/LocalizedText';
import { Animated, Easing, Modal, RefreshControl, ScrollView, StatusBar, StyleSheet, TouchableWithoutFeedback, View } from 'react-native';
import TouchableOpacity from '../../../shared/components/AnimatedTouchableOpacity';
import BackButton from '../../../shared/components/BackButton';
import Icon from '@react-native-vector-icons/feather';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../auth/context/AuthContext';
import { formatPaiseToRupees } from '../../home/services/homeApi';
import { getApiErrorMessage } from '../../../shared/api/apiClient';
import { useFeedback } from '../../../shared/components/feedback/FeedbackProvider';
import { deliveryApi, EarningsSummary, WalletSummary } from '../services/deliveryApi';

const WEEKLY_EARNINGS: { day: string; amount: number; label: string }[] = [];

type EarningBreakdownItem = {
  title: string;
  subtitle: string;
  amount: string;
  icon: React.ComponentProps<typeof Icon>['name'];
  color: string;
};

const EARNING_BREAKDOWN: EarningBreakdownItem[] = [];

type PeriodId = '7d' | '14d' | '30d';

const PERIOD_OPTIONS: { id: PeriodId; label: string; headerTitle: string; subtitle: string; days: number }[] = [
  { id: '7d', label: 'This week', headerTitle: 'Weekly overview', subtitle: 'Your earnings over the last 7 days', days: 7 },
  { id: '14d', label: 'Last 14 days', headerTitle: '14-day overview', subtitle: 'Your earnings over the last 14 days', days: 14 },
  { id: '30d', label: 'Last 30 days', headerTitle: '30-day overview', subtitle: 'Your earnings over the last 30 days', days: 30 },
];

function getDateRange(days: number): { from: string; to: string } {
  const end = new Date();
  const start = new Date(end);
  start.setDate(end.getDate() - Math.max(0, days - 1));
  return {
    from: start.toISOString().slice(0, 10),
    to: end.toISOString().slice(0, 10),
  };
}

const EarningsScreen = ({ navigation }: { navigation: any }) => {
  const { isAuthenticated, user } = useAuth();
  const { showToast } = useFeedback();
  const isDelivery = isAuthenticated && user?.role === 'delivery';
  const [selectedPeriod, setSelectedPeriod] = useState<PeriodId>('7d');
  const [showPeriodMenu, setShowPeriodMenu] = useState(false);
  const [earnings, setEarnings] = useState<EarningsSummary | null>(null);
  const [wallet, setWallet] = useState<WalletSummary | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  const activePeriod = PERIOD_OPTIONS.find((p) => p.id === selectedPeriod) ?? PERIOD_OPTIONS[0];

  useEffect(() => {
    if (!isDelivery) return;
    let active = true;
    const { from, to } = getDateRange(activePeriod.days);
    Promise.allSettled([
      deliveryApi.getEarnings(from, to),
      deliveryApi.getWalletSummary(),
    ]).then(([earningsRes, walletRes]) => {
      if (!active) return;
      if (earningsRes.status === 'fulfilled') setEarnings(earningsRes.value);
      if (walletRes.status === 'fulfilled') setWallet(walletRes.value);
      const failures = [earningsRes, walletRes].filter(
        (result) => result.status === 'rejected',
      );
      if (failures.length > 0) {
        const error = failures[0].status === 'rejected' ? failures[0].reason : undefined;
        showToast(
          getApiErrorMessage(error, 'Some earnings information could not be loaded.'),
          'error',
        );
      }
      setRefreshing(false);
    });
    return () => {
      active = false;
    };
  }, [activePeriod.days, isDelivery, reloadNonce, showToast]);

  const slicedDays = earnings?.byDay?.length
    ? earnings.byDay.slice(-activePeriod.days)
    : [];
  const maxDayPayout = Math.max(100, ...slicedDays.map((d) => d.payoutPaise));
  const weeklyBars = slicedDays.length
    ? slicedDays.map((d) => ({
        day: new Date(d.date).toLocaleDateString('en-US', { weekday: 'narrow' }) || d.date.slice(-2),
        amount: Math.round((d.payoutPaise / maxDayPayout) * 63),
        label: formatPaiseToRupees(d.payoutPaise),
      }))
    : WEEKLY_EARNINGS;

  const breakdownItems: EarningBreakdownItem[] = earnings
    ? [
        {
          title: 'Delivery earnings',
          subtitle: `${earnings.deliveries} completed deliveries`,
          amount: formatPaiseToRupees(earnings.payoutPaise),
          icon: 'package',
          color: '#258B3E',
        },
        {
          title: 'COD collected',
          subtitle: 'Cash collected from customers',
          amount: formatPaiseToRupees(earnings.codCollectedPaise),
          icon: 'dollar-sign',
          color: '#d49a2a',
        },
        {
          title: 'Wallet balance',
          subtitle: wallet?.lowBalance ? 'Low balance warning' : 'Available rider wallet',
          amount: formatPaiseToRupees(wallet?.balancePaise ?? 0),
          icon: 'credit-card',
          color: '#4A90E2',
        },
      ]
    : EARNING_BREAKDOWN;

  const headerAnim = useRef(new Animated.Value(0)).current;
  const balanceAnim = useRef(new Animated.Value(0)).current;
  const chartAnim = useRef(new Animated.Value(0)).current;
  const breakdownAnims = useRef(
    Array.from({ length: 5 }, () => new Animated.Value(0)),
  ).current;
  const barAnims = useRef(
    Array.from({ length: 7 }, () => new Animated.Value(0)),
  ).current;
  const heroFloat = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const floatLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(heroFloat, {
          toValue: 1,
          duration: 1400,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(heroFloat, {
          toValue: 0,
          duration: 1400,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    floatLoop.start();
    return () => floatLoop.stop();
  }, [heroFloat]);

  useEffect(() => {
    barAnims.forEach((anim) => anim.setValue(0));
    const bars = barAnims.map((anim, index) =>
      Animated.spring(anim, {
        toValue: 1,
        delay: index * 55,
        friction: 7,
        tension: 50,
        useNativeDriver: true,
      }),
    );
    Animated.stagger(35, bars).start();
    return () => bars.forEach((a) => a.stop());
  }, [barAnims, selectedPeriod, earnings?.payoutPaise]);

  useEffect(() => {
    const entrance = Animated.stagger(110, [
      Animated.timing(headerAnim, {
        toValue: 1,
        duration: 420,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(balanceAnim, {
        toValue: 1,
        friction: 8,
        tension: 50,
        useNativeDriver: true,
      }),
      Animated.timing(chartAnim, {
        toValue: 1,
        duration: 500,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    entrance.start();
    const rows = breakdownAnims.map((anim, index) =>
      Animated.timing(anim, {
        toValue: 1,
        duration: 360,
        delay: index * 70,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    );
    Animated.stagger(45, rows).start();
    const bars = barAnims.map((anim, index) =>
      Animated.spring(anim, {
        toValue: 1,
        delay: index * 65,
        friction: 7,
        tension: 45,
        useNativeDriver: true,
      }),
    );
    Animated.stagger(45, bars).start();

    return () => {
      entrance.stop();
      rows.forEach((animation) => animation.stop());
      bars.forEach((animation) => animation.stop());
    };
  }, [balanceAnim, barAnims, breakdownAnims, chartAnim, headerAnim]);

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              setReloadNonce((n) => n + 1);
            }}
            colors={['#258B3E']}
            tintColor="#258B3E"
          />
        }
      >
        <Animated.View
          style={[
            styles.header,
            {
              opacity: headerAnim,
              transform: [{
                translateY: headerAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [-14, 0],
                }),
              }],
            },
          ]}
        >
          <BackButton
            onPress={() => navigation.goBack()}
            style={{ marginRight: 12 }}
          />
          <View style={styles.headerCopy}>
            <LocalizedText style={styles.eyebrow}>YOUR MONEY</LocalizedText>
            <LocalizedText style={styles.title}>Earnings</LocalizedText>
          </View>
        </Animated.View>

        <Animated.View
          style={[
            styles.balanceCard,
            {
              opacity: balanceAnim,
              transform: [{
                translateY: balanceAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [24, 0],
                }),
              }],
            },
          ]}
        >
          <View style={styles.balanceDecorLarge} />
          <View style={styles.balanceDecorSmall} />
          <View style={styles.balanceTop}>
            <View>
              <LocalizedText style={styles.balanceCaption}>
                {selectedPeriod === '7d'
                  ? 'TOTAL EARNED THIS WEEK'
                  : selectedPeriod === '14d'
                    ? 'TOTAL EARNED (14 DAYS)'
                    : 'TOTAL EARNED (30 DAYS)'}
              </LocalizedText>
              <LocalizedText style={styles.balanceAmount}>
                {earnings ? formatPaiseToRupees(earnings.payoutPaise) : '₹0'}
              </LocalizedText>
            </View>
            <Animated.View
              style={[
                styles.balanceIcon,
                {
                  transform: [
                    {
                      translateY: heroFloat.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0, -4],
                      }),
                    },
                  ],
                },
              ]}
            >
              <Icon name="trending-up" size={21} color="#ffffff" />
            </Animated.View>
          </View>
          <View style={styles.balanceDivider} />
          <View style={styles.balanceBottom}>
            <View style={styles.balanceMetric}>
              <Icon name="package" size={14} color="rgba(255,255,255,0.8)" />
              <LocalizedText style={styles.balanceMetricText}>
                {earnings ? `${earnings.deliveries} deliveries` : '0 deliveries'}
              </LocalizedText>
            </View>
            <View style={styles.growthPill}>
              <Icon name="calendar" size={12} color="#ffffff" />
              <LocalizedText style={styles.growthText}>{activePeriod.label}</LocalizedText>
            </View>
          </View>
        </Animated.View>

        <Animated.View
          style={[
            styles.chartCard,
            {
              opacity: chartAnim,
              transform: [{
                translateY: chartAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [20, 0],
                }),
              }],
            },
          ]}
        >
          <View style={styles.sectionHeader}>
            <View>
              <LocalizedText style={styles.sectionTitle}>{activePeriod.headerTitle}</LocalizedText>
              <LocalizedText style={styles.sectionSubtitle}>{activePeriod.subtitle}</LocalizedText>
            </View>
            <TouchableOpacity
              accessibilityRole="button"
              activeOpacity={0.8}
              onPress={() => setShowPeriodMenu(true)}
              style={styles.chartPeriod}
            >
              <LocalizedText style={styles.chartPeriodText}>{activePeriod.label}</LocalizedText>
              <Icon name="chevron-down" size={13} color="#657168" />
            </TouchableOpacity>
          </View>
          <View style={styles.chart}>
            {weeklyBars.length === 0 ? (
              <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 24 }}>
                <LocalizedText style={{ color: '#8a948c', fontSize: 13 }}>
                  No earnings recorded for this period
                </LocalizedText>
              </View>
            ) : (
              weeklyBars.map((item, index) => {
                const barHeight = 42 + item.amount;
                const barAnim = barAnims[index] || barAnims[0];
                return (
                  <View key={`${item.day}-${index}`} style={styles.chartColumn}>
                    <View style={styles.barArea}>
                      <LocalizedText style={styles.barValue}>{item.label}</LocalizedText>
                      <Animated.View
                        style={[
                          styles.chartBar,
                          {
                            height: barHeight,
                            opacity: barAnim,
                            transform: [{
                              scaleY: barAnim.interpolate({
                                inputRange: [0, 1],
                                outputRange: [0.03, 1],
                              }),
                            }],
                          },
                          index === weeklyBars.length - 1 && styles.chartBarHighlight,
                        ]}
                      />
                    </View>
                    <LocalizedText style={[styles.chartDay, index === weeklyBars.length - 1 && styles.chartDayHighlight]}>
                      {item.day}
                    </LocalizedText>
                  </View>
                );
              })
            )}
          </View>
          <View style={styles.chartLegend}>
            <View style={styles.legendDot} />
            <LocalizedText style={styles.legendText}>Daily earnings</LocalizedText>
          </View>
        </Animated.View>

        <View style={styles.payoutCard}>
          <View style={styles.payoutIcon}>
            <Icon name="credit-card" size={19} color="#4A90E2" />
          </View>
          <View style={styles.payoutCopy}>
            <LocalizedText style={styles.payoutTitle}>Rider wallet</LocalizedText>
            <LocalizedText style={styles.payoutSubtitle}>
              {wallet?.lowBalance ? 'Low balance · Top up required' : 'Available balance'}
            </LocalizedText>
          </View>
          <LocalizedText style={styles.payoutAmount}>
            {wallet ? formatPaiseToRupees(wallet.balancePaise) : '₹0'}
          </LocalizedText>
        </View>

        <View style={styles.breakdownHeader}>
          <View>
            <LocalizedText style={styles.sectionTitle}>Earnings breakdown</LocalizedText>
            <LocalizedText style={styles.sectionSubtitle}>Where your money comes from</LocalizedText>
          </View>
          <LocalizedText style={styles.breakdownTotal}>
            {earnings ? `${formatPaiseToRupees(earnings.payoutPaise)} total` : '₹0'}
          </LocalizedText>
        </View>

        {breakdownItems.map((item, index) => {
          const anim = breakdownAnims[index] || breakdownAnims[0];
          return (
            <Animated.View
              key={item.title}
              style={{
                opacity: anim,
                transform: [{
                  translateY: anim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [16, 0],
                  }),
                }],
              }}
            >
              <View style={styles.breakdownRow}>
                <View style={[styles.breakdownIcon, { backgroundColor: `${item.color}16` }]}>
                  <Icon name={item.icon} size={17} color={item.color} />
                </View>
                <View style={styles.breakdownCopy}>
                  <LocalizedText style={styles.breakdownTitle}>{item.title}</LocalizedText>
                  <LocalizedText style={styles.breakdownSubtitle}>{item.subtitle}</LocalizedText>
                </View>
                <LocalizedText style={styles.breakdownAmount}>{item.amount}</LocalizedText>
              </View>
            </Animated.View>
          );
        })}

        <TouchableOpacity
          accessibilityRole="button"
          style={styles.historyButton}
          activeOpacity={0.8}
          onPress={() => navigation.navigate('PayoutHistoryScreen')}
        >
          <Icon name="clock" size={16} color="#258B3E" />
          <LocalizedText style={styles.historyButtonText}>View payout history</LocalizedText>
          <Icon name="arrow-right" size={15} color="#258B3E" />
        </TouchableOpacity>
      </ScrollView>

      <Modal
        transparent
        visible={showPeriodMenu}
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setShowPeriodMenu(false)}
      >
        <TouchableWithoutFeedback onPress={() => setShowPeriodMenu(false)}>
          <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', padding: 24 }}>
            <TouchableWithoutFeedback>
              <View style={{ backgroundColor: '#ffffff', borderRadius: 20, padding: 16 }}>
                <LocalizedText style={{ fontSize: 16, fontWeight: '700', color: '#1a1a1a', marginBottom: 10 }}>
                  Select period
                </LocalizedText>
                {PERIOD_OPTIONS.map((option) => {
                  const selected = option.id === selectedPeriod;
                  return (
                    <TouchableOpacity
                      key={option.id}
                      onPress={() => {
                        setSelectedPeriod(option.id);
                        setShowPeriodMenu(false);
                      }}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        paddingVertical: 12,
                        paddingHorizontal: 10,
                        borderRadius: 12,
                        backgroundColor: selected ? '#eef8f0' : 'transparent',
                      }}
                    >
                      <LocalizedText style={{ fontSize: 14, fontWeight: selected ? '700' : '500', color: selected ? '#258B3E' : '#1a1a1a' }}>
                        {option.label}
                      </LocalizedText>
                      {selected && <Icon name="check" size={16} color="#258B3E" />}
                    </TouchableOpacity>
                  );
                })}
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#ffffff' },
  content: { paddingHorizontal: 18, paddingBottom: 30 },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    paddingTop: 12,
    paddingBottom: 17,
  },
  backButton: {
    alignItems: 'center',
    backgroundColor: '#f3f7f3',
    borderRadius: 13,
    height: 42,
    justifyContent: 'center',
    width: 42,
  },
  headerCopy: { flex: 1, marginLeft: 12 },
  eyebrow: {
    color: '#258B3E',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 9,
    letterSpacing: 1,
  },
  title: { color: '#202820', fontFamily: 'Poppins-Bold', fontSize: 22 },
  balanceCard: {
    backgroundColor: '#258B3E',
    borderRadius: 22,
    marginBottom: 17,
    overflow: 'hidden',
    padding: 19,
  },
  balanceDecorLarge: {
    backgroundColor: 'rgba(255,255,255,0.09)',
    borderRadius: 90,
    height: 180,
    position: 'absolute',
    right: -55,
    top: -100,
    width: 180,
  },
  balanceDecorSmall: {
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 52,
    bottom: -40,
    height: 104,
    position: 'absolute',
    right: 65,
    width: 104,
  },
  balanceTop: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  balanceCaption: {
    color: 'rgba(255,255,255,0.78)',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 9,
    letterSpacing: 0.8,
  },
  balanceAmount: {
    color: '#ffffff',
    fontFamily: 'Poppins-Bold',
    fontSize: 34,
    marginTop: 3,
  },
  balanceIcon: {
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderRadius: 17,
    height: 46,
    justifyContent: 'center',
    width: 46,
  },
  balanceDivider: {
    backgroundColor: 'rgba(255,255,255,0.2)',
    height: StyleSheet.hairlineWidth,
    marginVertical: 15,
  },
  balanceBottom: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  balanceMetric: { alignItems: 'center', flexDirection: 'row' },
  balanceMetricText: {
    color: 'rgba(255,255,255,0.9)',
    fontFamily: 'Poppins-Medium',
    fontSize: 10,
    marginLeft: 6,
  },
  growthPill: {
    alignItems: 'center',
    backgroundColor: 'rgba(15,92,37,0.3)',
    borderRadius: 11,
    flexDirection: 'row',
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  growthText: {
    color: '#ffffff',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 9,
    marginLeft: 4,
  },
  chartCard: {
    backgroundColor: '#ffffff',
    borderColor: '#edf1ed',
    borderRadius: 19,
    borderWidth: 1,
    marginBottom: 14,
    padding: 15,
  },
  sectionHeader: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  sectionTitle: { color: '#202820', fontFamily: 'Poppins-SemiBold', fontSize: 14 },
  sectionSubtitle: { color: '#89918a', fontFamily: 'Poppins-Regular', fontSize: 9, marginTop: 2 },
  chartPeriod: {
    alignItems: 'center',
    backgroundColor: '#f4f7f4',
    borderRadius: 9,
    flexDirection: 'row',
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  chartPeriodText: { color: '#657168', fontFamily: 'Poppins-Medium', fontSize: 8, marginRight: 4 },
  chart: {
    alignItems: 'flex-end',
    flexDirection: 'row',
    height: 145,
    justifyContent: 'space-between',
    marginTop: 18,
    paddingHorizontal: 3,
  },
  chartColumn: { alignItems: 'center', flex: 1, height: '100%', justifyContent: 'flex-end' },
  barArea: { alignItems: 'center', flex: 1, justifyContent: 'flex-end', width: '100%' },
  barValue: { color: '#9aa39b', fontFamily: 'Poppins-Medium', fontSize: 8, marginBottom: 5 },
  chartBar: {
    backgroundColor: '#EAF5ED',
    borderTopLeftRadius: 6,
    borderTopRightRadius: 6,
    maxHeight: 105,
    minHeight: 20,
    width: 18,
  },
  chartBarHighlight: { backgroundColor: '#258B3E' },
  chartDay: { color: '#929b93', fontFamily: 'Poppins-Medium', fontSize: 9, marginTop: 7 },
  chartDayHighlight: { color: '#258B3E', fontFamily: 'Poppins-Bold' },
  chartLegend: { alignItems: 'center', flexDirection: 'row', marginTop: 12 },
  legendDot: { backgroundColor: '#258B3E', borderRadius: 4, height: 7, width: 7 },
  legendText: { color: '#778078', fontFamily: 'Poppins-Regular', fontSize: 9, marginLeft: 6 },
  payoutCard: {
    alignItems: 'center',
    backgroundColor: '#f4f8ff',
    borderColor: '#e1ebfb',
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: 'row',
    marginBottom: 22,
    padding: 13,
  },
  payoutIcon: {
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 12,
    height: 40,
    justifyContent: 'center',
    marginRight: 10,
    width: 40,
  },
  payoutCopy: { flex: 1 },
  payoutTitle: { color: '#293b55', fontFamily: 'Poppins-SemiBold', fontSize: 11 },
  payoutSubtitle: { color: '#8391a5', fontFamily: 'Poppins-Regular', fontSize: 8, marginTop: 2 },
  payoutAmount: { color: '#386eb6', fontFamily: 'Poppins-Bold', fontSize: 13 },
  breakdownHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  breakdownTotal: { color: '#258B3E', fontFamily: 'Poppins-SemiBold', fontSize: 9 },
  breakdownRow: {
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderBottomColor: '#edf0ed',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    minHeight: 66,
    paddingVertical: 8,
  },
  breakdownIcon: {
    alignItems: 'center',
    borderRadius: 12,
    height: 39,
    justifyContent: 'center',
    marginRight: 10,
    width: 39,
  },
  breakdownCopy: { flex: 1 },
  breakdownTitle: { color: '#303a32', fontFamily: 'Poppins-SemiBold', fontSize: 10 },
  breakdownSubtitle: { color: '#929a93', fontFamily: 'Poppins-Regular', fontSize: 8, marginTop: 2 },
  breakdownAmount: { color: '#303a32', fontFamily: 'Poppins-SemiBold', fontSize: 11 },
  historyButton: {
    alignItems: 'center',
    backgroundColor: '#f1faf3',
    borderColor: '#EAF5ED',
    borderRadius: 13,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 18,
    minHeight: 48,
  },
  historyButtonText: {
    color: '#258B3E',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 11,
    marginHorizontal: 8,
  },
});

export default EarningsScreen;
