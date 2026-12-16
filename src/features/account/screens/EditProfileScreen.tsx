import React, { useState, useRef, useEffect } from 'react';
import LocalizedText from '../../../shared/i18n/LocalizedText';
import LocalizedTextInput from '../../../shared/i18n/LocalizedTextInput';
import {
  View,
  StyleSheet,
  ScrollView,
  StatusBar,
  Animated,
  Platform,
  KeyboardAvoidingView,
} from 'react-native';
import TouchableOpacity from '../../../shared/components/AnimatedTouchableOpacity';
import BackButton from '../../../shared/components/BackButton';
import Icon from '@react-native-vector-icons/feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../auth/context/AuthContext';
import { useFeedback } from '../../../shared/components/feedback/FeedbackProvider';
import { getApiErrorMessage } from '../../../shared/api/apiClient';
import { profileApi, type UpdateProfilePayload } from '../services/profileApi';
import { authApi, type Gender } from '../../auth/services/authApi';
import { isValidEmail, isValidName, isValidPhoneNumber } from '../../auth/utils/authValidation';

const EditProfileScreen = ({ navigation }: any) => {
  const insets = useSafeAreaInsets();
  const { user, isAuthenticated, refreshProfile } = useAuth();
  const { showDialog, showToast } = useFeedback();

  const [name, setName] = useState(user?.name ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [gender, setGender] = useState<Gender | null>(user?.gender ?? null);
  const [initialName, setInitialName] = useState(user?.name ?? '');
  const [initialPhone, setInitialPhone] = useState(user?.phone ?? '');
  const [initialEmail, setInitialEmail] = useState(user?.email ?? '');
  const [initialGender, setInitialGender] = useState<Gender | null>(user?.gender ?? null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [otpRequestId, setOtpRequestId] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [phoneToken, setPhoneToken] = useState<string | null>(null);
  const [otpBusy, setOtpBusy] = useState(false);
  const [saving, setSaving] = useState(false);

  // Animations
  const headerAnim = useRef(new Animated.Value(0)).current;
  const formAnim = useRef(new Animated.Value(0)).current;
  const buttonAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.stagger(80, [
      Animated.timing(headerAnim, {
        toValue: 1,
        duration: 380,
        useNativeDriver: true,
      }),
      Animated.timing(formAnim, {
        toValue: 1,
        duration: 450,
        useNativeDriver: true,
      }),
      Animated.spring(buttonAnim, {
        toValue: 1,
        friction: 8,
        tension: 45,
        useNativeDriver: true,
      }),
    ]).start();
  }, [buttonAnim, formAnim, headerAnim]);

  // ----------------------------------------------------------- save

  useEffect(() => {
    if (!isAuthenticated) {
      return;
    }
    let active = true;
    profileApi
      .getProfile()
      .then((me) => {
        if (!active) return;
        setName(me.name ?? '');
        setPhone(me.phone ?? '');
        setEmail(me.email ?? '');
        setGender(me.gender ?? null);
        setInitialName(me.name ?? '');
        setInitialPhone(me.phone ?? '');
        setInitialEmail(me.email ?? '');
        setInitialGender(me.gender ?? null);
      })
      .catch((error) => {
        if (active) {
          showDialog(
            'Could not load profile',
            getApiErrorMessage(error, 'Please try again.'),
          );
        }
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated, showDialog]);

  const cleanedPhone = phone.replace(/\D/g, '').slice(-10);
  const initialCleanedPhone = initialPhone.replace(/\D/g, '').slice(-10);
  const phoneChanged = isAuthenticated && cleanedPhone !== initialCleanedPhone;
  const emailChanged =
    isAuthenticated &&
    email.trim().toLowerCase() !== initialEmail.trim().toLowerCase();

  const handleRequestPhoneOtp = async () => {
    if (!isValidPhoneNumber(cleanedPhone)) {
      showDialog('Invalid phone', 'Enter a valid 10-digit phone number.');
      return;
    }
    try {
      setOtpBusy(true);
      const res = await authApi.requestOtp(cleanedPhone);
      setOtpRequestId(res.requestId);
      setPhoneToken(null);
      showToast(
        res.devOtp ? `OTP sent (dev: ${res.devOtp})` : 'OTP sent to new phone number',
        'success',
      );
    } catch (error) {
      showDialog(
        'Could not send OTP',
        getApiErrorMessage(error, 'Please try again.'),
      );
    } finally {
      setOtpBusy(false);
    }
  };

  const handleVerifyPhoneOtp = async () => {
    if (!otpRequestId || otpCode.trim().length < 4) {
      showDialog('Invalid OTP', 'Enter the OTP sent to your new phone number.');
      return;
    }
    try {
      setOtpBusy(true);
      const res = await authApi.verifyOtp({
        requestId: otpRequestId,
        phone: cleanedPhone,
        otp: otpCode.trim(),
      });
      setPhoneToken(res.registrationToken);
      showToast('Phone verified', 'success');
    } catch (error) {
      showDialog(
        'OTP verification failed',
        getApiErrorMessage(error, 'Please check the OTP and try again.'),
      );
    } finally {
      setOtpBusy(false);
    }
  };

  const handleSave = async () => {
    if (saving) return;

    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();

    if (!isValidName(trimmedName)) {
      showDialog('Invalid name', 'Full name must be between 2 and 80 characters.');
      return;
    }
    if (trimmedEmail && !isValidEmail(trimmedEmail)) {
      showDialog('Invalid email', 'Please enter a valid email address.');
      return;
    }
    if (isAuthenticated && !isValidPhoneNumber(cleanedPhone)) {
      showDialog('Invalid phone', 'Enter a valid 10-digit phone number.');
      return;
    }

    if (phoneChanged && !phoneToken) {
      showDialog('Verify new phone', 'Please request and verify the OTP for your new phone number first.');
      return;
    }

    const genderChanged = isAuthenticated && gender !== initialGender;
    if ((emailChanged || phoneChanged) && !currentPassword) {
      showDialog('Password required', 'Enter your current password to update your email or phone.');
      return;
    }

    const payload: UpdateProfilePayload = {};
    if (trimmedName !== initialName.trim()) {
      payload.name = trimmedName;
    }
    if (emailChanged) {
      payload.email = trimmedEmail.length > 0 ? trimmedEmail : null;
    }
    if (phoneChanged && phoneToken) {
      payload.phoneToken = phoneToken;
    }
    if (emailChanged || phoneChanged) {
      payload.currentPassword = currentPassword;
    }
    if (genderChanged) {
      payload.gender = gender;
    }

    if (isAuthenticated && Object.keys(payload).length === 0) {
      navigation.goBack();
      return;
    }

    try {
      setSaving(true);
      if (isAuthenticated) {
        const updated = await profileApi.updateProfile(payload);
        await refreshProfile(updated);
        showToast('Profile updated successfully', 'success');
      }
      navigation.goBack();
    } catch (error) {
      showDialog('Could not save', getApiErrorMessage(error, 'Please try again.'));
    } finally {
      setSaving(false);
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
        <BackButton onPress={() => navigation.goBack()} />
        <LocalizedText style={styles.headerTitle}>Edit Profile</LocalizedText>
        <View style={{ width: 40 }} />
      </Animated.View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {/* Form */}
          <Animated.View
            style={{
              opacity: formAnim,
              transform: [
                {
                  translateY: formAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [24, 0],
                  }),
                },
              ],
            }}
          >
            {/* Full Name */}
            <LocalizedText style={styles.label}>Full Name</LocalizedText>
            <View style={styles.inputWrapper}>
              <Icon name="user" size={18} color="#9e9e9e" style={styles.inputIcon} />
              <LocalizedTextInput
                style={styles.input}
                placeholder="Enter full name"
                placeholderTextColor="#9e9e9e"
                value={name}
                onChangeText={setName}
              />
            </View>

            {/* Phone */}
            <LocalizedText style={styles.label}>Phone Number</LocalizedText>
            <View style={styles.inputWrapper}>
              <Icon name="phone" size={18} color="#9e9e9e" style={styles.inputIcon} />
              <LocalizedTextInput
                style={styles.input}
                placeholder="Enter phone number"
                placeholderTextColor="#9e9e9e"
                keyboardType="phone-pad"
                value={phone}
                onChangeText={(val) => {
                  setPhone(val);
                  setPhoneToken(null);
                  setOtpRequestId(null);
                  setOtpCode('');
                }}
              />
              {phoneChanged && !phoneToken && (
                <TouchableOpacity
                  onPress={handleRequestPhoneOtp}
                  disabled={otpBusy}
                  style={styles.inlineActionBtn}
                >
                  <LocalizedText style={styles.inlineActionText}>
                    {otpRequestId ? 'Resend' : 'Send OTP'}
                  </LocalizedText>
                </TouchableOpacity>
              )}
              {phoneChanged && phoneToken && (
                <Icon name="check-circle" size={18} color="#258B3E" />
              )}
            </View>

            {phoneChanged && otpRequestId && !phoneToken && (
              <>
                <LocalizedText style={styles.label}>Phone Verification OTP</LocalizedText>
                <View style={styles.inputWrapper}>
                  <Icon name="shield" size={18} color="#9e9e9e" style={styles.inputIcon} />
                  <LocalizedTextInput
                    style={styles.input}
                    placeholder="Enter OTP"
                    placeholderTextColor="#9e9e9e"
                    keyboardType="number-pad"
                    value={otpCode}
                    onChangeText={setOtpCode}
                  />
                  <TouchableOpacity
                    onPress={handleVerifyPhoneOtp}
                    disabled={otpBusy}
                    style={styles.inlineActionBtn}
                  >
                    <LocalizedText style={styles.inlineActionText}>Verify</LocalizedText>
                  </TouchableOpacity>
                </View>
              </>
            )}

            {/* Email */}
            <LocalizedText style={styles.label}>Email Address</LocalizedText>
            <View style={styles.inputWrapper}>
              <Icon name="mail" size={18} color="#9e9e9e" style={styles.inputIcon} />
              <LocalizedTextInput
                style={styles.input}
                placeholder="Enter email address"
                placeholderTextColor="#9e9e9e"
                keyboardType="email-address"
                autoCapitalize="none"
                value={email}
                onChangeText={setEmail}
              />
            </View>

            {(emailChanged || phoneChanged) && (
              <>
                <LocalizedText style={styles.label}>Current Password</LocalizedText>
                <View style={styles.inputWrapper}>
                  <Icon name="lock" size={18} color="#9e9e9e" style={styles.inputIcon} />
                  <LocalizedTextInput
                    style={styles.input}
                    placeholder="Enter current password to confirm"
                    placeholderTextColor="#9e9e9e"
                    secureTextEntry
                    value={currentPassword}
                    onChangeText={setCurrentPassword}
                  />
                </View>
              </>
            )}

            <LocalizedText style={styles.label}>Gender (Optional)</LocalizedText>
            <View style={styles.genderRow}>
              {(
                [
                  { id: 'male', label: 'Male' },
                  { id: 'female', label: 'Female' },
                  { id: 'other', label: 'Other' },
                  { id: 'prefer_not_to_say', label: 'Prefer not' },
                ] as { id: Gender; label: string }[]
              ).map((option) => {
                const selected = gender === option.id;
                return (
                  <TouchableOpacity
                    key={option.id}
                    style={[styles.genderChip, selected && styles.genderChipActive]}
                    onPress={() => setGender(selected ? null : option.id)}
                  >
                    <LocalizedText style={[styles.genderChipText, selected && styles.genderChipTextActive]}>
                      {option.label}
                    </LocalizedText>
                  </TouchableOpacity>
                );
              })}
            </View>

          </Animated.View>
        </ScrollView>

        {/* Save Button: a normal child now, so it lifts with the keyboard */}
        <Animated.View
          style={[
            styles.bottomBar,
            {
              paddingBottom: Math.max(insets.bottom, 16),
              opacity: buttonAnim,
              transform: [
                {
                  translateY: buttonAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [80, 0],
                  }),
                },
              ],
            },
          ]}
        >
          <TouchableOpacity
            style={[styles.saveBtn, saving && styles.saveBtnDisabled]}
            activeOpacity={0.85}
            onPress={handleSave}
            disabled={saving}
          >
            <LocalizedText style={styles.saveBtnText}>
              {saving ? 'Saving...' : 'Save Changes'}
            </LocalizedText>
          </TouchableOpacity>
        </Animated.View>
      </KeyboardAvoidingView>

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
    fontSize: 18,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 28,
    paddingBottom: 24,
  },

  label: {
    fontSize: 13,
    fontFamily: 'Poppins-SemiBold',
    color: '#1a1a1a',
    marginBottom: 10,
    marginTop: 18,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f5f6f8',
    borderRadius: 14,
    paddingHorizontal: 14,
    height: 54,
  },
  inputIcon: {
    marginRight: 12,
  },
  input: {
    flex: 1,
    fontSize: 15,
    fontFamily: 'Poppins-Regular',
    color: '#1a1a1a',
  },
  inlineActionBtn: {
    backgroundColor: '#258B3E',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    marginLeft: 8,
  },
  inlineActionText: {
    color: '#ffffff',
    fontSize: 12,
    fontFamily: 'Poppins-SemiBold',
  },
  genderRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  genderChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#f5f6f8',
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  genderChipActive: {
    backgroundColor: '#e8f5ec',
    borderColor: '#258B3E',
  },
  genderChipText: {
    fontSize: 12,
    fontFamily: 'Poppins-Medium',
    color: '#4b5563',
  },
  genderChipTextActive: {
    color: '#258B3E',
    fontFamily: 'Poppins-SemiBold',
  },
  // Bottom
  bottomBar: {
    backgroundColor: '#ffffff',
    paddingHorizontal: 20,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: '#f0f0f0',
  },
  saveBtn: {
    backgroundColor: '#258B3E',
    height: 54,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#258B3E',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 5,
  },
  saveBtnDisabled: {
    opacity: 0.7,
  },
  saveBtnText: {
    fontSize: 16,
    fontFamily: 'Poppins-Bold',
    color: '#ffffff',
  },
});

export default EditProfileScreen;