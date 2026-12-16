import React, { useState, useRef, useEffect } from 'react';
import LocalizedText from '../../../shared/i18n/LocalizedText';
import LocalizedTextInput from '../../../shared/i18n/LocalizedTextInput';
import { View, StyleSheet, ScrollView, StatusBar, Animated, Platform, KeyboardAvoidingView } from 'react-native';
import TouchableOpacity from '../../../shared/components/AnimatedTouchableOpacity';
import BackButton from '../../../shared/components/BackButton';
import Icon from '@react-native-vector-icons/feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../auth/context/AuthContext';
import { useFeedback } from '../../../shared/components/feedback/FeedbackProvider';
import { ApiError } from '../../../shared/api/apiClient';
import { addressApi } from '../services/addressApi';
import { isValidPhoneNumber, isValidPincode } from '../../auth/utils/authValidation';
import { getCurrentDeviceLocation } from '../../../shared/services/deviceLocation';

const ADDRESS_TYPES = ['Home', 'Work', 'Other'];

const AddEditAddressScreen = ({ route, navigation }: any) => {
  const insets = useSafeAreaInsets();
  const { isAuthenticated, user } = useAuth();
  const isCustomer = isAuthenticated && user?.role === 'customer';
  const { showDialog, showToast } = useFeedback();
  const isEdit = route?.params?.mode === 'edit' || Boolean(route?.params?.address?.id);
  const existing = route?.params?.address || null;
  const raw = existing?.raw || existing || null;
  const prefillCoords = route?.params?.prefillCoords as { lat: number; lng: number } | undefined;

  const [type, setType] = useState(raw?.label || existing?.type || 'Home');
  const [phone, setPhone] = useState(
    (raw?.phone || existing?.phone || user?.phone || '').replace(/\D/g, '').slice(-10),
  );
  const [addressLine, setAddressLine] = useState(raw?.line1 || existing?.address || '');
  const [landmark, setLandmark] = useState(raw?.line2 || existing?.landmark || '');
  const [city, setCity] = useState(raw?.city || '');
  const [stateName, setStateName] = useState(raw?.state || '');
  const [pincode, setPincode] = useState(raw?.pincode || '');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(() => {
    if (typeof raw?.lat === 'number' && typeof raw?.lng === 'number' && (raw.lat !== 0 || raw.lng !== 0)) {
      return { lat: raw.lat, lng: raw.lng };
    }
    if (raw?.location && typeof raw.location.lat === 'number' && typeof raw.location.lng === 'number') {
      return { lat: raw.location.lat, lng: raw.location.lng };
    }
    if (prefillCoords && typeof prefillCoords.lat === 'number' && typeof prefillCoords.lng === 'number') {
      return prefillCoords;
    }
    return null;
  });
  const [detectingGps, setDetectingGps] = useState(false);
  const [pincodeHint, setPincodeHint] = useState('');
  const [isDefault, setIsDefault] = useState(raw?.isDefault ?? existing?.isDefault ?? false);
  const [isSaving, setIsSaving] = useState(false);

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

  useEffect(() => {
    const trimmed = pincode.trim();
    if (!isValidPincode(trimmed)) {
      setPincodeHint('');
      return;
    }
    let active = true;
    addressApi
      .resolvePincode(trimmed)
      .then((res) => {
        if (!active) return;
        setCity(res.city);
        setCoords({ lat: res.lat, lng: res.lng });
        setPincodeHint(`Serviceable area: ${res.city}`);
      })
      .catch((error) => {
        if (!active) return;
        setPincodeHint(
          error instanceof ApiError
            ? error.message
            : 'Unable to verify pincode serviceability.',
        );
      });
    return () => {
      active = false;
    };
  }, [pincode]);

  const handleUseGpsLocation = async () => {
    setDetectingGps(true);
    try {
      const gps = await getCurrentDeviceLocation();
      if (gps) {
        setCoords(gps);
        showToast('GPS location pinned for this address.', 'success');
      } else {
        showDialog('Location unavailable', 'Enable GPS permissions or enter a serviceable 6-digit pincode.');
      }
    } finally {
      setDetectingGps(false);
    }
  };

  const handleSave = async () => {
    if (!isValidPhoneNumber(phone)) {
      showDialog('Check phone number', 'Enter a valid 10-digit phone number.');
      return;
    }
    if (addressLine.trim().length < 3) {
      showDialog('Check address', 'Enter your street/building address (at least 3 characters).');
      return;
    }
    if (city.trim().length < 2) {
      showDialog('Check city', 'Enter a valid city name.');
      return;
    }
    if (stateName.trim().length > 0 && stateName.trim().length < 2) {
      showDialog('Check state', 'State must be at least 2 characters if provided.');
      return;
    }
    if (!isValidPincode(pincode)) {
      showDialog('Check pincode', 'Enter a valid 6-digit pincode.');
      return;
    }

    if (!isCustomer) {
      navigation.goBack();
      return;
    }

    setIsSaving(true);
    try {
      let resolvedCoords = coords;
      if (!resolvedCoords) {
        resolvedCoords = await getCurrentDeviceLocation();
      }
      if (!resolvedCoords) {
        setIsSaving(false);
        showDialog(
          'Location needed',
          'Please verify a serviceable 6-digit pincode or tap "Pin Current GPS Location" so delivery distance can be calculated.',
        );
        return;
      }

      const payload = {
        label: type,
        line1: addressLine.trim(),
        line2: landmark.trim() || undefined,
        city: city.trim(),
        ...(stateName.trim() ? { state: stateName.trim() } : {}),
        pincode: pincode.trim(),
        lat: resolvedCoords.lat,
        lng: resolvedCoords.lng,
        phone: phone.trim(),
        isDefault,
      };

      if (isEdit && existing?.id) {
        await addressApi.updateAddress(existing.id, payload);
        showToast('Address updated', 'success');
      } else {
        await addressApi.createAddress(payload);
        showToast('Address saved', 'success');
      }
      navigation.goBack();
    } catch (error) {
      const message =
        error instanceof ApiError ? error.message : 'Unable to save address.';
      showDialog('Save failed', message);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <StatusBar barStyle="dark-content"/>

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
        <LocalizedText style={styles.headerTitle}>
          {isEdit ? 'Edit Address' : 'Add New Address'}
        </LocalizedText>
        <View style={{ width: 40 }} />
      </Animated.View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: insets.bottom + 120 },
          ]}
          keyboardShouldPersistTaps="handled"
        >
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
            {/* Address Type */}
            <LocalizedText style={styles.label}>Address Type</LocalizedText>
            <View style={styles.typeRow}>
              {ADDRESS_TYPES.map((t) => (
                <TouchableOpacity
                  key={t}
                  style={[styles.typeChip, type === t && styles.typeChipActive]}
                  onPress={() => setType(t)}
                  activeOpacity={0.8}
                >
                  <Icon
                    name={t === 'Home' ? 'home' : t === 'Work' ? 'briefcase' : 'map-pin'}
                    size={16}
                    color={type === t ? '#ffffff' : '#258B3E'}
                    style={{ marginRight: 6 }}
                  />
                  <LocalizedText style={[styles.typeChipText, type === t && styles.typeChipTextActive]}>
                    {t}
                  </LocalizedText>
                </TouchableOpacity>
              ))}
            </View>

            {/* Phone */}
            <LocalizedText style={styles.label}>10-Digit Phone Number</LocalizedText>
            <View style={styles.inputWrapper}>
              <Icon name="phone" size={18} color="#9e9e9e" style={styles.inputIcon} />
              <LocalizedTextInput
                style={styles.input}
                placeholder="9876543210"
                placeholderTextColor="#9e9e9e"
                keyboardType="phone-pad"
                maxLength={10}
                value={phone}
                onChangeText={(value) => setPhone(value.replace(/\D/g, '').slice(0, 10))}
              />
            </View>

            {/* Address */}
            <LocalizedText style={styles.label}>Complete Address</LocalizedText>
            <View style={[styles.inputWrapper, styles.textAreaWrapper]}>
              <Icon name="map-pin" size={18} color="#9e9e9e" style={[styles.inputIcon, { marginTop: 4 }]} />
              <LocalizedTextInput
                style={[styles.input, styles.textArea]}
                placeholder="House no., building, street, area"
                placeholderTextColor="#9e9e9e"
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                value={addressLine}
                onChangeText={setAddressLine}
              />
            </View>

            {/* Landmark */}
            <LocalizedText style={styles.label}>Landmark (Optional)</LocalizedText>
            <View style={styles.inputWrapper}>
              <Icon name="flag" size={18} color="#9e9e9e" style={styles.inputIcon} />
              <LocalizedTextInput
                style={styles.input}
                placeholder="Nearby landmark"
                placeholderTextColor="#9e9e9e"
                value={landmark}
                onChangeText={setLandmark}
              />
            </View>

            {/* Pincode */}
            <LocalizedText style={styles.label}>6-Digit Pincode</LocalizedText>
            <View style={styles.inputWrapper}>
              <Icon name="hash" size={18} color="#9e9e9e" style={styles.inputIcon} />
              <LocalizedTextInput
                style={styles.input}
                placeholder="e.g. 560034"
                placeholderTextColor="#9e9e9e"
                keyboardType="number-pad"
                maxLength={6}
                value={pincode}
                onChangeText={(value) => setPincode(value.replace(/\D/g, '').slice(0, 6))}
              />
            </View>
            {pincodeHint ? (
              <LocalizedText style={styles.pincodeHint}>{pincodeHint}</LocalizedText>
            ) : null}

            <TouchableOpacity
              style={styles.gpsButton}
              activeOpacity={0.8}
              onPress={handleUseGpsLocation}
              disabled={detectingGps}
            >
              <Icon name="navigation" size={15} color="#258B3E" />
              <LocalizedText style={styles.gpsButtonText}>
                {detectingGps
                  ? 'Detecting GPS location...'
                  : coords
                    ? `GPS pinned (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`
                    : 'Pin Current GPS Location'}
              </LocalizedText>
            </TouchableOpacity>

            {/* City */}
            <LocalizedText style={styles.label}>City</LocalizedText>
            <View style={styles.inputWrapper}>
              <Icon name="map" size={18} color="#9e9e9e" style={styles.inputIcon} />
              <LocalizedTextInput
                style={styles.input}
                placeholder="Enter city"
                placeholderTextColor="#9e9e9e"
                value={city}
                onChangeText={setCity}
              />
            </View>

            {/* State (Optional) */}
            <LocalizedText style={styles.label}>State (Optional)</LocalizedText>
            <View style={styles.inputWrapper}>
              <Icon name="map-pin" size={18} color="#9e9e9e" style={styles.inputIcon} />
              <LocalizedTextInput
                style={styles.input}
                placeholder="Enter state"
                placeholderTextColor="#9e9e9e"
                value={stateName}
                onChangeText={setStateName}
              />
            </View>

            {/* Default Toggle */}
            <TouchableOpacity
              style={styles.defaultRow}
              activeOpacity={0.8}
              onPress={() => setIsDefault(!isDefault)}
            >
              <View style={[styles.checkbox, isDefault && styles.checkboxActive]}>
                {isDefault && <Icon name="check" size={14} color="#ffffff" />}
              </View>
              <LocalizedText style={styles.defaultText}>Set as default address</LocalizedText>
            </TouchableOpacity>
          </Animated.View>
        </ScrollView>

        {/* Save Button */}
        <Animated.View
          style={[
            styles.bottomBar,
            {
              paddingBottom: Platform.OS === 'ios' ? insets.bottom || 20 : 16,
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
            style={styles.saveBtn}
            activeOpacity={0.85}
            disabled={isSaving}
            onPress={handleSave}
          >
            <LocalizedText style={styles.saveBtnText}>
              {isSaving ? 'Saving...' : isEdit ? 'Update Address' : 'Save Address'}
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
    paddingTop: 24,
  },
  label: {
    fontSize: 13,
    fontFamily: 'Poppins-SemiBold',
    color: '#1a1a1a',
    marginBottom: 10,
    marginTop: 18,
  },
  typeRow: {
    flexDirection: 'row',
    gap: 10,
  },
  typeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#EAF5ED',
    borderWidth: 1,
    borderColor: '#EAF5ED',
  },
  typeChipActive: {
    backgroundColor: '#258B3E',
    borderColor: '#258B3E',
  },
  typeChipText: {
    fontSize: 13,
    fontFamily: 'Poppins-Medium',
    color: '#258B3E',
  },
  typeChipTextActive: {
    color: '#ffffff',
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f5f6f8',
    borderRadius: 14,
    paddingHorizontal: 14,
    height: 52,
  },
  textAreaWrapper: {
    height: 100,
    alignItems: 'flex-start',
    paddingVertical: 14,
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
  textArea: {
    height: 72,
  },
  defaultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 28,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#c8c8c8',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  checkboxActive: {
    backgroundColor: '#258B3E',
    borderColor: '#258B3E',
  },
  defaultText: {
    fontSize: 14,
    fontFamily: 'Poppins-Medium',
    color: '#1a1a1a',
  },
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: '#ffffff',
    paddingHorizontal: 20,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: '#f0f0f0',
  },
  saveBtn: {
    backgroundColor: '#258B3E',
    height: 52,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#258B3E',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 5,
  },
  saveBtnText: {
    fontSize: 16,
    fontFamily: 'Poppins-Bold',
    color: '#ffffff',
  },
  pincodeHint: {
    fontSize: 12,
    fontFamily: 'Poppins-Medium',
    color: '#258B3E',
    marginTop: 4,
    marginBottom: 4,
  },
  gpsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
    marginBottom: 4,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#eef8f0',
    borderWidth: 1,
    borderColor: '#cfe8d5',
  },
  gpsButtonText: {
    fontSize: 13,
    fontFamily: 'Poppins-SemiBold',
    color: '#1b6d30',
  },
});

export default AddEditAddressScreen;