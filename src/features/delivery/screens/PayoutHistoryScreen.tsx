import React, { useEffect, useRef, useState } from 'react';
import LocalizedText from '../../../shared/i18n/LocalizedText';
import LocalizedTextInput from '../../../shared/i18n/LocalizedTextInput';
import {
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  View,
} from 'react-native';
import RazorpayCheckout from 'react-native-razorpay';
import TouchableOpacity from '../../../shared/components/AnimatedTouchableOpacity';
import BackButton from '../../../shared/components/BackButton';
import Icon from '@react-native-vector-icons/feather';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../auth/context/AuthContext';
import { formatPaiseToRupees } from '../../home/services/homeApi';
import { getApiErrorMessage } from '../../../shared/api/apiClient';
import { useFeedback } from '../../../shared/components/feedback/FeedbackProvider';
import {
  CodSummary,
  deliveryApi,
  PayoutAccountMethod,
  PayoutAccountView,
  RemittanceMode,
  RemittanceRow,
  WalletSummary,
  WithdrawalBlockedReason,
  WithdrawalRow,
  WithdrawalSummary,
} from '../services/deliveryApi';

const BLOCKED_REASON_TEXT: Record<WithdrawalBlockedReason, string> = {
  KYC_NOT_VERIFIED: 'Complete and verify your KYC documents before withdrawing.',
  RIDER_SUSPENDED: 'Your delivery profile is suspended.',
  PAYOUT_ACCOUNT_REQUIRED: 'Add a Bank or UPI payout account first.',
  WITHDRAWAL_PENDING: 'You already have an open withdrawal request.',
  BELOW_MIN_WITHDRAWAL: 'Withdrawable balance is below the minimum withdrawal limit.',
};

const PayoutHistoryScreen = ({ navigation }: { navigation: any }) => {
  const { isAuthenticated, user } = useAuth();
  const { showToast, showDialog } = useFeedback();
  const isDelivery = isAuthenticated && user?.role === 'delivery';

  const [wallet, setWallet] = useState<WalletSummary | null>(null);
  const [payoutAccount, setPayoutAccount] = useState<PayoutAccountView | null>(null);
  const [withdrawalSummary, setWithdrawalSummary] = useState<WithdrawalSummary | null>(null);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRow[]>([]);
  const [codSummary, setCodSummary] = useState<CodSummary | null>(null);
  const [remittances, setRemittances] = useState<RemittanceRow[]>([]);
  const [payouts, setPayouts] = useState<
    { id: string; date: string; amount: string; status: string; method: string }[]
  >([]);

  const [refreshing, setRefreshing] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Top-up modal state
  const [showTopupModal, setShowTopupModal] = useState(false);
  const [topupRupees, setTopupRupees] = useState('250');
  const [toppingUp, setToppingUp] = useState(false);

  // Payout account modal state
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [accountMethod, setAccountMethod] = useState<PayoutAccountMethod>('upi');
  const [holderName, setHolderName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [ifsc, setIfsc] = useState('');
  const [bankName, setBankName] = useState('');
  const [upiId, setUpiId] = useState('');
  const [savingAccount, setSavingAccount] = useState(false);

  // Withdrawal request modal state
  const [showWithdrawModal, setShowWithdrawModal] = useState(false);
  const [withdrawRupees, setWithdrawRupees] = useState('');
  const [requestingWithdraw, setRequestingWithdraw] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  // COD deposit modal state
  const [showCodModal, setShowCodModal] = useState(false);
  const [codRupees, setCodRupees] = useState('');
  const [codMode, setCodMode] = useState<RemittanceMode>('upi');
  const [codRef, setCodRef] = useState('');
  const [codVendorId, setCodVendorId] = useState('');
  const [codNote, setCodNote] = useState('');
  const [submittingCod, setSubmittingCod] = useState(false);

  useEffect(() => {
    if (!isDelivery) return;
    let active = true;
    Promise.allSettled([
      deliveryApi.getWalletSummary(),
      deliveryApi.getWalletTransactions(1, 20),
      deliveryApi.getPayoutAccount(),
      deliveryApi.getWithdrawalSummary(),
      deliveryApi.getWithdrawals(1, 10),
      deliveryApi.getCodSummary(),
      deliveryApi.getCodRemittances(1, 10),
    ]).then(([walletRes, txRes, acctRes, sumRes, wdRes, codRes, remRes]) => {
      if (!active) return;
      if (walletRes.status === 'fulfilled') setWallet(walletRes.value);
      if (txRes.status === 'fulfilled') {
        const mapped = (txRes.value.data || []).map((tx) => ({
          id: tx.id.slice(-6).toUpperCase(),
          date: new Date(tx.createdAt).toLocaleDateString(),
          amount: formatPaiseToRupees(Math.abs(tx.amountPaise)),
          status: tx.amountPaise >= 0 ? 'Credit' : 'Debit',
          method: tx.note || tx.type || 'Transaction',
        }));
        setPayouts(mapped);
      }
      if (acctRes.status === 'fulfilled') setPayoutAccount(acctRes.value);
      if (sumRes.status === 'fulfilled') setWithdrawalSummary(sumRes.value);
      if (wdRes.status === 'fulfilled') setWithdrawals(wdRes.value.data || []);
      if (codRes.status === 'fulfilled') setCodSummary(codRes.value);
      if (remRes.status === 'fulfilled') setRemittances(remRes.value.data || []);

      const failures = [walletRes, txRes].filter((result) => result.status === 'rejected');
      if (failures.length > 0) {
        const error = failures[0].status === 'rejected' ? failures[0].reason : undefined;
        showToast(getApiErrorMessage(error, 'Some payout information could not be loaded.'), 'error');
      }
      setRefreshing(false);
    });
    return () => {
      active = false;
    };
  }, [isDelivery, reloadNonce, showToast]);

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

  const openPayoutAccountEditor = () => {
    setAccountMethod(payoutAccount?.method ?? 'upi');
    setHolderName(payoutAccount?.accountHolderName ?? user?.name ?? '');
    setBankName(payoutAccount?.bankName ?? '');
    setIfsc(payoutAccount?.ifsc ?? '');
    setUpiId(payoutAccount?.upiId ?? '');
    setAccountNumber('');
    setShowAccountModal(true);
  };

  const handleSavePayoutAccount = async () => {
    if (holderName.trim().length < 2) {
      showToast('Enter account holder name.', 'error');
      return;
    }
    setSavingAccount(true);
    try {
      const saved = await deliveryApi.upsertPayoutAccount(
        accountMethod === 'bank'
          ? {
              method: 'bank',
              accountHolderName: holderName.trim(),
              accountNumber: accountNumber.replace(/\s/g, ''),
              ifsc: ifsc.trim().toUpperCase(),
              bankName: bankName.trim() || undefined,
            }
          : {
              method: 'upi',
              accountHolderName: holderName.trim(),
              upiId: upiId.trim().toLowerCase(),
            },
      );
      setPayoutAccount(saved);
      setShowAccountModal(false);
      showToast('Payout account saved.', 'success');
      setReloadNonce((n) => n + 1);
    } catch (error) {
      showDialog('Save failed', getApiErrorMessage(error, 'Check your account details and retry.'));
    } finally {
      setSavingAccount(false);
    }
  };

  const handleRequestWithdrawal = async () => {
    const rupees = Number(withdrawRupees.trim());
    if (!Number.isFinite(rupees) || rupees < 1) {
      showToast('Enter a valid amount in ₹.', 'error');
      return;
    }
    setRequestingWithdraw(true);
    try {
      await deliveryApi.requestWithdrawal(Math.round(rupees * 100));
      setShowWithdrawModal(false);
      showToast('Withdrawal request submitted!', 'success');
      setReloadNonce((n) => n + 1);
    } catch (error) {
      showDialog('Withdrawal failed', getApiErrorMessage(error, 'Could not request withdrawal.'));
    } finally {
      setRequestingWithdraw(false);
    }
  };

  const handleCancelWithdrawal = async (id: string) => {
    setCancellingId(id);
    try {
      await deliveryApi.cancelWithdrawal(id);
      showToast('Withdrawal request cancelled.', 'info');
      setReloadNonce((n) => n + 1);
    } catch (error) {
      showToast(getApiErrorMessage(error, 'Unable to cancel withdrawal.'), 'error');
    } finally {
      setCancellingId(null);
    }
  };

  const handleSubmitRemittance = async () => {
    const rupees = Number(codRupees.trim());
    if (!Number.isFinite(rupees) || rupees < 1) {
      showToast('Enter a valid COD amount in ₹.', 'error');
      return;
    }
    if ((codMode === 'upi' || codMode === 'bank_transfer') && codRef.trim().length < 4) {
      showToast('Enter UTR / UPI reference number.', 'error');
      return;
    }
    setSubmittingCod(true);
    try {
      await deliveryApi.submitCodRemittance({
        amountPaise: Math.round(rupees * 100),
        mode: codMode,
        reference: codRef.trim() || undefined,
        vendorId: codMode === 'store_handover' && codVendorId.trim() ? codVendorId.trim() : undefined,
        note: codNote.trim() || undefined,
      });
      setShowCodModal(false);
      setCodRef('');
      setCodNote('');
      showToast('COD deposit submitted for admin verification.', 'success');
      setReloadNonce((n) => n + 1);
    } catch (error) {
      showDialog('Submission failed', getApiErrorMessage(error, 'Could not submit COD deposit.'));
    } finally {
      setSubmittingCod(false);
    }
  };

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
        Animated.timing(processingPulse, { toValue: 1.5, duration: 800, useNativeDriver: true }),
        Animated.timing(processingPulse, { toValue: 1, duration: 800, useNativeDriver: true }),
      ]),
    );
    pulse.start();
    return () => pulse.stop();
  }, [processingPulse]);

  const withdrawablePaise =
    withdrawalSummary?.withdrawablePaise ?? wallet?.withdrawablePaise ?? wallet?.balancePaise ?? 0;
  const codInHandPaise =
    codSummary?.cashInHandPaise ??
    withdrawalSummary?.codCashInHandPaise ??
    wallet?.codCashInHandPaise ??
    0;
  const blockedReason = withdrawalSummary?.blockedReason ?? null;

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
            <LocalizedText style={styles.title}>Wallet, Payouts & COD</LocalizedText>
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
            <Animated.View style={[styles.processingDot, { transform: [{ scale: processingPulse }] }]} />
            <LocalizedText style={styles.processingText}>
              {wallet?.lowBalance ? 'Low balance · Top up required' : 'Wallet active'}
            </LocalizedText>
          </View>

          <View style={styles.metricsSplit}>
            <View style={styles.metricCol}>
              <LocalizedText style={styles.metricLabel}>WITHDRAWABLE</LocalizedText>
              <LocalizedText style={styles.metricVal}>{formatPaiseToRupees(withdrawablePaise)}</LocalizedText>
            </View>
            <View style={styles.metricDivider} />
            <View style={styles.metricCol}>
              <LocalizedText style={styles.metricLabel}>COD IN HAND</LocalizedText>
              <LocalizedText style={[styles.metricVal, codInHandPaise > 0 && { color: '#b45309' }]}>
                {formatPaiseToRupees(codInHandPaise)}
              </LocalizedText>
            </View>
            <View style={styles.metricDivider} />
            <View style={styles.metricCol}>
              <LocalizedText style={styles.metricLabel}>WITHDRAWN</LocalizedText>
              <LocalizedText style={styles.metricVal}>
                {formatPaiseToRupees(
                  withdrawalSummary?.lifetimeWithdrawnPaise ?? wallet?.lifetimeWithdrawnPaise ?? 0,
                )}
              </LocalizedText>
            </View>
          </View>

          <View style={styles.overviewDivider} />

          <View style={styles.bankRow}>
            <View style={styles.bankIcon}>
              <Icon name="briefcase" size={16} color="#5078ad" />
            </View>
            <View style={styles.bankCopy}>
              <LocalizedText style={styles.bankName}>
                {payoutAccount
                  ? payoutAccount.method === 'bank'
                    ? `${payoutAccount.bankName || 'Bank'} · ${payoutAccount.accountNumberMasked || ''}`
                    : `UPI · ${payoutAccount.upiId || ''}`
                  : 'No payout account saved'}
              </LocalizedText>
              <LocalizedText style={styles.bankNumber}>
                {payoutAccount
                  ? `${payoutAccount.accountHolderName}${payoutAccount.ifsc ? ` · ${payoutAccount.ifsc}` : ''}`
                  : 'Tap Edit to add Bank or UPI for withdrawals'}
              </LocalizedText>
            </View>
            <TouchableOpacity style={styles.editAcctBtn} onPress={openPayoutAccountEditor}>
              <LocalizedText style={styles.editAcctText}>{payoutAccount ? 'Edit' : 'Add'}</LocalizedText>
            </TouchableOpacity>
          </View>

          {blockedReason ? (
            <LocalizedText style={styles.blockedHint}>{BLOCKED_REASON_TEXT[blockedReason]}</LocalizedText>
          ) : null}

          <View style={styles.actionBtnRow}>
            <TouchableOpacity
              style={[styles.topupButton, { flex: 1, backgroundColor: '#1f2937' }]}
              activeOpacity={0.85}
              onPress={() => setShowTopupModal(true)}
            >
              <Icon name="plus-circle" size={15} color="#ffffff" />
              <LocalizedText style={styles.topupButtonText}>Top up</LocalizedText>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.topupButton,
                { flex: 1 },
                !withdrawalSummary?.canWithdraw && styles.disabledBtn,
              ]}
              activeOpacity={0.85}
              disabled={!withdrawalSummary?.canWithdraw}
              onPress={() => {
                setWithdrawRupees(String(Math.floor(withdrawablePaise / 100)));
                setShowWithdrawModal(true);
              }}
            >
              <Icon name="arrow-up-right" size={15} color="#ffffff" />
              <LocalizedText style={styles.topupButtonText}>Withdraw</LocalizedText>
            </TouchableOpacity>
          </View>

          {codInHandPaise > 0 || (codSummary?.pendingRemittancePaise ?? 0) > 0 ? (
            <TouchableOpacity
              style={[styles.topupButton, { backgroundColor: '#b45309', marginTop: 8 }]}
              activeOpacity={0.85}
              onPress={() => {
                setCodRupees(String(Math.max(1, Math.floor((codSummary?.remittablePaise ?? codInHandPaise) / 100))));
                setShowCodModal(true);
              }}
            >
              <Icon name="dollar-sign" size={15} color="#ffffff" />
              <LocalizedText style={styles.topupButtonText}>
                {`Report COD Deposit (${formatPaiseToRupees(codSummary?.remittablePaise ?? codInHandPaise)} left)`}
              </LocalizedText>
            </TouchableOpacity>
          ) : null}
        </Animated.View>

        {withdrawals.length > 0 ? (
          <View style={{ marginBottom: 20 }}>
            <View style={styles.historyHeading}>
              <View>
                <LocalizedText style={styles.sectionTitle}>Withdrawal requests</LocalizedText>
                <LocalizedText style={styles.sectionSubtitle}>Bank & UPI payouts</LocalizedText>
              </View>
            </View>
            {withdrawals.map((wd) => (
              <View key={wd.id} style={styles.payoutRow}>
                <View style={[styles.payoutIcon, wd.status === 'requested' && styles.processingIcon]}>
                  <Icon
                    name={wd.status === 'paid' ? 'check' : wd.status === 'rejected' ? 'x' : 'clock'}
                    size={16}
                    color={wd.status === 'paid' ? '#258B3E' : wd.status === 'rejected' ? '#dc2626' : '#d49a2a'}
                  />
                </View>
                <View style={styles.payoutDetails}>
                  <LocalizedText style={styles.payoutDate}>
                    {new Date(wd.requestedAt).toLocaleDateString()} · {wd.status.toUpperCase()}
                  </LocalizedText>
                  <LocalizedText style={styles.payoutMethod}>
                    {wd.destination?.method === 'bank'
                      ? `${wd.destination.bankName || 'Bank'} ${wd.destination.accountNumberMasked || ''}`
                      : `UPI ${wd.destination?.upiId || ''}`}
                  </LocalizedText>
                  {wd.utr ? (
                    <LocalizedText style={styles.payoutId}>UTR: {wd.utr}</LocalizedText>
                  ) : null}
                  {wd.rejectionReason ? (
                    <LocalizedText style={[styles.payoutId, { color: '#dc2626' }]}>
                      Reason: {wd.rejectionReason}
                    </LocalizedText>
                  ) : null}
                  {wd.status === 'requested' ? (
                    <TouchableOpacity
                      disabled={cancellingId === wd.id}
                      onPress={() => handleCancelWithdrawal(wd.id)}
                      style={styles.cancelSmallBtn}
                    >
                      <LocalizedText style={styles.cancelSmallText}>
                        {cancellingId === wd.id ? 'Cancelling...' : 'Cancel request'}
                      </LocalizedText>
                    </TouchableOpacity>
                  ) : null}
                </View>
                <LocalizedText style={styles.payoutAmount}>{formatPaiseToRupees(wd.amountPaise)}</LocalizedText>
              </View>
            ))}
          </View>
        ) : null}

        {remittances.length > 0 ? (
          <View style={{ marginBottom: 20 }}>
            <View style={styles.historyHeading}>
              <View>
                <LocalizedText style={styles.sectionTitle}>COD deposit reports</LocalizedText>
                <LocalizedText style={styles.sectionSubtitle}>Cash remittances submitted</LocalizedText>
              </View>
            </View>
            {remittances.map((rem) => (
              <View key={rem.id} style={styles.payoutRow}>
                <View style={[styles.payoutIcon, rem.status === 'submitted' && styles.processingIcon]}>
                  <Icon
                    name={rem.status === 'verified' ? 'check' : rem.status === 'rejected' ? 'x' : 'clock'}
                    size={16}
                    color={rem.status === 'verified' ? '#258B3E' : rem.status === 'rejected' ? '#dc2626' : '#d49a2a'}
                  />
                </View>
                <View style={styles.payoutDetails}>
                  <LocalizedText style={styles.payoutDate}>
                    {new Date(rem.submittedAt).toLocaleDateString()} · {rem.status.toUpperCase()}
                  </LocalizedText>
                  <LocalizedText style={styles.payoutMethod}>
                    Mode: {rem.mode.replace('_', ' ')} {rem.reference ? `· Ref: ${rem.reference}` : ''}
                  </LocalizedText>
                  {rem.rejectionReason ? (
                    <LocalizedText style={[styles.payoutId, { color: '#dc2626' }]}>
                      Reason: {rem.rejectionReason}
                    </LocalizedText>
                  ) : null}
                </View>
                <LocalizedText style={styles.payoutAmount}>{formatPaiseToRupees(rem.amountPaise)}</LocalizedText>
              </View>
            ))}
          </View>
        ) : null}

        <View style={styles.historyHeading}>
          <View>
            <LocalizedText style={styles.sectionTitle}>Wallet ledger</LocalizedText>
            <LocalizedText style={styles.sectionSubtitle}>Earnings, fees, withdrawals & COD</LocalizedText>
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
            const debit = payout.status === 'Debit';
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
                  <View style={[styles.payoutIcon, debit && styles.processingIcon]}>
                    <Icon name={debit ? 'arrow-down' : 'check'} size={17} color={debit ? '#d49a2a' : '#258B3E'} />
                  </View>
                  <View style={styles.payoutDetails}>
                    <LocalizedText style={styles.payoutDate}>{payout.date}</LocalizedText>
                    <LocalizedText style={styles.payoutId}>Txn #{payout.id}</LocalizedText>
                    <LocalizedText style={styles.payoutMethod}>{payout.method}</LocalizedText>
                    <View style={[styles.statusBadge, debit ? styles.processingStatus : styles.paidStatus]}>
                      <LocalizedText style={[styles.statusText, debit ? styles.processingStatusText : styles.paidStatusText]}>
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

      {/* Top up modal */}
      <Modal
        transparent
        visible={showTopupModal}
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setShowTopupModal(false)}
      >
        <KeyboardAvoidingView style={styles.modalBackdrop} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={styles.modalCard}>
            <LocalizedText style={styles.modalTitle}>Top up rider wallet</LocalizedText>
            <LocalizedText style={styles.modalSubtitle}>Enter an amount between ₹10 and ₹10,000.</LocalizedText>
            <View style={styles.presetRow}>
              {['100', '250', '500', '1000'].map((amt) => (
                <TouchableOpacity
                  key={amt}
                  style={[styles.presetChip, topupRupees === amt && styles.presetChipActive]}
                  onPress={() => setTopupRupees(amt)}
                >
                  <LocalizedText style={[styles.presetText, topupRupees === amt && styles.presetTextActive]}>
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
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setShowTopupModal(false)}>
                <LocalizedText style={styles.modalCancelText}>Cancel</LocalizedText>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalConfirmBtn} disabled={toppingUp} onPress={handleWalletTopup}>
                <LocalizedText style={styles.modalConfirmText}>{toppingUp ? 'Processing...' : 'Proceed'}</LocalizedText>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Payout account modal */}
      <Modal
        transparent
        visible={showAccountModal}
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setShowAccountModal(false)}
      >
        <KeyboardAvoidingView style={styles.modalBackdrop} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={styles.modalCard}>
            <LocalizedText style={styles.modalTitle}>Payout Account</LocalizedText>
            <View style={styles.presetRow}>
              {(['upi', 'bank'] as PayoutAccountMethod[]).map((m) => (
                <TouchableOpacity
                  key={m}
                  style={[styles.presetChip, accountMethod === m && styles.presetChipActive]}
                  onPress={() => setAccountMethod(m)}
                >
                  <LocalizedText style={[styles.presetText, accountMethod === m && styles.presetTextActive]}>
                    {m.toUpperCase()}
                  </LocalizedText>
                </TouchableOpacity>
              ))}
            </View>
            <LocalizedTextInput
              style={styles.topupInput}
              value={holderName}
              onChangeText={setHolderName}
              placeholder="Account holder name"
              placeholderTextColor="#9ca3af"
            />
            {accountMethod === 'upi' ? (
              <LocalizedTextInput
                style={styles.topupInput}
                value={upiId}
                onChangeText={setUpiId}
                placeholder="UPI ID (e.g. ravi@okhdfcbank)"
                placeholderTextColor="#9ca3af"
                autoCapitalize="none"
              />
            ) : (
              <>
                <LocalizedTextInput
                  style={styles.topupInput}
                  value={accountNumber}
                  onChangeText={setAccountNumber}
                  placeholder="Account number (9-18 digits)"
                  placeholderTextColor="#9ca3af"
                  keyboardType="number-pad"
                />
                <LocalizedTextInput
                  style={styles.topupInput}
                  value={ifsc}
                  onChangeText={setIfsc}
                  placeholder="IFSC (e.g. HDFC0001234)"
                  placeholderTextColor="#9ca3af"
                  autoCapitalize="characters"
                />
                <LocalizedTextInput
                  style={styles.topupInput}
                  value={bankName}
                  onChangeText={setBankName}
                  placeholder="Bank name (optional)"
                  placeholderTextColor="#9ca3af"
                />
              </>
            )}
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setShowAccountModal(false)}>
                <LocalizedText style={styles.modalCancelText}>Cancel</LocalizedText>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalConfirmBtn} disabled={savingAccount} onPress={handleSavePayoutAccount}>
                <LocalizedText style={styles.modalConfirmText}>{savingAccount ? 'Saving...' : 'Save'}</LocalizedText>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Withdrawal modal */}
      <Modal
        transparent
        visible={showWithdrawModal}
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setShowWithdrawModal(false)}
      >
        <KeyboardAvoidingView style={styles.modalBackdrop} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={styles.modalCard}>
            <LocalizedText style={styles.modalTitle}>Request Withdrawal</LocalizedText>
            <LocalizedText style={styles.modalSubtitle}>
              {`Available: ${formatPaiseToRupees(withdrawablePaise)} · Min: ${formatPaiseToRupees(withdrawalSummary?.minWithdrawalPaise ?? 10000)}`}
            </LocalizedText>
            <LocalizedTextInput
              style={styles.topupInput}
              keyboardType="number-pad"
              value={withdrawRupees}
              onChangeText={setWithdrawRupees}
              placeholder="Amount in ₹"
              placeholderTextColor="#9ca3af"
            />
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setShowWithdrawModal(false)}>
                <LocalizedText style={styles.modalCancelText}>Cancel</LocalizedText>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalConfirmBtn} disabled={requestingWithdraw} onPress={handleRequestWithdrawal}>
                <LocalizedText style={styles.modalConfirmText}>
                  {requestingWithdraw ? 'Requesting...' : 'Request Payout'}
                </LocalizedText>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* COD deposit modal */}
      <Modal
        transparent
        visible={showCodModal}
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setShowCodModal(false)}
      >
        <KeyboardAvoidingView style={styles.modalBackdrop} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={styles.modalCard}>
            <LocalizedText style={styles.modalTitle}>Report COD Deposit</LocalizedText>
            <LocalizedText style={styles.modalSubtitle}>
              {`Remittable COD cash: ${formatPaiseToRupees(codSummary?.remittablePaise ?? codInHandPaise)}`}
            </LocalizedText>
            <View style={styles.presetRow}>
              {(
                [
                  { id: 'upi', label: 'UPI' },
                  { id: 'bank_transfer', label: 'Bank' },
                  { id: 'cash_deposit', label: 'Cash' },
                  { id: 'store_handover', label: 'Store' },
                ] as { id: RemittanceMode; label: string }[]
              ).map((m) => (
                <TouchableOpacity
                  key={m.id}
                  style={[styles.presetChip, codMode === m.id && styles.presetChipActive]}
                  onPress={() => setCodMode(m.id)}
                >
                  <LocalizedText style={[styles.presetText, codMode === m.id && styles.presetTextActive]}>
                    {m.label}
                  </LocalizedText>
                </TouchableOpacity>
              ))}
            </View>
            <LocalizedTextInput
              style={styles.topupInput}
              keyboardType="number-pad"
              value={codRupees}
              onChangeText={setCodRupees}
              placeholder="Amount in ₹"
              placeholderTextColor="#9ca3af"
            />
            {codMode === 'upi' || codMode === 'bank_transfer' ? (
              <LocalizedTextInput
                style={styles.topupInput}
                value={codRef}
                onChangeText={setCodRef}
                placeholder="UTR / UPI Reference number"
                placeholderTextColor="#9ca3af"
              />
            ) : null}
            {codMode === 'store_handover' ? (
              <LocalizedTextInput
                style={styles.topupInput}
                value={codVendorId}
                onChangeText={setCodVendorId}
                placeholder="Store ID (vendorId)"
                placeholderTextColor="#9ca3af"
              />
            ) : null}
            <LocalizedTextInput
              style={styles.topupInput}
              value={codNote}
              onChangeText={setCodNote}
              placeholder="Optional note (e.g. Hub deposit)"
              placeholderTextColor="#9ca3af"
            />
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={() => setShowCodModal(false)}>
                <LocalizedText style={styles.modalCancelText}>Cancel</LocalizedText>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalConfirmBtn} disabled={submittingCod} onPress={handleSubmitRemittance}>
                <LocalizedText style={styles.modalConfirmText}>{submittingCod ? 'Sending...' : 'Submit'}</LocalizedText>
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
  metricsSplit: {
    flexDirection: 'row',
    width: '100%',
    marginTop: 14,
    paddingVertical: 10,
    borderRadius: 13,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e5edf7',
  },
  metricCol: { flex: 1, alignItems: 'center' },
  metricDivider: { width: 1, backgroundColor: '#e5edf7' },
  metricLabel: { fontSize: 8, fontFamily: 'Poppins-SemiBold', color: '#8190a4' },
  metricVal: { fontSize: 13, fontFamily: 'Poppins-Bold', color: '#1f2937', marginTop: 2 },
  overviewDivider: {
    backgroundColor: '#e1e9f3',
    height: StyleSheet.hairlineWidth,
    marginVertical: 14,
    width: '100%',
  },
  bankRow: { alignItems: 'center', flexDirection: 'row', width: '100%' },
  editAcctBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#e5f4e9',
  },
  editAcctText: { color: '#258B3E', fontFamily: 'Poppins-SemiBold', fontSize: 11 },
  blockedHint: {
    marginTop: 10,
    fontSize: 11,
    fontFamily: 'Poppins-Medium',
    color: '#b45309',
    textAlign: 'center',
  },
  actionBtnRow: { flexDirection: 'row', gap: 10, width: '100%', marginTop: 12 },
  topupButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 13,
    backgroundColor: '#258B3E',
    width: '100%',
  },
  disabledBtn: { opacity: 0.45 },
  topupButtonText: {
    color: '#ffffff',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 12,
  },
  cancelSmallBtn: {
    marginTop: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#fee2e2',
  },
  cancelSmallText: { fontSize: 10, fontFamily: 'Poppins-SemiBold', color: '#b91c1c' },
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
    fontSize: 14,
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
  bankName: { color: '#34445a', fontFamily: 'Poppins-SemiBold', fontSize: 11 },
  bankNumber: { color: '#8391a5', fontFamily: 'Poppins-Regular', fontSize: 9, marginTop: 2 },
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
  payoutId: { color: '#929a93', fontFamily: 'Poppins-Regular', fontSize: 9, marginTop: 2 },
  payoutMethod: { color: '#7c877e', fontFamily: 'Poppins-Regular', fontSize: 10, marginTop: 3 },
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
