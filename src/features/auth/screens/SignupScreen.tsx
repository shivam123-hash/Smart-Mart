import React, { useState, useRef, useEffect } from 'react';
import LocalizedText from '../../../shared/i18n/LocalizedText';
import LocalizedTextInput from '../../../shared/i18n/LocalizedTextInput';
import {
  View,
  StyleSheet,
  Dimensions,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Modal,
  Animated,
  Easing,
} from 'react-native';
import TouchableOpacity from '../../../shared/components/AnimatedTouchableOpacity';
import { useNavigation } from '@react-navigation/native';
import Icon from '@react-native-vector-icons/feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import CustomButton from '../../../shared/components/CustomButton';
import FloatingItems from './FloatingItems';
import RoleSelector, { UserRole } from '../components/RoleSelector';
import {
  isValidEmail,
  isValidName,
  isValidOtp,
  isValidPassword,
  isValidPhoneNumber,
} from '../utils/authValidation';
import { useFeedback } from '../../../shared/components/feedback/FeedbackProvider';
import { authApi, VehicleType } from '../services/authApi';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../../../shared/api/apiClient';

const { width, height } = Dimensions.get('window');

const VEHICLE_OPTIONS: { value: VehicleType; label: string }[] = [
  { value: 'bicycle', label: 'Bicycle' },
  { value: 'scooter', label: 'Scooter' },
  { value: 'motorcycle', label: 'Motorcycle' },
  { value: 'ev_scooter', label: 'EV Scooter' },
];

const SignupScreen = () => {
  const navigation = useNavigation<any>();
  const { showDialog } = useFeedback();
  const { registerCustomer } = useAuth();
  const insets = useSafeAreaInsets();

  const [fullName, setFullName] = useState('');
  const [selectedRole, setSelectedRole] = useState<UserRole>('customer');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [vehicleType, setVehicleType] = useState<VehicleType>('scooter');
  const [isLoading, setIsLoading] = useState(false);

  // OTP Modal states (6-digit OTP for Tokri customer signup)
  const [isOtpModalVisible, setIsOtpModalVisible] = useState(false);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [devOtpHint, setDevOtpHint] = useState<string | undefined>(undefined);
  const [otp, setOtp] = useState(['', '', '', '', '', '']);
  const [isVerifying, setIsVerifying] = useState(false);
  const otpInputs = useRef<any>([]);

  const pulseAnim = useRef(new Animated.Value(1)).current;
  const headerEntrance = useRef(new Animated.Value(0)).current;
  const formEntrance = useRef(new Animated.Value(0)).current;
  const iconEntrance = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const pulseAnimation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.1,
          duration: 2000,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 2000,
          useNativeDriver: true,
        }),
      ]),
    );
    pulseAnimation.start();

    const entranceAnimation = Animated.stagger(120, [
      Animated.timing(headerEntrance, {
        toValue: 1,
        duration: 450,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(formEntrance, {
        toValue: 1,
        duration: 450,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    entranceAnimation.start();
    const iconAnimation = Animated.spring(iconEntrance, {
      toValue: 1,
      friction: 6,
      tension: 55,
      useNativeDriver: true,
    });
    iconAnimation.start();

    return () => {
      pulseAnimation.stop();
      entranceAnimation.stop();
      iconAnimation.stop();
    };
  }, [pulseAnim, headerEntrance, formEntrance, iconEntrance]);

  const validateCommonFields = (): boolean => {
    if (!isValidName(fullName)) {
      showDialog('Check your name', 'Full name must be between 2 and 80 characters.');
      return false;
    }
    if (!isValidPhoneNumber(phoneNumber)) {
      showDialog('Check phone number', 'Enter a valid 10-digit phone number.');
      return false;
    }
    if (email.trim().length > 0 && !isValidEmail(email)) {
      showDialog('Check email', 'Enter a valid email address or leave it blank.');
      return false;
    }
    if (!isValidPassword(password)) {
      showDialog('Check password', 'Password must be between 8 and 128 characters.');
      return false;
    }
    return true;
  };

  const handleRequestOtp = async () => {
    if (!validateCommonFields()) {
      return;
    }

    setIsLoading(true);
    try {
      if (selectedRole === 'delivery') {
        await authApi.applyRider({
          name: fullName,
          phone: phoneNumber,
          email: email.trim() || undefined,
          password,
          vehicleType,
        });
        showDialog(
          'Application submitted',
          'Your delivery partner application is pending admin approval. You can sign in once approved.',
        );
        navigation.replace('LoginScreen');
        return;
      }

      const res = await authApi.requestOtp(phoneNumber);
      setRequestId(res.requestId);
      setDevOtpHint(res.devOtp);
      setOtp(['', '', '', '', '', '']);
      setIsOtpModalVisible(true);
    } catch (error) {
      const message =
        error instanceof ApiError
          ? error.message
          : 'Unable to connect to the server. Please try again.';
      showDialog('Signup failed', message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyAndRegister = async () => {
    const code = otp.join('');
    if (!isValidOtp(code) || !requestId) {
      showDialog('Invalid OTP', 'Enter the 6-digit verification code sent to your phone.');
      return;
    }

    setIsVerifying(true);
    try {
      const verified = await authApi.verifyOtp({
        requestId,
        phone: phoneNumber,
        otp: code,
      });
      await registerCustomer({
        registrationToken: verified.registrationToken,
        name: fullName,
        password,
        email: email.trim() || undefined,
      });
      setIsOtpModalVisible(false);
      navigation.replace('MainNavigation');
    } catch (error) {
      const message =
        error instanceof ApiError
          ? error.message
          : 'Unable to verify OTP. Please try again.';
      showDialog('Verification failed', message);
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <View style={[styles.screenContainer, { paddingTop: insets.top }]}>
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          bounces={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {/* Top Illustration/Background Section */}
          <Animated.View
            style={[
              styles.headerSection,
              {
                opacity: headerEntrance,
                transform: [
                  {
                    translateY: headerEntrance.interpolate({
                      inputRange: [0, 1],
                      outputRange: [20, 0],
                    }),
                  },
                ],
              },
            ]}
          >
            <Animated.View
              style={[styles.decorativeCircle1, { transform: [{ scale: pulseAnim }] }]}
            />
            <Animated.View
              style={[styles.decorativeCircle2, { transform: [{ scale: pulseAnim }] }]}
            />

            <FloatingItems layer="back" travelHeight={height * 0.36} />
            <View style={styles.headerContent}>
              <Animated.View
                style={[
                  styles.iconWrapper,
                  {
                    transform: [
                      {
                        scale: iconEntrance.interpolate({
                          inputRange: [0, 1],
                          outputRange: [0.65, 1],
                        }),
                      },
                    ],
                  },
                ]}
              >
                <Icon name="user-plus" size={42} color="#ffffff" />
              </Animated.View>

              <LocalizedText style={styles.welcomeTitle}>Create Account</LocalizedText>
              <LocalizedText style={styles.welcomeSubtitle}>
                {selectedRole === 'customer'
                  ? 'Join SmartMartKart for fast grocery deliveries!'
                  : 'Apply as a delivery partner and start earning!'}
              </LocalizedText>
            </View>
            <FloatingItems layer="front" travelHeight={height * 0.36} />
          </Animated.View>

          {/* Bottom Form Section */}
          <Animated.View
            style={[
              styles.bottomCard,
              {
                opacity: formEntrance,
                transform: [
                  {
                    translateY: formEntrance.interpolate({
                      inputRange: [0, 1],
                      outputRange: [32, 0],
                    }),
                  },
                ],
              },
            ]}
          >
            <LocalizedText style={styles.formTitle}>Sign Up</LocalizedText>

            <RoleSelector selectedRole={selectedRole} onRoleChange={setSelectedRole} />

            {/* Full Name */}
            <LocalizedText style={styles.inputLabel}>Full Name</LocalizedText>
            <View style={styles.inputContainer}>
              <Icon name="user" size={18} color="#7a7a7a" style={styles.inputIcon} />
              <LocalizedTextInput
                style={styles.textInput}
                placeholder="Enter your full name"
                placeholderTextColor="#9e9e9e"
                value={fullName}
                onChangeText={setFullName}
              />
            </View>

            {/* Phone Number */}
            <LocalizedText style={styles.inputLabel}>10-Digit Phone Number</LocalizedText>
            <View style={styles.inputContainer}>
              <Icon name="phone" size={18} color="#7a7a7a" style={styles.inputIcon} />
              <LocalizedTextInput
                style={styles.textInput}
                placeholder="9876543210"
                placeholderTextColor="#9e9e9e"
                keyboardType="phone-pad"
                maxLength={10}
                value={phoneNumber}
                onChangeText={(value) => setPhoneNumber(value.replace(/\D/g, '').slice(0, 10))}
              />
            </View>

            {/* Email (Optional) */}
            <LocalizedText style={styles.inputLabel}>Email (Optional)</LocalizedText>
            <View style={styles.inputContainer}>
              <Icon name="mail" size={18} color="#7a7a7a" style={styles.inputIcon} />
              <LocalizedTextInput
                style={styles.textInput}
                placeholder="name@example.com"
                placeholderTextColor="#9e9e9e"
                keyboardType="email-address"
                autoCapitalize="none"
                value={email}
                onChangeText={setEmail}
              />
            </View>

            {/* Password */}
            <LocalizedText style={styles.inputLabel}>Password (8+ characters)</LocalizedText>
            <View style={styles.inputContainer}>
              <Icon name="lock" size={18} color="#7a7a7a" style={styles.inputIcon} />
              <LocalizedTextInput
                style={styles.textInput}
                placeholder="Create a strong password"
                placeholderTextColor="#9e9e9e"
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                value={password}
                onChangeText={setPassword}
              />
              <TouchableOpacity
                onPress={() => setShowPassword((prev) => !prev)}
                style={styles.eyeButton}
              >
                <Icon name={showPassword ? 'eye-off' : 'eye'} size={18} color="#7a7a7a" />
              </TouchableOpacity>
            </View>

            {/* Vehicle Type for Rider Application */}
            {selectedRole === 'delivery' && (
              <View style={styles.vehicleSection}>
                <LocalizedText style={styles.inputLabel}>Vehicle Type</LocalizedText>
                <View style={styles.vehicleGrid}>
                  {VEHICLE_OPTIONS.map((option) => {
                    const selected = vehicleType === option.value;
                    return (
                      <TouchableOpacity
                        key={option.value}
                        style={[styles.vehicleChip, selected && styles.vehicleChipSelected]}
                        onPress={() => setVehicleType(option.value)}
                      >
                        <LocalizedText
                          style={[
                            styles.vehicleChipText,
                            selected && styles.vehicleChipTextSelected,
                          ]}
                        >
                          {option.label}
                        </LocalizedText>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}

            <CustomButton
              title={selectedRole === 'customer' ? 'Send OTP' : 'Submit Rider Application'}
              onPress={handleRequestOtp}
              isLoading={isLoading}
              gradientColors={['#258B3E', '#258B3E']}
              style={styles.signupButton}
            />

            <LocalizedText style={styles.termsText}>
              By continuing, you agree to our{' '}
              <LocalizedText
                style={styles.termsLink}
                onPress={() => navigation.navigate('TermsOfServiceScreen')}
              >
                Terms of Service
              </LocalizedText>
              {' '}and{' '}
              <LocalizedText
                style={styles.termsLink}
                onPress={() => navigation.navigate('PrivacyPolicyScreen')}
              >
                Privacy Policy
              </LocalizedText>
            </LocalizedText>
            <LocalizedText style={styles.loginPrompt}>
              Already have an account?{' '}
              <LocalizedText style={styles.termsLink} onPress={() => navigation.goBack()}>
                Log in
              </LocalizedText>
            </LocalizedText>
          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* 6-Digit OTP Modal */}
      <Modal visible={isOtpModalVisible} animationType="fade" transparent={true}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.otpModalOverlay}
        >
          <View style={styles.otpModalContent}>
            <TouchableOpacity
              style={styles.otpCloseButton}
              onPress={() => setIsOtpModalVisible(false)}
            >
              <Icon name="x" size={20} color="#7a7a7a" />
            </TouchableOpacity>

            <LocalizedText style={styles.otpTitle}>Verify Phone</LocalizedText>
            <LocalizedText style={styles.otpSubtitle}>
              Enter the 6-digit code sent to {phoneNumber}
            </LocalizedText>
            {devOtpHint ? (
              <LocalizedText style={styles.devOtpHint}>Dev OTP: {devOtpHint}</LocalizedText>
            ) : null}

            <View style={styles.otpInputContainer}>
              {[0, 1, 2, 3, 4, 5].map((index) => (
                <LocalizedTextInput
                  key={index}
                  ref={(ref: any) => {
                    otpInputs.current[index] = ref;
                  }}
                  style={[styles.otpInput, otp[index] ? styles.otpInputFilled : null]}
                  keyboardType="number-pad"
                  maxLength={1}
                  value={otp[index]}
                  onChangeText={(text) => {
                    const newOtp = [...otp];
                    newOtp[index] = text.replace(/\D/g, '').slice(0, 1);
                    setOtp(newOtp);

                    if (newOtp[index] && index < 5) {
                      otpInputs.current[index + 1]?.focus();
                    }
                  }}
                  onKeyPress={({ nativeEvent }) => {
                    if (nativeEvent.key === 'Backspace' && !otp[index] && index > 0) {
                      otpInputs.current[index - 1]?.focus();
                      const newOtp = [...otp];
                      newOtp[index - 1] = '';
                      setOtp(newOtp);
                    }
                  }}
                />
              ))}
            </View>

            <TouchableOpacity
              style={styles.verifyButton}
              onPress={handleVerifyAndRegister}
              disabled={isVerifying}
            >
              <LocalizedText style={styles.verifyButtonText}>
                {isVerifying ? 'Verifying...' : 'Verify & Create Account'}
              </LocalizedText>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleRequestOtp}
              disabled={isLoading || isVerifying}
              style={styles.resendButton}
            >
              <LocalizedText style={styles.resendText}>Resend OTP</LocalizedText>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  screenContainer: {
    flex: 1,
    backgroundColor: '#ebf7ed',
  },
  container: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'space-between',
    paddingBottom: 8,
  },
  headerSection: {
    height: height * 0.34,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
    position: 'relative',
    overflow: 'hidden',
  },
  decorativeCircle1: {
    position: 'absolute',
    top: -width * 0.2,
    right: -width * 0.1,
    width: width * 0.75,
    height: width * 0.75,
    borderRadius: width * 0.375,
    backgroundColor: 'rgba(85, 204, 112, 0.15)',
  },
  decorativeCircle2: {
    position: 'absolute',
    bottom: 20,
    left: -width * 0.2,
    width: width * 0.55,
    height: width * 0.55,
    borderRadius: width * 0.275,
    backgroundColor: 'rgba(85, 204, 112, 0.1)',
  },
  headerContent: {
    flex: 1,
    width: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 1,
  },
  iconWrapper: {
    width: 82,
    height: 82,
    backgroundColor: '#258B3E',
    borderRadius: 41,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
    shadowColor: '#258B3E',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.3,
    shadowRadius: 15,
    elevation: 10,
  },
  welcomeTitle: {
    fontSize: 24,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
    textAlign: 'center',
    marginBottom: 6,
  },
  welcomeSubtitle: {
    fontSize: 13,
    fontFamily: 'Poppins-Regular',
    color: '#7a7a7a',
    textAlign: 'center',
    paddingHorizontal: 24,
  },
  bottomCard: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 40,
    borderTopRightRadius: 40,
    paddingHorizontal: 25,
    paddingTop: 22,
    paddingBottom: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -5 },
    shadowOpacity: 0.05,
    shadowRadius: 15,
    elevation: 10,
  },
  formTitle: {
    fontSize: 22,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
    marginBottom: 14,
  },
  inputLabel: {
    fontSize: 13,
    fontFamily: 'Poppins-Medium',
    color: '#1a1a1a',
    marginBottom: 6,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8faf9',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e8e8e8',
    paddingHorizontal: 14,
    marginBottom: 12,
    height: 50,
  },
  inputIcon: {
    marginRight: 10,
  },
  textInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: 'Poppins-Regular',
    color: '#1a1a1a',
  },
  eyeButton: {
    paddingLeft: 8,
    paddingVertical: 4,
  },
  vehicleSection: {
    marginBottom: 8,
  },
  vehicleGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  vehicleChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e8e8e8',
    backgroundColor: '#f8faf9',
  },
  vehicleChipSelected: {
    borderColor: '#258B3E',
    backgroundColor: '#ebf7ed',
  },
  vehicleChipText: {
    fontSize: 12,
    fontFamily: 'Poppins-Medium',
    color: '#555555',
  },
  vehicleChipTextSelected: {
    color: '#258B3E',
    fontFamily: 'Poppins-SemiBold',
  },
  signupButton: {
    marginTop: 8,
    marginBottom: 14,
  },
  termsText: {
    fontSize: 11,
    fontFamily: 'Poppins-Regular',
    color: '#7a7a7a',
    textAlign: 'center',
    lineHeight: 16,
  },
  termsLink: {
    color: '#258B3E',
    fontFamily: 'Poppins-SemiBold',
  },
  loginPrompt: {
    fontSize: 12,
    fontFamily: 'Poppins-Regular',
    color: '#7a7a7a',
    textAlign: 'center',
    marginTop: 10,
  },
  otpModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  otpModalContent: {
    width: '100%',
    backgroundColor: '#ffffff',
    borderRadius: 24,
    padding: 24,
    alignItems: 'center',
    position: 'relative',
  },
  otpCloseButton: {
    position: 'absolute',
    top: 16,
    right: 16,
    padding: 4,
  },
  otpTitle: {
    fontSize: 20,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
    marginBottom: 6,
  },
  otpSubtitle: {
    fontSize: 13,
    fontFamily: 'Poppins-Regular',
    color: '#7a7a7a',
    textAlign: 'center',
    marginBottom: 8,
  },
  devOtpHint: {
    fontSize: 12,
    fontFamily: 'Poppins-SemiBold',
    color: '#258B3E',
    marginBottom: 12,
  },
  otpInputContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
    marginVertical: 16,
    gap: 6,
  },
  otpInput: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#e0e0e0',
    textAlign: 'center',
    fontSize: 18,
    fontFamily: 'Poppins-SemiBold',
    color: '#1a1a1a',
    backgroundColor: '#f9f9f9',
  },
  otpInputFilled: {
    borderColor: '#258B3E',
    backgroundColor: '#f4fbf6',
  },
  verifyButton: {
    width: '100%',
    height: 48,
    borderRadius: 14,
    backgroundColor: '#258B3E',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 4,
  },
  verifyButtonText: {
    fontSize: 15,
    fontFamily: 'Poppins-SemiBold',
    color: '#ffffff',
  },
  resendButton: {
    marginTop: 14,
    paddingVertical: 4,
  },
  resendText: {
    fontSize: 13,
    fontFamily: 'Poppins-SemiBold',
    color: '#258B3E',
  },
});

export default SignupScreen;
