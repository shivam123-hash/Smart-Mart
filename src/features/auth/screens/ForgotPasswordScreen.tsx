import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from '@react-native-vector-icons/feather';
import BackButton from '../../../shared/components/BackButton';
import CustomButton from '../../../shared/components/CustomButton';
import CustomInput from '../../../shared/components/CustomInput';
import LocalizedText from '../../../shared/i18n/LocalizedText';
import { useFeedback } from '../../../shared/components/feedback/FeedbackProvider';
import { getApiErrorMessage } from '../../../shared/api/apiClient';
import { authApi } from '../services/authApi';
import { isValidIdentifier, isValidOtp, isValidPassword } from '../utils/authValidation';

const ForgotPasswordScreen = ({ navigation }: any) => {
  const insets = useSafeAreaInsets();
  const { showDialog, showToast } = useFeedback();

  const [identifier, setIdentifier] = useState('');
  const [requestId, setRequestId] = useState<string | null>(null);
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleRequestOtp = async () => {
    const trimmed = identifier.trim();
    if (!isValidIdentifier(trimmed)) {
      showDialog(
        'Check email or phone',
        'Enter the email address or 10-digit phone number for your account.',
      );
      return;
    }
    setBusy(true);
    try {
      const res = await authApi.requestPasswordResetOtp(trimmed);
      setRequestId(res.requestId);
      showToast(
        res.devOtp
          ? `Verification code sent (dev: ${res.devOtp})`
          : 'If the account exists, a 6-digit code was sent to its phone.',
        'success',
      );
    } catch (error) {
      showDialog(
        'Request failed',
        getApiErrorMessage(error, 'Could not send reset code. Please try again.'),
      );
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    if (!requestId) {
      showDialog('Request code first', 'Send a verification code before setting a new password.');
      return;
    }
    if (!isValidOtp(otp)) {
      showDialog('Invalid OTP', 'Enter the 6-digit verification code sent to your phone.');
      return;
    }
    if (!isValidPassword(newPassword)) {
      showDialog('Weak password', 'New password must be at least 8 characters.');
      return;
    }

    setBusy(true);
    try {
      await authApi.resetPassword({
        requestId,
        otp,
        newPassword,
      });
      showToast('Password updated. Sign in with your new password.', 'success');
      navigation.goBack();
    } catch (error) {
      showDialog(
        'Reset failed',
        getApiErrorMessage(error, 'Unable to reset password. Please try again.'),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.header}>
        <BackButton onPress={() => navigation.goBack()} />
        <LocalizedText style={styles.headerTitle}>Reset Password</LocalizedText>
        <View style={{ width: 40 }} />
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
          keyboardShouldPersistTaps="handled"
        >
          <LocalizedText style={styles.subtitle}>
            Enter your account email or 10-digit phone number. We will send a 6-digit OTP to the
            account phone number.
          </LocalizedText>

          <CustomInput
            label="Email or 10-digit Phone"
            value={identifier}
            onChangeText={setIdentifier}
            autoCapitalize="none"
            keyboardType="email-address"
            editable={!busy}
            leftComponent={<Icon name="user" size={18} color="#7a7a7a" style={styles.fieldIcon} />}
            labelLeftOffset={44}
          />

          <CustomButton
            title={requestId ? 'Resend Code' : 'Send Reset Code'}
            onPress={handleRequestOtp}
            isLoading={busy && !requestId}
            gradientColors={['#258B3E', '#258B3E']}
            style={styles.actionBtn}
          />

          {requestId && (
            <>
              <CustomInput
                label="6-digit Verification Code"
                value={otp}
                onChangeText={setOtp}
                keyboardType="number-pad"
                maxLength={6}
                editable={!busy}
                leftComponent={<Icon name="shield" size={18} color="#7a7a7a" style={styles.fieldIcon} />}
                labelLeftOffset={44}
              />

              <CustomInput
                label="New Password"
                value={newPassword}
                onChangeText={setNewPassword}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                editable={!busy}
                leftComponent={<Icon name="lock" size={18} color="#7a7a7a" style={styles.fieldIcon} />}
                iconName={showPassword ? 'eye-off' : 'eye'}
                onIconPress={() => setShowPassword((prev) => !prev)}
                labelLeftOffset={44}
              />

              <CustomButton
                title="Update Password"
                onPress={handleReset}
                isLoading={busy}
                gradientColors={['#258B3E', '#258B3E']}
                style={styles.actionBtn}
              />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#f7faf8',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#edf2ee',
  },
  headerTitle: {
    fontSize: 18,
    fontFamily: 'Poppins-SemiBold',
    color: '#1a1a1a',
  },
  content: {
    padding: 20,
  },
  subtitle: {
    fontSize: 13,
    fontFamily: 'Poppins-Regular',
    color: '#6b7280',
    lineHeight: 20,
    marginBottom: 18,
  },
  fieldIcon: {
    marginRight: 10,
  },
  actionBtn: {
    marginTop: 8,
    marginBottom: 16,
  },
});

export default ForgotPasswordScreen;
