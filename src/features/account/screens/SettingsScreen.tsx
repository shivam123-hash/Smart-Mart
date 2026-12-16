import React, { useState, useRef, useEffect } from 'react';
import LocalizedText from '../../../shared/i18n/LocalizedText';
import LocalizedTextInput from '../../../shared/i18n/LocalizedTextInput';
import { View, StyleSheet, ScrollView, StatusBar, Animated, Easing, Modal, TouchableWithoutFeedback, Dimensions, Text as NativeText, KeyboardAvoidingView, Platform } from 'react-native';
import TouchableOpacity from '../../../shared/components/AnimatedTouchableOpacity';
import BackButton from '../../../shared/components/BackButton';
import Icon from '@react-native-vector-icons/feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  DEFAULT_LANGUAGE,
  SUPPORTED_LANGUAGES,
} from '../../../shared/i18n/languages';
import { useLocalization } from '../../../shared/i18n/LocalizationProvider';
import { useFeedback } from '../../../shared/components/feedback/FeedbackProvider';
import { useBiometricLock } from '../../auth/biometrics/BiometricLockProvider';
import { useAuth } from '../../auth/context/AuthContext';
import { getApiErrorMessage } from '../../../shared/api/apiClient';
import { notificationsApi, type NotificationPreferences } from '../services/notificationsApi';
import { profileApi } from '../services/profileApi';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

const APP_VERSION = '1.0.0';
/* ------------------------------ TOGGLE ------------------------------ */

const Toggle = ({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) => {
  const anim = useRef(new Animated.Value(value ? 1 : 0)).current;

  useEffect(() => {
    Animated.spring(anim, {
      toValue: value ? 1 : 0,
      friction: 8,
      tension: 80,
      useNativeDriver: true,
    }).start();
  }, [anim, value]);

  return (
    <TouchableOpacity
      activeOpacity={0.9}
      onPress={() => onChange(!value)}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
    >
      <View style={styles.toggleTrack}>
        <Animated.View style={[styles.toggleTrackOn, { opacity: anim }]} />
        <Animated.View
          style={[
            styles.toggleThumb,
            {
              transform: [
                {
                  translateX: anim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, 20],
                  }),
                },
              ],
            },
          ]}
        />
      </View>
    </TouchableOpacity>
  );
};

/* ---------------------------- BOTTOM SHEET ---------------------------- */

const BottomSheet = ({
  visible,
  onClose,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) => {
  const insets = useSafeAreaInsets();
  const slide = useRef(new Animated.Value(SCREEN_HEIGHT)).current;
  const backdrop = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      Animated.parallel([
        Animated.spring(slide, {
          toValue: 0,
          friction: 9,
          tension: 65,
          useNativeDriver: true,
        }),
        Animated.timing(backdrop, {
          toValue: 1,
          duration: 280,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(slide, {
          toValue: SCREEN_HEIGHT,
          duration: 260,
          useNativeDriver: true,
        }),
        Animated.timing(backdrop, {
          toValue: 0,
          duration: 240,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [backdrop, slide, visible]);

  return (
    <Modal transparent visible={visible} animationType="none" statusBarTranslucent>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
      <View style={styles.sheetContainer}>
        <TouchableWithoutFeedback onPress={onClose}>
          <Animated.View
            style={[
              styles.sheetBackdrop,
              {
                opacity: backdrop.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, 0.5],
                }),
              },
            ]}
          />
        </TouchableWithoutFeedback>

        <Animated.View
          style={[
            styles.sheet,
            {
              paddingBottom: insets.bottom + 20,
              transform: [{ translateY: slide }],
            },
          ]}
        >
          <View style={styles.sheetHandle} />
          {children}
        </Animated.View>
      </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

/* ------------------------------ SCREEN ------------------------------ */

const SettingsScreen = ({ navigation }: any) => {
  const insets = useSafeAreaInsets();
  const { language, setLanguage, t } = useLocalization();
  const { showDialog, showToast } = useFeedback();
  const { isAuthenticated, deleteAccount } = useAuth();
  const { enabled: biometric, setEnabled: setBiometric } = useBiometricLock();

  // Settings state
  const [pushEnabled, setPushEnabled] = useState(true);
  const [emailEnabled, setEmailEnabled] = useState(true);
  const [smsEnabled, setSmsEnabled] = useState(true);
  const [orderUpdates, setOrderUpdates] = useState(true);
  const [offersEnabled, setOffersEnabled] = useState(true);
  // Sheets
  const [showLanguage, setShowLanguage] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);

  // Animations
  const headerAnim = useRef(new Animated.Value(0)).current;
  const sectionAnims = useRef([0, 1, 2, 3].map(() => new Animated.Value(0))).current;

  useEffect(() => {
    Animated.timing(headerAnim, {
      toValue: 1,
      duration: 380,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();

    Animated.stagger(
      90,
      sectionAnims.map((anim) =>
        Animated.timing(anim, {
          toValue: 1,
          duration: 420,
          delay: 140,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        })
      )
    ).start();
  }, [headerAnim, sectionAnims]);

  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    notificationsApi
      .getPreferences()
      .then((prefs) => {
        if (!active) return;
        setPushEnabled(Boolean(prefs.push));
        setEmailEnabled(Boolean(prefs.email));
        setSmsEnabled(Boolean(prefs.sms));
        setOrderUpdates(Boolean(prefs.orderUpdates));
        setOffersEnabled(Boolean(prefs.offers));
      })
      .catch((error: unknown) => {
        if (active) {
          showToast(getApiErrorMessage(error, 'Could not load notification preferences.'), 'error');
        }
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated, showToast]);

  const handleTogglePreference = (
    key: keyof NotificationPreferences,
    value: boolean,
  ) => {
    const setters: Record<keyof NotificationPreferences, React.Dispatch<React.SetStateAction<boolean>>> = {
      push: setPushEnabled,
      email: setEmailEnabled,
      sms: setSmsEnabled,
      orderUpdates: setOrderUpdates,
      offers: setOffersEnabled,
    };
    const values: NotificationPreferences = {
      push: pushEnabled,
      email: emailEnabled,
      sms: smsEnabled,
      orderUpdates,
      offers: offersEnabled,
    };
    const setter = setters[key];
    const previous = values[key];
    setter(value);
    if (isAuthenticated) {
      notificationsApi.updatePreferences({ [key]: value }).catch((error: unknown) => {
        setter(previous);
        showToast(getApiErrorMessage(error, 'Could not update notification preferences.'), 'error');
      });
    }
  };

  const sectionStyle = (index: number) => ({
    opacity: sectionAnims[index],
    transform: [
      {
        translateY: sectionAnims[index].interpolate({
          inputRange: [0, 1],
          outputRange: [24, 0],
        }),
      },
    ],
  });

  const currentLanguage =
    SUPPORTED_LANGUAGES.find((supportedLanguage) => supportedLanguage.code === language) ??
    SUPPORTED_LANGUAGES.find(
      (supportedLanguage) => supportedLanguage.code === DEFAULT_LANGUAGE,
    )!;

  const handleDeleteAccount = async () => {
    if (!deletePassword) {
      showDialog('Password required', 'Enter your current password to confirm account deletion.');
      return;
    }

    setIsDeleting(true);
    try {
      await deleteAccount(deletePassword);
      setShowDelete(false);
      setDeletePassword('');
      navigation.reset({ index: 0, routes: [{ name: 'LoginScreen' }] });
      showToast('Your account has been deleted.', 'success');
    } catch (error) {
      showDialog(
        'Unable to delete account',
        error instanceof Error ? error.message : 'Please try again.',
      );
    } finally {
      setIsDeleting(false);
    }
  };

  /* ---- row builders ---- */

  const renderToggleRow = (
    icon: string,
    color: string,
    title: string,
    subtitle: string,
    value: boolean,
    onChange: (v: boolean) => void,
    isLast = false
  ) => (
    <View style={[styles.row, !isLast && styles.rowDivider]}>
      <View style={[styles.rowIcon, { backgroundColor: `${color}15` }]}>
        <Icon name={icon as any} size={20} color={color} />
      </View>
      <View style={styles.rowText}>
        <LocalizedText style={styles.rowTitle}>{title}</LocalizedText>
        <LocalizedText style={styles.rowSubtitle}>{subtitle}</LocalizedText>
      </View>
      <Toggle value={value} onChange={onChange} />
    </View>
  );

  const renderLinkRow = (
    icon: string,
    color: string,
    title: string,
    subtitle: string,
    onPress: () => void,
    isLast = false,
    trailing?: string
  ) => (
    <TouchableOpacity
      style={[styles.row, !isLast && styles.rowDivider]}
      activeOpacity={0.75}
      onPress={onPress}
    >
      <View style={[styles.rowIcon, { backgroundColor: `${color}15` }]}>
        <Icon name={icon as any} size={20} color={color} />
      </View>
      <View style={styles.rowText}>
        <LocalizedText style={styles.rowTitle}>{title}</LocalizedText>
        <LocalizedText style={styles.rowSubtitle}>{subtitle}</LocalizedText>
      </View>
      {trailing ? <LocalizedText style={styles.rowTrailing}>{trailing}</LocalizedText> : null}
      <Icon name="chevron-right" size={20} color="#c0c0c0" />
    </TouchableOpacity>
  );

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
        <LocalizedText style={styles.headerTitle}>Settings</LocalizedText>
        <View style={{ width: 40 }} />
      </Animated.View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: insets.bottom + 30 },
        ]}
      >
        {/* General */}
        <Animated.View style={sectionStyle(0)}>
          <LocalizedText style={styles.sectionTitle}>General</LocalizedText>
          <View style={styles.card}>
            {renderLinkRow(
              'globe',
              '#4A90E2',
              'Language',
              'Choose your app language',
              () => setShowLanguage(true),
              true,
              currentLanguage.nativeName
            )}
          </View>
        </Animated.View>

        {/* Notifications */}
        <Animated.View style={sectionStyle(1)}>
          <LocalizedText style={styles.sectionTitle}>Notifications</LocalizedText>
          <View style={styles.card}>
            {renderToggleRow(
              'bell',
              '#F39C12',
              'Push Notifications',
              'Allow alerts on this device',
              pushEnabled,
              (val) => handleTogglePreference('push', val)
            )}
            {renderToggleRow(
              'package',
              '#258B3E',
              'Order Updates',
              'Status, delivery and refunds',
              orderUpdates,
              (val) => handleTogglePreference('orderUpdates', val)
            )}
            {renderToggleRow(
              'mail',
              '#3498DB',
              'Email Notifications',
              'Order receipts and announcements',
              emailEnabled,
              (val) => handleTogglePreference('email', val)
            )}
            {renderToggleRow(
              'message-square',
              '#16A085',
              'SMS Alerts',
              'Critical delivery OTP & updates',
              smsEnabled,
              (val) => handleTogglePreference('sms', val)
            )}
            {renderToggleRow(
              'tag',
              '#FF6B6B',
              'Offers & Promotions',
              'Deals and discount codes',
              offersEnabled,
              (val) => handleTogglePreference('offers', val),
              true
            )}
          </View>
        </Animated.View>

        {/* Privacy & Security */}
        <Animated.View style={sectionStyle(2)}>
          <LocalizedText style={styles.sectionTitle}>Privacy & Security</LocalizedText>
          <View style={styles.card}>
            {renderToggleRow(
              'unlock',
              '#9B59B6',
              'Biometric Lock',
              'Require biometrics or device passcode to open',
              biometric,
              setBiometric
            )}
            {renderLinkRow(
              'shield',
              '#7F8C8D',
              'Privacy Policy',
              'How we handle your data',
              () => navigation.navigate('PrivacyPolicyScreen')
            )}
            {renderLinkRow(
              'file-text',
              '#7F8C8D',
              'Terms of Service',
              'Rules for using the app',
              () => navigation.navigate('TermsOfServiceScreen')
            )}
          </View>
        </Animated.View>

        {/* Account / danger */}
        <Animated.View style={sectionStyle(3)}>
          <TouchableOpacity
            style={styles.deleteBtn}
            activeOpacity={0.85}
            onPress={() => setShowDelete(true)}
          >
            <Icon name="trash-2" size={18} color="#ff4d4f" style={{ marginRight: 10 }} />
            <LocalizedText style={styles.deleteText}>Delete Account</LocalizedText>
          </TouchableOpacity>

          <LocalizedText style={styles.versionText}>App Version {APP_VERSION}</LocalizedText>
        </Animated.View>
      </ScrollView>

      {/* ==================== LANGUAGE SHEET ==================== */}
      <BottomSheet visible={showLanguage} onClose={() => setShowLanguage(false)}>
        <LocalizedText style={styles.sheetHeading}>Select Language</LocalizedText>
        <LocalizedText style={styles.sheetSubheading}>Pick the language you are most comfortable with</LocalizedText>

        {SUPPORTED_LANGUAGES.map((lang) => {
          const selected = lang.code === language;
          return (
            <TouchableOpacity
              key={lang.code}
              style={[styles.langRow, selected && styles.langRowSelected]}
              activeOpacity={0.85}
              onPress={() => {
                void setLanguage(lang.code)
                  .then(() => {
                    if (isAuthenticated && (lang.code === 'en' || lang.code === 'hi')) {
                      void profileApi.updateProfile({ language: lang.code }).catch(() => {});
                    }
                    setShowLanguage(false);
                  })
                  .catch((error: unknown) => {
                    console.error('Unable to update the app language.', error);
                    showDialog(
                      t('Unable to change language'),
                      t('Please try again.'),
                    );
                  });
              }}
            >
              <View style={[styles.radioOuter, selected && styles.radioOuterSelected]}>
                {selected && <View style={styles.radioInner} />}
              </View>
              <View style={{ flex: 1 }}>
                <LocalizedText style={styles.langNative}>{lang.nativeName}</LocalizedText>
                <NativeText style={styles.langLabel}>{lang.label}</NativeText>
              </View>
              {selected && <Icon name="check" size={18} color="#258B3E" />}
            </TouchableOpacity>
          );
        })}
      </BottomSheet>

      {/* ==================== DELETE ACCOUNT SHEET ==================== */}
      <BottomSheet
        visible={showDelete}
        onClose={() => {
          setShowDelete(false);
          setDeletePassword('');
        }}
      >
        <View style={styles.deleteIconWrapper}>
          <Icon name="trash-2" size={28} color="#ff4d4f" />
        </View>
        <LocalizedText style={styles.sheetTitleCenter}>Delete Account?</LocalizedText>
        <LocalizedText style={styles.sheetTextCenter}>
          Your profile and saved data will be removed. Required order and payment records are
          retained with identifying details removed. Active orders must be completed or cancelled
          first. This cannot be undone.
        </LocalizedText>
        <LocalizedTextInput
          style={styles.deletePassword}
          placeholder="Current password"
          value={deletePassword}
          onChangeText={setDeletePassword}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          editable={!isDeleting}
          accessibilityLabel="Current password"
        />

        <TouchableOpacity
          style={[styles.deleteConfirmBtn, isDeleting && styles.deleteConfirmBtnDisabled]}
          activeOpacity={0.85}
          onPress={handleDeleteAccount}
          disabled={isDeleting}
        >
          <LocalizedText style={styles.deleteConfirmBtnText}>
            {isDeleting ? 'Deleting...' : 'Yes, Delete'}
          </LocalizedText>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.sheetCancelBtn}
          activeOpacity={0.8}
          onPress={() => {
            setShowDelete(false);
            setDeletePassword('');
          }}
          disabled={isDeleting}
        >
          <LocalizedText style={styles.sheetCancelBtnText}>Cancel</LocalizedText>
        </TouchableOpacity>
      </BottomSheet>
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
    alignItems: 'flex-start',
  },
  headerTitle: {
    fontSize: 18,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 20,
  },
  sectionTitle: {
    fontSize: 16,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
    marginBottom: 14,
  },

  // Card + rows
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 20,
    marginBottom: 24,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  rowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#f0f0f0',
  },
  rowIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14,
  },
  rowText: {
    flex: 1,
    paddingRight: 8,
  },
  rowTitle: {
    fontSize: 15,
    fontFamily: 'Poppins-SemiBold',
    color: '#1a1a1a',
    marginBottom: 2,
  },
  rowSubtitle: {
    fontSize: 12,
    fontFamily: 'Poppins-Regular',
    color: '#9e9e9e',
  },
  rowTrailing: {
    fontSize: 13,
    fontFamily: 'Poppins-Medium',
    color: '#7a7a7a',
    marginRight: 6,
  },

  // Toggle
  toggleTrack: {
    width: 48,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#e0e0e0',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  toggleTrackOn: {
    ...StyleSheet.absoluteFill,
    borderRadius: 14,
    backgroundColor: '#258B3E',
  },
  toggleThumb: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#ffffff',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
    elevation: 2,
  },

  // Delete button
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 16,
    paddingVertical: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#ffe0e0',
  },
  deleteText: {
    fontSize: 15,
    fontFamily: 'Poppins-SemiBold',
    color: '#ff4d4f',
  },
  versionText: {
    textAlign: 'center',
    fontSize: 12,
    fontFamily: 'Poppins-Regular',
    color: '#b0b0b0',
    marginBottom: 10,
  },

  // Sheet
  sheetContainer: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheetBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#000',
  },
  sheet: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 24,
    paddingTop: 12,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#e0e0e0',
    alignSelf: 'center',
    marginBottom: 20,
  },
  sheetHeading: {
    fontSize: 20,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
  },
  sheetSubheading: {
    fontSize: 13,
    fontFamily: 'Poppins-Regular',
    color: '#9e9e9e',
    marginTop: 2,
    marginBottom: 18,
  },

  // Language rows
  langRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: '#f0f2f5',
    marginBottom: 12,
  },
  langRowSelected: {
    borderColor: '#258B3E',
    backgroundColor: '#f9fdf9',
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#c8c8c8',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14,
  },
  radioOuterSelected: {
    borderColor: '#258B3E',
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#258B3E',
  },
  langNative: {
    fontSize: 15,
    fontFamily: 'Poppins-SemiBold',
    color: '#1a1a1a',
  },
  langLabel: {
    fontSize: 12,
    fontFamily: 'Poppins-Regular',
    color: '#9e9e9e',
    marginTop: 1,
  },

  // Delete sheet
  deleteIconWrapper: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(255, 77, 79, 0.1)',
    justifyContent: 'center',
    alignItems: 'center',
    alignSelf: 'center',
    marginBottom: 16,
  },
  sheetTitleCenter: {
    fontSize: 20,
    fontFamily: 'Poppins-Bold',
    color: '#1a1a1a',
    textAlign: 'center',
    marginBottom: 8,
  },
  sheetTextCenter: {
    fontSize: 14,
    fontFamily: 'Poppins-Regular',
    color: '#7a7a7a',
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 16,
  },
  deletePassword: {
    height: 50,
    borderWidth: 1,
    borderColor: '#dedede',
    borderRadius: 14,
    paddingHorizontal: 14,
    marginBottom: 18,
    color: '#222222',
    fontSize: 14,
    fontFamily: 'Poppins-Regular',
  },
  deleteConfirmBtn: {
    backgroundColor: '#ff4d4f',
    height: 52,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  deleteConfirmBtnDisabled: {
    opacity: 0.6,
  },
  deleteConfirmBtnText: {
    fontSize: 16,
    fontFamily: 'Poppins-Bold',
    color: '#ffffff',
  },
  sheetCancelBtn: {
    height: 48,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sheetCancelBtnText: {
    fontSize: 15,
    fontFamily: 'Poppins-Medium',
    color: '#7a7a7a',
  },
});

export default SettingsScreen;