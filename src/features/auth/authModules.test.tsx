import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn().mockResolvedValue(null),
    setItem: jest.fn().mockResolvedValue(undefined),
    removeItem: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('socket.io-client', () => ({
  io: jest.fn(() => ({
    connected: false,
    connect: jest.fn(),
    disconnect: jest.fn(),
    removeAllListeners: jest.fn(),
    on: jest.fn(),
    onAny: jest.fn(),
    emit: jest.fn(),
  })),
}));

jest.mock('@react-native-vector-icons/feather', () => 'Icon');

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaProvider: ({ children }: any) => children,
}));

jest.mock('react-native-biometrics', () =>
  jest.fn().mockImplementation(() => ({
    isSensorAvailable: jest.fn().mockResolvedValue({ available: true }),
    simplePrompt: jest.fn().mockResolvedValue({ success: true }),
  })),
);

const mockNav = {
  navigate: jest.fn(),
  replace: jest.fn(),
  goBack: jest.fn(),
  reset: jest.fn(),
};

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNav,
}));

import { LocalizationProvider } from '../../shared/i18n/LocalizationProvider';
import { FeedbackProvider } from '../../shared/components/feedback/FeedbackProvider';
import CustomButton from '../../shared/components/CustomButton';
import CustomInput from '../../shared/components/CustomInput';
import { AuthProvider, useAuth } from './context/AuthContext';
import { BiometricLockProvider, useBiometricLock } from './biometrics/BiometricLockProvider';
import { authApi } from './services/authApi';
import OnboardingCard from './components/OnboardingCard';
import RoleSelector from './components/RoleSelector';
import FloatingItems from './screens/FloatingItems';
import SplashScreen from './screens/SplashScreen';
import OnboardingScreen from './screens/OnboardingScreen';
import LoginScreen from './screens/LoginScreen';
import ForgotPasswordScreen from './screens/ForgotPasswordScreen';
import SignupScreen from './screens/SignupScreen';

describe('Smart-Mart Auth Modules (A-Z)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });

  afterEach(() => {
    act(() => {
      jest.runOnlyPendingTimers();
    });
    jest.useRealTimers();
  });

  it('exercises AuthContext login, restore, refreshProfile, switchRole, applyToDeliver, logout, and deleteAccount', async () => {
    let authCtx: ReturnType<typeof useAuth> | null = null;
    const customerUser = { id: 'u1', name: 'Aman', role: 'customer' as const, phone: '9999999999' };
    const deliveryUser = { id: 'u1', name: 'Aman', role: 'delivery' as const, phone: '9999999999' };

    jest.spyOn(authApi, 'login').mockResolvedValue({ accessToken: 'at-1', user: customerUser });
    jest.spyOn(authApi, 'refresh').mockResolvedValue('at-2');
    jest.spyOn(authApi, 'me').mockResolvedValue(customerUser);
    jest.spyOn(authApi, 'switchRole').mockResolvedValue({ accessToken: 'at-3', user: deliveryUser });
    jest.spyOn(authApi, 'applyToDeliver').mockResolvedValue({
      status: 'pending',
      vehicleType: 'motorcycle',
      submittedAt: '2026-12-17',
    } as any);
    jest.spyOn(authApi, 'logout').mockResolvedValue(undefined);
    jest.spyOn(authApi, 'deleteAccount').mockResolvedValue(undefined);

    const Harness = () => {
      authCtx = useAuth();
      return null;
    };

    await act(async () => {
      ReactTestRenderer.create(
        <AuthProvider>
          <Harness />
        </AuthProvider>,
      );
    });

    await act(async () => {
      await authCtx!.login('9999999999', 'Secret@123');
    });
    expect(authCtx!.isAuthenticated).toBe(true);
    expect(authCtx!.user?.id).toBe('u1');

    await act(async () => {
      await authCtx!.restore();
      await authCtx!.refreshProfile({ ...customerUser, name: 'Aman Updated' });
      await authCtx!.applyToDeliver('motorcycle');
      await authCtx!.switchRole('delivery');
      await authCtx!.logout();
    });
    expect(authCtx!.isAuthenticated).toBe(false);

    await act(async () => {
      await authCtx!.deleteAccount('Secret@123');
    });
    expect(authApi.deleteAccount).toHaveBeenCalledWith('Secret@123');
  });

  it('renders auth components and all auth screens cleanly', async () => {
    let bioCtx: ReturnType<typeof useBiometricLock> | null = null;
    const BioHarness = () => {
      bioCtx = useBiometricLock();
      return null;
    };

    let renderer!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = ReactTestRenderer.create(
        <LocalizationProvider>
          <FeedbackProvider>
            <AuthProvider>
              <BiometricLockProvider>
                <BioHarness />
                <OnboardingCard
                  title="Fresh Groceries"
                  description="Delivered fast"
                  image={1}
                  currentIndex={0}
                  onNext={jest.fn()}
                  onSkip={jest.fn()}
                />
                <RoleSelector selectedRole="customer" onRoleChange={jest.fn()} />
                <FloatingItems layer="front" travelHeight={300} />
                <SplashScreen navigation={mockNav} />
                <OnboardingScreen navigation={mockNav} />
                <LoginScreen />
                <ForgotPasswordScreen navigation={mockNav} />
                <SignupScreen />
              </BiometricLockProvider>
            </AuthProvider>
          </FeedbackProvider>
        </LocalizationProvider>,
      );
    });

    expect(renderer.root).toBeTruthy();
    expect(bioCtx).toBeTruthy();

    act(() => {
      jest.advanceTimersByTime(3000);
    });
  });

  it('exercises LoginScreen and ForgotPasswordScreen validation and submit flows', async () => {
    const loginSpy = jest
      .spyOn(authApi, 'login')
      .mockResolvedValue({ accessToken: 'tok', user: { id: 'u1', name: 'Aman', role: 'customer' } });
    const reqOtpSpy = jest
      .spyOn(authApi, 'requestPasswordResetOtp')
      .mockResolvedValue({ requestId: 'req-1', expiresInSec: 300, devOtp: '123456' });
    const resetSpy = jest
      .spyOn(authApi, 'resetPassword')
      .mockResolvedValue({ reset: true });

    let loginTree!: ReactTestRenderer.ReactTestRenderer;
    let forgotTree!: ReactTestRenderer.ReactTestRenderer;
    await act(async () => {
      loginTree = ReactTestRenderer.create(
        <LocalizationProvider>
          <FeedbackProvider>
            <AuthProvider>
              <LoginScreen />
            </AuthProvider>
          </FeedbackProvider>
        </LocalizationProvider>,
      );
      forgotTree = ReactTestRenderer.create(
        <LocalizationProvider>
          <FeedbackProvider>
            <ForgotPasswordScreen navigation={mockNav} />
          </FeedbackProvider>
        </LocalizationProvider>,
      );
    });

    const inputs = loginTree.root.findAllByType(CustomInput);
    act(() => {
      inputs[0].props.onChangeText('9876543210');
      inputs[1].props.onChangeText('Secret@123');
    });
    const loginBtn = loginTree.root.findByType(CustomButton);
    await act(async () => {
      await loginBtn.props.onPress();
    });
    expect(loginSpy).toHaveBeenCalledWith('9876543210', 'Secret@123');

    const forgotInputs = forgotTree.root.findAllByType(CustomInput);
    act(() => {
      forgotInputs[0].props.onChangeText('9876543210');
    });
    const sendOtpBtn = forgotTree.root.findByType(CustomButton);
    await act(async () => {
      await sendOtpBtn.props.onPress();
    });
    expect(reqOtpSpy).toHaveBeenCalledWith('9876543210');

    // Advance after requestId is set and reset password
    const resetInputs = forgotTree.root.findAllByType(CustomInput);
    act(() => {
      resetInputs[1].props.onChangeText('123456');
      resetInputs[2].props.onChangeText('NewSecret@123');
    });
    const resetButtons = forgotTree.root.findAllByType(CustomButton);
    const resetBtn =
      resetButtons.find((b) => String(b.props.title).toLowerCase().includes('reset')) ||
      resetButtons[resetButtons.length - 1];
    await act(async () => {
      await resetBtn.props.onPress();
    });
    expect(resetSpy).toHaveBeenCalled();
  });
});
