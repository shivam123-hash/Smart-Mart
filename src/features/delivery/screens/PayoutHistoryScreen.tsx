import React, { useEffect, useRef, useState } from 'react';
import LocalizedText from '../../../shared/i18n/LocalizedText';
import LocalizedTextInput from '../../../shared/i18n/LocalizedTextInput';
import { Animated, Easing, KeyboardAvoidingView, Modal, Platform, RefreshControl, ScrollView, StatusBar, StyleSheet, View } from 'react-native';
import RazorpayCheckout from 'react-native-razorpay';
import TouchableOpacity from '../../../shared/components/AnimatedTouchableOpacity';
import BackButton from '../../../shared/components/BackButton';
import Icon from '@react-native-vector-icons/feather';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../auth/context/AuthContext';
import { formatPaiseToRupees } from '../../home/services/homeApi';
import { getApiErrorMessage } from '../../../shared/api/apiClient';
import { useFeedback } from '../../../shared/components/feedback/FeedbackProvider';
import { deliveryApi, WalletSummary } from '../services/deliveryApi';

const PAYOUTS: {
  id: string;
  date: string;
  amount: string;
  status: string;
  method: string;
}[] = [];

const PayoutHistoryScreen = ({ navigation }: { navigation: any }) => {
  const { isAuthenticated, user } = useAuth();
  const { showToast } = useFeedback();
  const isDelivery = isAuthenticated && user?.role === 'delivery';
  const [wallet, setWallet] = useState<WalletSummary | null>(null);
  const [payouts, setPayouts] = useState(PAYOUTS);

  const [refreshing, setRefreshing] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [showTopupModal, setShowTopupModal] = useState(false);
  const [topupRupees, setTopupRupees] = useState('250');
  const [toppingUp, setToppingUp] = useState(false);

  const handleWalletTopup = async () => {
    const numericRupees = Number(topupRupees.trim());
    if (!Number.isFinite(numericRupees) || numericRupees < 10 || numericRupees > 10000) {
      showToast('Enter an amount between ₹10 and ₹10,000.', 'info');
      return;
    }
    const amountPaise = Math.round(numericRupees * 100);
    setToppingUp(true);
    try {
      const topup = await deliveryApi.createWalletTopup(amountPaise);
      if (!topup.gatewayOrder) {
        showToast('Online top-up gateway is not configured on the server yet.', 'info');
        setShowTopupModal(false);
        return;
      }
      const payment = await RazorpayCheckout.open({
        key: topup.gatewayOrder.keyId,
        amount: String(topup.gatewayOrder.amount),
        currency: topup.gatewayOrder.currency,
        name: 'SmartMartKart',
        description: 'Rider Wallet Top-up',
        order_id: topup.gatewayOrder.providerOrderId,
        prefill: {
          name: user?.name || '',
          contact: user?.phone || '',
          email: user?.email || '',
        },
        theme: { color: '#258B3E' },
      });
      await deliveryApi.verifyWalletTopup(topup.topupId, {
        providerOrderId: payment.razorpay_order_id || topup.gatewayOrder.providerOrderId,
        providerPaymentId: payment.razorpay_payment_id,
        signature: payment.razorpay_signature || '',
      });
      showToast('Wallet topped up successfully!', 'success');
      setShowTopupModal(false);
      setReloadNonce((n) => n + 1);
    } catch (error) {
      showToast(getApiErrorMessage(error, 'Wallet top-up could not be completed.'), 'error');
    } finally {
      setToppingUp(false);
    }
  };

  useEffect(() => {
    if (!isDelivery) return;
    let active = true;
    Promise.allSettled([
      deliveryApi.getWalletSummary(),
      deliveryApi.getWalletTransactions(1, 20),
    ]).then(([walletRes, txRes]) => {
      if (!active) return;
      if (walletRes.status === 'fulfilled') setWallet(walletRes.value);
      if (txRes.status === 'fulfilled') {
        const mapped = (txRes.value.data || []).map((tx) => ({
          id: tx.id.slice(-6).toUpperCase(),
          date: new Date(tx.createdAt).toLocaleDateString(),
          amount: formatPaiseToRupees(Math.abs(tx.amountPaise)),
          status: tx.amountPaise >= 0 ? 'Paid' : 'Debit',
          method: tx.note || tx.type || 'Transaction',
        }));
        setPayouts(mapped);
      }
      const failures = [walletRes, txRes].filter(
        (result) => result.status === 'rejected',
      );
      if (failures.length > 0) {
        const error = failures[0].status === 'rejected' ? failures[0].reason : undefined;
        showToast(
          getApiErrorMessage(error, 'Some payout information could not be loaded.'),
          'error',
        );
      }
      setRefreshing(false);
    });
    return () => {
      active = false;
    };
  }, [isDelivery, reloadNonce, showToast]);

  const headerAnim = useRef(new Animated.Value(0)).current;
  const balanceAnim = useRef(new Animated.Value(0)).current;
  const payoutAnims = useRef(Array.from({ length: 20 }, () => new Animated.Value(0))).current;
  const processingPulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const entrance = Animated.stagger(100, [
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
    ]);
    entrance.start();
    const payoutRows = payoutAnims.map((anim, index) =>
      Animated.timing(anim, {
        toValue: 1,
        duration: 380,
        delay: index * 80,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    );
    Animated.stagger(60, payoutRows).start();

    return () => {
      entrance.stop();
      payoutRows.forEach((animation) => animation.stop());
    };
  }, [balanceAnim, headerAnim, payoutAnims]);

  useEffect(() => {
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(processingPulse, {
          toValue: 1.5,
          duration: 800,
          useNativeDriver: true,
        }),
        Animated.timing(processingPulse, {
          toValue: 1,
          duration: 800,
          useNativeDriver: true,
        }),
      ]),
    );
    pulse.start();
    return () => pulse.stop();
  }, [processingPulse]);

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
            accessibilityLabel="Go back to earnings"
            onPress={() => navigation.goBack()}
            style={{ marginRight: 12 }}
          />
          <View style={styles.headerCopy}>
            <LocalizedText style={styles.eyebrow}>YOUR MONEY</LocalizedText>
            <LocalizedText style={styles.title}>Payout history</LocalizedText>
          </View>
        </Animated.View>

        <Animated.View
          style={[
            styles.payoutOverview,
            {
              opacity: balanceAnim,
              transform: [{
                translateY: balanceAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [20, 0],
                }),
              }],
            },
          ]}
        >
          <View style={styles.overviewIcon}>
            <Icon name="credit-card" size={19} color="#258B3E" />
          </View>
          <LocalizedText style={styles.overviewLabel}>WALLET BALANCE</LocalizedText>
          <LocalizedText style={styles.overviewAmount}>
            {wallet ? formatPaiseToRupees(wallet.balancePaise) : '₹0'}
          </LocalizedText>
          <View style={styles.processingBadge}>
            <Animated.View
              style={[
                styles.processingDot,
                { transform: [{ scale: processingPulse }] },
              ]}
            />
            <LocalizedText style={styles.processingText}>
              {wallet?.lowBalance ? 'Low balance · Top up required' : 'Wallet active'}
            </LocalizedText>
          </View>
          <View style={styles.overviewDivider} />
          <View style={styles.bankRow}>
            <View style={styles.bankIcon}>
              <Icon name="briefcase" size={16} color="#5078ad" />
            </View>
            <View style={styles.bankCopy}>
              <LocalizedText style={styles.bankName}>
                {`Lifetime earned: ${wallet ? formatPaiseToRupees(wallet.lifetimeEarnedPaise ?? 0) : '₹0'}`}
              </LocalizedText>
              <LocalizedText style={styles.bankNumber}>
                {`Platform fees spent: ${wallet ? formatPaiseToRupees(wallet.lifetimeSpentPaise ?? 0) : '₹0'}`}
              </LocalizedText>
            </View>
            <Icon name="check-circle" size={17} color="#258B3E" />
          </View>
          <TouchableOpacity
            style={styles.topupButton}
            activeOpacity={0.85}
            onPress={() => setShowTopupModal(true)}
          >
            <Icon name="plus-circle" size={16} color="#ffffff" />
            <LocalizedText style={styles.topupButtonText}>Top up wallet</LocalizedText>
          </TouchableOpacity>
        </Animated.View>

        <View style={styles.historyHeading}>
          <View>
            <LocalizedText style={styles.sectionTitle}>Recent payouts</LocalizedText>
            <LocalizedText style={styles.sectionSubtitle}>Your weekly payment activity</LocalizedText>
          </View>
          <View style={styles.paidTotalBadge}>
            <Icon name="check" size={11} color="#258B3E" />
            <LocalizedText style={styles.paidTotalText}>{payouts.length} ENTRIES</LocalizedText>
          </View>
        </View>

        {payouts.length === 0 ? (
          <View style={styles.payoutRow}>
            <LocalizedText style={styles.bankNumber}>No wallet transactions yet.</LocalizedText>
          </View>
        ) : (
          payouts.map((payout, index) => {
          const anim = payoutAnims[index] || payoutAnims[0];
          const processing = payout.status === 'Processing';
          return (
            <Animated.View
              key={payout.id}
              style={{
                opacity: anim,
                transform: [{
                  translateY: anim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [18, 0],
                  }),
                }],
              }}
            >
              <View style={styles.payoutRow}>
                <View style={[styles.payoutIcon, processing && styles.processingIcon]}>
                  <Icon
                    name={processing ? 'clock' : 'check'}
                    size={17}
                    color={processing ? '#d49a2a' : '#258B3E'}
                  />
                </View>
                <View style={styles.payoutDetails}>
                  <LocalizedText style={styles.payoutDate}>{payout.date}</LocalizedText>
                  <LocalizedText style={styles.payoutId}>Payout #{payout.id}</LocalizedText>
                  <LocalizedText style={styles.payoutMethod}>{payout.method}</LocalizedText>
                  <View
                    style={[
                      styles.statusBadge,
                      processing ? styles.processingStatus : styles.paidStatus,
                    ]}
                  >
                    <LocalizedText
                      style={[
                        styles.statusText,
                        processing ? styles.processingStatusText : styles.paidStatusText,
                      ]}
                    >
                      {payout.status}
                    </LocalizedText>
                  </View>
                </View>
                <LocalizedText style={styles.payoutAmount}>{payout.amount}</LocalizedText>
              </View>
            </Animated.View>
          );
        })
        )}

      </ScrollView>

      <Modal
        transparent
        visible={showTopupModal}
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setShowTopupModal(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={styles.modalCard}>
            <LocalizedText style={styles.modalTitle}>Top up rider wallet</LocalizedText>
            <LocalizedText style={styles.modalSubtitle}>
              Enter an amount between ₹10 and ₹10,000.
            </LocalizedText>
            <View style={styles.presetRow}>
              {['100', '250', '500', '1000'].map((amt) => (
                <TouchableOpacity
                  key={amt}
                  style={[styles.presetChip, topupRupees === amt && styles.presetChipActive]}
                  onPress={() => setTopupRupees(amt)}
                >
                  <LocalizedText
                    style={[styles.presetText, topupRupees === amt && styles.presetTextActive]}
                  >
                    ₹{amt}
                  </LocalizedText>
                </TouchableOpacity>
              ))}
            </View>
            <LocalizedTextInput
              style={styles.topupInput}
              keyboardType="number-pad"
              value={topupRupees}
              onChangeText={setTopupRupees}
              placeholder="Amount in ₹"
              placeholderTextColor="#9ca3af"
            />
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setShowTopupModal(false)}
              >
                <LocalizedText style={styles.modalCancelText}>Cancel</LocalizedText>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalConfirmBtn}
                disabled={toppingUp}
                onPress={handleWalletTopup}
              >
                <LocalizedText style={styles.modalConfirmText}>
                  {toppingUp ? 'Processing...' : 'Proceed'}
                </LocalizedText>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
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
    paddingBottom: 18,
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
  title: { color: '#202820', fontFamily: 'Poppins-Bold', fontSize: 21 },
  payoutOverview: {
    alignItems: 'center',
    backgroundColor: '#f5f9ff',
    borderColor: '#e2ecfa',
    borderRadius: 21,
    borderWidth: 1,
    marginBottom: 25,
    padding: 18,
  },
  overviewIcon: {
    alignItems: 'center',
    backgroundColor: '#e5f4e9',
    borderRadius: 17,
    height: 44,
    justifyContent: 'center',
    marginBottom: 9,
    width: 44,
  },
  overviewLabel: {
    color: '#8190a4',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 9,
    letterSpacing: 0.8,
  },
  overviewAmount: {
    color: '#24364e',
    fontFamily: 'Poppins-Bold',
    fontSize: 33,
    marginTop: 2,
  },
  processingBadge: {
    alignItems: 'center',
    backgroundColor: '#fff4dc',
    borderRadius: 11,
    flexDirection: 'row',
    marginTop: 7,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  processingDot: {
    backgroundColor: '#e1a432',
    borderRadius: 4,
    height: 7,
    marginRight: 6,
    width: 7,
  },
  processingText: { color: '#9b762e', fontFamily: 'Poppins-Medium', fontSize: 9 },
  overviewDivider: {
    backgroundColor: '#e1e9f3',
    height: StyleSheet.hairlineWidth,
    marginVertical: 17,
    width: '100%',
  },
  bankRow: { alignItems: 'center', flexDirection: 'row', width: '100%' },
  topupButton: {
    marginTop: 14,
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    borderRadius: 13,
    backgroundColor: '#258B3E',
  },
  topupButtonText: {
    color: '#ffffff',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 13,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    padding: 20,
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
  },
  modalSubtitle: {
    fontSize: 12,
    fontFamily: 'Poppins-Regular',
    color: '#6b7280',
    marginTop: 4,
  },
  presetRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14,
  },
  presetChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#dfe4e1',
    alignItems: 'center',
  },
  presetChipActive: {
    borderColor: '#258B3E',
    backgroundColor: '#e8f6ec',
  },
  presetText: {
    fontSize: 12,
    fontFamily: 'Poppins-SemiBold',
    color: '#4a4a4a',
  },
  presetTextActive: {
    color: '#258B3E',
  },
  topupInput: {
    marginTop: 12,
    borderWidth: 1,
    borderColor: '#dfe4e1',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    fontFamily: 'Poppins-SemiBold',
    color: '#1a1a1a',
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
  },
  modalCancelBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#dfe4e1',
    alignItems: 'center',
  },
  modalCancelText: {
    color: '#4a4a4a',
    fontFamily: 'Poppins-SemiBold',
  },
  modalConfirmBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: '#258B3E',
    alignItems: 'center',
  },
  modalConfirmText: {
    color: '#ffffff',
    fontFamily: 'Poppins-Bold',
  },
  bankIcon: {
    alignItems: 'center',
    backgroundColor: '#eaf1fa',
    borderRadius: 11,
    height: 37,
    justifyContent: 'center',
    marginRight: 10,
    width: 37,
  },
  bankCopy: { flex: 1 },
  bankName: { color: '#34445a', fontFamily: 'Poppins-SemiBold', fontSize: 10 },
  bankNumber: { color: '#8391a5', fontFamily: 'Poppins-Regular', fontSize: 8, marginTop: 2 },
  historyHeading: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  sectionTitle: { color: '#202820', fontFamily: 'Poppins-SemiBold', fontSize: 14 },
  sectionSubtitle: { color: '#89918a', fontFamily: 'Poppins-Regular', fontSize: 9, marginTop: 2 },
  paidTotalBadge: {
    alignItems: 'center',
    backgroundColor: '#EAF5ED',
    borderRadius: 9,
    flexDirection: 'row',
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  paidTotalText: {
    color: '#258B3E',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 8,
    letterSpacing: 0.4,
    marginLeft: 4,
  },
  payoutRow: {
    alignItems: 'flex-start',
    backgroundColor: '#ffffff',
    borderColor: '#edf0ed',
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: 'row',
    marginBottom: 11,
    padding: 13,
  },
  payoutIcon: {
    alignItems: 'center',
    backgroundColor: '#EAF5ED',
    borderRadius: 12,
    height: 40,
    justifyContent: 'center',
    marginRight: 10,
    width: 40,
  },
  processingIcon: { backgroundColor: '#fff4dc' },
  payoutDetails: { flex: 1 },
  payoutDate: { color: '#303a32', fontFamily: 'Poppins-SemiBold', fontSize: 11 },
  payoutId: { color: '#929a93', fontFamily: 'Poppins-Regular', fontSize: 8, marginTop: 2 },
  payoutMethod: { color: '#7c877e', fontFamily: 'Poppins-Regular', fontSize: 8, marginTop: 5 },
  statusBadge: {
    alignSelf: 'flex-start',
    borderRadius: 7,
    marginTop: 6,
    paddingHorizontal: 7,
    paddingVertical: 4,
  },
  processingStatus: { backgroundColor: '#fff4dc' },
  paidStatus: { backgroundColor: '#EAF5ED' },
  statusText: { fontFamily: 'Poppins-SemiBold', fontSize: 8 },
  processingStatusText: { color: '#9b762e' },
  paidStatusText: { color: '#258B3E' },
  payoutAmount: { color: '#26372a', fontFamily: 'Poppins-Bold', fontSize: 13, marginLeft: 6 },
});

export default PayoutHistoryScreen;
