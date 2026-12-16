import React, { useState, useRef, useEffect } from 'react';
import LocalizedText from '../../../shared/i18n/LocalizedText';
import {
  View,
  StyleSheet,
  Dimensions,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Animated,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import CustomInput from '../../../shared/components/CustomInput';
import CustomButton from '../../../shared/components/CustomButton';
import Icon from '@react-native-vector-icons/feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import FloatingItems from './FloatingItems';
import { isValidIdentifier, isValidPassword } from '../utils/authValidation';
import { useFeedback } from '../../../shared/components/feedback/FeedbackProvider';
import { useAuth } from '../context/AuthContext';
import { ApiError, getApiErrorMessage } from '../../../shared/api/apiClient';

const { width, height } = Dimensions.get('window');

const LoginScreen = () => {
  const navigation = useNavigation<any>();
  const { showDialog } = useFeedback();
  const { login, logout } = useAuth();
  const insets = useSafeAreaInsets();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const pulseAnim = useRef(new Animated.Value(1)).current;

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

    return () => {
      pulseAnimation.stop();
    };
  }, [pulseAnim]);

  const handleLogin = async () => {
    const trimmedIdentifier = identifier.trim();
    if (!isValidIdentifier(trimmedIdentifier)) {
      showDialog(
        'Check email or phone',
        'Enter a valid email address or a 10-digit phone number.',
      );
      return;
    }
    if (!isValidPassword(password)) {
      showDialog('Check password', 'Password must be at least 8 characters.');
      return;
    }

    setIsLoading(true);
    try {
      const signedInUser = await login(trimmedIdentifier, password);
      if (signedInUser.role === 'customer') {
        navigation.replace('MainNavigation');
      } else if (signedInUser.role === 'delivery') {
        navigation.replace('DeliveryNavigation');
      } else {
        await logout();
        showDialog(
          'Unsupported account',
          'Please sign in with a Customer or Delivery Partner account.',
        );
      }
    } catch (error) {
      const problemCode =
        error instanceof ApiError &&
        error.details &&
        typeof error.details === 'object' &&
        'errors' in (error.details as Record<string, unknown>) &&
        typeof (error.details as { errors?: { code?: unknown } }).errors?.code === 'string'
          ? (error.details as { errors: { code: string } }).errors.code
          : undefined;
      if (problemCode === 'ACCOUNT_PENDING') {
        showDialog(
          'Approval pending',
          'Your application is still awaiting admin approval and KYC verification.',
        );
      } else if (problemCode === 'ACCOUNT_SUSPENDED') {
        showDialog(
          'Account suspended',
          'Your account is currently suspended. Contact support for help.',
        );
      } else {
        showDialog(
          'Sign in failed',
          getApiErrorMessage(error, 'Unable to sign in. Please try again.'),
        );
      }
    } finally {
      setIsLoading(false);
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
          <View style={styles.headerSection}>
            <Animated.View
              style={[styles.decorativeCircle1, { transform: [{ scale: pulseAnim }] }]}
            />
            <Animated.View
              style={[styles.decorativeCircle2, { transform: [{ scale: pulseAnim }] }]}
            />

            <FloatingItems layer="back" travelHeight={height * 0.45} />
            <View style={styles.headerContent}>
              <View style={styles.iconWrapper}>
                <Icon name="shopping-bag" size={50} color="#ffffff" />
              </View>

              <LocalizedText style={styles.welcomeTitle}>Welcome to SmartMartKart</LocalizedText>
              <LocalizedText style={styles.welcomeSubtitle}>
                Fresh groceries, snacks & daily needs at your door!
              </LocalizedText>
            </View>
            <FloatingItems layer="front" travelHeight={height * 0.45} />
          </View>

          {/* Bottom Form Section */}
          <View style={styles.bottomCard}>
            <LocalizedText style={styles.formTitle}>Login</LocalizedText>

            <CustomInput
              label="Email or 10-digit Phone"
              value={identifier}
              onChangeText={setIdentifier}
              autoCapitalize="none"
              keyboardType="email-address"
              leftComponent={<Icon name="user" size={18} color="#7a7a7a" style={styles.fieldIcon} />}
              labelLeftOffset={44}
            />

            <CustomInput
              label="Password"
              value={password}
              onChangeText={setPassword}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              leftComponent={<Icon name="lock" size={18} color="#7a7a7a" style={styles.fieldIcon} />}
              iconName={showPassword ? 'eye-off' : 'eye'}
              onIconPress={() => setShowPassword((prev) => !prev)}
              labelLeftOffset={44}
            />

            <LocalizedText
              style={styles.forgotLink}
              onPress={() => navigation.navigate('ForgotPasswordScreen')}
            >
              Forgot password?
            </LocalizedText>

            <CustomButton
              title="Sign In"
              onPress={handleLogin}
              isLoading={isLoading}
              gradientColors={['#258B3E', '#258B3E']}
              style={styles.loginButton}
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
            <LocalizedText style={styles.signupPrompt}>
              Don’t have an account?{' '}
              <LocalizedText
                style={styles.termsLink}
                onPress={() => navigation.navigate('SignupScreen')}
              >
                Sign up
              </LocalizedText>
            </LocalizedText>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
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
    height: height * 0.44,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
    position: 'relative',
    overflow: 'hidden',
    zIndex: 0,
    elevation: 0,
  },
  decorativeCircle1: {
    position: 'absolute',
    top: -width * 0.2,
    right: -width * 0.1,
    width: width * 0.8,
    height: width * 0.8,
    borderRadius: width * 0.4,
    backgroundColor: 'rgba(85, 204, 112, 0.15)',
  },
  decorativeCircle2: {
    position: 'absolute',
    bottom: 20,
    left: -width * 0.2,
    width: width * 0.6,
    height: width * 0.6,
    borderRadius: width * 0.3,
    backgroundColor: 'rgba(85, 204, 112, 0.1)',
  },
  headerContent: {
    flex: 1,
    width: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 1,
    elevation: 1,
  },
  iconWrapper: {
    width: 90,
    height: 90,
    backgroundColor: '#258B3E',
    borderRadius: 45,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
    shadowColor: '#258B3E',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.3,
    shadowRadius: 15,
    elevation: 10,
    zIndex: 2,
  },
  welcomeTitle: {
    fontSize: 26,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
    textAlign: 'center',
    marginBottom: 10,
    marginTop: 10,
    zIndex: 2,
  },
  welcomeSubtitle: {
    fontSize: 14,
    fontFamily: 'Poppins-Regular',
    color: '#7a7a7a',
    textAlign: 'center',
    paddingHorizontal: 30,
    zIndex: 2,
  },
  bottomCard: {
    position: 'relative',
    zIndex: 1,
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 40,
    borderTopRightRadius: 40,
    paddingHorizontal: 25,
    paddingTop: 24,
    paddingBottom: 22,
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
  fieldIcon: {
    marginRight: 10,
  },
  loginButton: {
    marginTop: 10,
    marginBottom: 14,
  },
  forgotLink: {
    alignSelf: 'flex-end',
    fontSize: 12,
    fontFamily: 'Poppins-SemiBold',
    color: '#258B3E',
    marginTop: 4,
    marginBottom: 6,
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
  signupPrompt: {
    fontSize: 12,
    fontFamily: 'Poppins-Regular',
    color: '#7a7a7a',
    textAlign: 'center',
    marginTop: 10,
  },
});

export default LoginScreen;
