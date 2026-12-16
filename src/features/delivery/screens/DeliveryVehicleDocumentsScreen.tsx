import React, { useEffect, useRef, useState } from 'react';
import LocalizedText from '../../../shared/i18n/LocalizedText';
import LocalizedTextInput from '../../../shared/i18n/LocalizedTextInput';
import { Animated, Easing, Image, KeyboardAvoidingView, Modal, Platform, RefreshControl, ScrollView, StatusBar, StyleSheet, View } from 'react-native';
import TouchableOpacity from '../../../shared/components/AnimatedTouchableOpacity';
import BackButton from '../../../shared/components/BackButton';
import Icon from '@react-native-vector-icons/feather';
import { launchImageLibrary } from 'react-native-image-picker';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../auth/context/AuthContext';
import { useFeedback } from '../../../shared/components/feedback/FeedbackProvider';
import { ApiError, getApiErrorMessage } from '../../../shared/api/apiClient';
import { deliveryApi, DeliveryRiderProfile, KycDocumentKind, RiderKycView } from '../services/deliveryApi';

type DocId = 'aadhaar' | 'pan' | 'driving_licence' | 'vehicle';

interface PickedPhoto {
  uri: string;
  type: string;
  fileSize: number;
}

type DocCardItem = {
  id: DocId;
  title: string;
  detail: string;
  icon: 'credit-card' | 'file-text' | 'shield';
  reference: string;
  holder: string;
  issuer: string;
  validUntil: string;
  frontUri?: string;
  backUri?: string;
};

function formatKycStatusLabel(status?: string | null): string {
  const s = (status || 'not_started').toLowerCase();
  if (s === 'verified') return 'Verified';
  if (s === 'submitted') return 'Pending approval';
  if (s === 'rejected') return 'Rejected';
  return 'Not submitted';
}

const DeliveryVehicleDocumentsScreen = ({ navigation }: { navigation: any }) => {
  const { isAuthenticated, user } = useAuth();
  const { showDialog, showToast } = useFeedback();
  const isDelivery = isAuthenticated && user?.role === 'delivery';
  const [kyc, setKyc] = useState<RiderKycView | null>(null);
  const [profile, setProfile] = useState<DeliveryRiderProfile | null>(null);
  const [selectedDocument, setSelectedDocument] = useState<DocCardItem | null>(null);

  const [activeDocModal, setActiveDocModal] = useState<DocId | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [savingDocument, setSavingDocument] = useState(false);
  const [aadhaarNumber, setAadhaarNumber] = useState('');
  const [panNumber, setPanNumber] = useState('');
  const [drivingLicenceNumber, setDrivingLicenceNumber] = useState('');
  const [plateNumber, setPlateNumber] = useState('');
  const [rcNumber, setRcNumber] = useState('');
  const [insurancePolicyNo, setInsurancePolicyNo] = useState('');
  const [insuranceExpiry, setInsuranceExpiry] = useState('');

  const [docPhotos, setDocPhotos] = useState<Record<DocId, { front?: PickedPhoto; back?: PickedPhoto }>>({
    aadhaar: {},
    pan: {},
    driving_licence: {},
    vehicle: {},
  });
  const [savedDraftDocs, setSavedDraftDocs] = useState<Record<DocId, boolean>>({
    aadhaar: false,
    pan: false,
    driving_licence: false,
    vehicle: false,
  });
  const [refreshing, setRefreshing] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    if (!isDelivery) return;
    let active = true;
    Promise.allSettled([deliveryApi.getKyc(), deliveryApi.getProfile()]).then(
      ([kycRes, profileRes]) => {
        if (!active) return;
        if (kycRes.status === 'fulfilled') setKyc(kycRes.value);
        if (profileRes.status === 'fulfilled') setProfile(profileRes.value);
        if (kycRes.status === 'rejected' && profileRes.status === 'rejected') {
          showDialog(
            'Documents unavailable',
            getApiErrorMessage(kycRes.reason, 'Unable to load your verification details.'),
          );
        } else if (kycRes.status === 'rejected' || profileRes.status === 'rejected') {
          showToast('Some verification details could not be loaded.', 'error');
        }
        setRefreshing(false);
      },
    );
    return () => {
      active = false;
    };
  }, [isDelivery, reloadNonce, showDialog, showToast]);

  const kycStatusLower = (kyc?.status || 'not_started').toLowerCase();
  const isVerified = kycStatusLower === 'verified';
  const canEditDocs = !isVerified && (kyc?.canResubmit ?? true);

  const pickPhoto = async (docId: DocId, side: 'front' | 'back') => {
    try {
      const result = await launchImageLibrary({
        mediaType: 'photo',
        quality: 0.8,
        selectionLimit: 1,
      });
      const asset = result.assets?.[0];
      if (!asset?.uri) return;
      const photo: PickedPhoto = {
        uri: asset.uri,
        type: asset.type || 'image/jpeg',
        fileSize: asset.fileSize || 500_000,
      };
      setDocPhotos((prev) => ({
        ...prev,
        [docId]: { ...prev[docId], [side]: photo },
      }));
    } catch {
      showToast('Could not open photo library', 'error');
    }
  };

  const uploadPhoto = async (kind: KycDocumentKind, photo: PickedPhoto): Promise<void> => {
    const presigned = await deliveryApi.presignKycDocument(kind, photo.type, photo.fileSize);
    const blobResponse = await fetch(photo.uri);
    if (!blobResponse.ok) {
      throw new Error('Could not read the selected photo. Please choose it again.');
    }
    const uploadResponse = await fetch(presigned.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': photo.type },
      body: await blobResponse.blob(),
    });
    if (!uploadResponse.ok) {
      throw new Error('Photo upload failed. Please try again.');
    }
    await deliveryApi.attachKycDocument(kind, presigned.publicUrl);
  };

  const documentsList: DocCardItem[] = [];
  if (kyc?.aadhaarNumberMasked || savedDraftDocs.aadhaar) {
    documentsList.push({
      id: 'aadhaar',
      title: 'Aadhaar card',
      detail: `${kyc?.aadhaarNumberMasked ? formatKycStatusLabel(kyc.status) : 'Ready to submit'} · ${kyc?.aadhaarNumberMasked || `•••• ${aadhaarNumber.slice(-4)}`}`,
      icon: 'credit-card',
      reference: kyc?.aadhaarNumberMasked || aadhaarNumber,
      holder: profile?.name || user?.name || 'Delivery Partner',
      issuer: 'UIDAI',
      validUntil: 'Lifetime',
      frontUri: docPhotos.aadhaar.front?.uri,
      backUri: docPhotos.aadhaar.back?.uri,
    });
  }
  if (kyc?.panNumberMasked || savedDraftDocs.pan) {
    documentsList.push({
      id: 'pan',
      title: 'PAN card',
      detail: `${kyc?.panNumberMasked ? formatKycStatusLabel(kyc.status) : 'Ready to submit'} · ${kyc?.panNumberMasked || panNumber}`,
      icon: 'credit-card',
      reference: kyc?.panNumberMasked || panNumber,
      holder: profile?.name || user?.name || 'Delivery Partner',
      issuer: 'Income Tax Dept',
      validUntil: 'Lifetime',
      frontUri: docPhotos.pan.front?.uri,
      backUri: docPhotos.pan.back?.uri,
    });
  }
  if (kyc?.drivingLicenceNumberMasked || savedDraftDocs.driving_licence) {
    documentsList.push({
      id: 'driving_licence',
      title: 'Driving licence',
      detail: `${kyc?.drivingLicenceNumberMasked ? formatKycStatusLabel(kyc.status) : 'Ready to submit'} · ${kyc?.drivingLicenceNumberMasked || drivingLicenceNumber}`,
      icon: 'credit-card',
      reference: kyc?.drivingLicenceNumberMasked || drivingLicenceNumber,
      holder: profile?.name || user?.name || 'Delivery Partner',
      issuer: 'Regional Transport Office',
      validUntil: 'On file',
      frontUri: docPhotos.driving_licence.front?.uri,
      backUri: docPhotos.driving_licence.back?.uri,
    });
  }
  if (kyc?.vehicleRegistrationNumberMasked || kyc?.vehicleRcNumberMasked || savedDraftDocs.vehicle) {
    documentsList.push({
      id: 'vehicle',
      title: 'Vehicle RC & Insurance',
      detail: `${kyc?.vehicleRegistrationNumberMasked ? formatKycStatusLabel(kyc.status) : 'Ready to submit'} · ${kyc?.vehicleRegistrationNumberMasked || plateNumber}`,
      icon: 'file-text',
      reference: kyc?.vehicleRcNumberMasked || rcNumber || plateNumber,
      holder: profile?.name || user?.name || 'Delivery Partner',
      issuer: 'Regional Transport Office',
      validUntil: kyc?.vehicleInsuranceExpiresOn || insuranceExpiry || 'On file',
      frontUri: docPhotos.vehicle.front?.uri,
      backUri: docPhotos.vehicle.back?.uri,
    });
  }

  const uploadPhotoPairWithS3Fallback = async (
    frontKind: KycDocumentKind,
    backKind: KycDocumentKind,
    front?: PickedPhoto | null,
    back?: PickedPhoto | null,
  ): Promise<'uploaded' | 's3_unavailable'> => {
    try {
      if (front) await uploadPhoto(frontKind, front);
      if (back) await uploadPhoto(backKind, back);
      return 'uploaded';
    } catch (error) {
      if (error instanceof ApiError && error.status === 503) {
        return 's3_unavailable';
      }
      throw error;
    }
  };

  const handleSaveSingleDoc = async () => {
    if (!activeDocModal) return;
    const photos = docPhotos[activeDocModal];

    setSavingDocument(true);
    try {
      let uploadState: 'uploaded' | 's3_unavailable' | 'skipped' = 'skipped';

      if (activeDocModal === 'aadhaar') {
        const clean = aadhaarNumber.replace(/\s+/g, '');
        if (!/^\d{12}$/.test(clean)) {
          showDialog('Invalid Aadhaar', 'Aadhaar number must be 12 digits.');
          return;
        }
        setAadhaarNumber(clean);
        if (photos.front || photos.back) {
          if (!photos.front || !photos.back) {
            showDialog('Photos required', 'Please upload both Front and Back photos of this document.');
            return;
          }
          uploadState = await uploadPhotoPairWithS3Fallback('aadhaar', 'aadhaar', photos.front, photos.back);
        }
      } else if (activeDocModal === 'pan') {
        const clean = panNumber.replace(/\s+/g, '').toUpperCase();
        if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(clean)) {
          showDialog('Invalid PAN', 'Enter a valid PAN (e.g. ABCDE1234F).');
          return;
        }
        setPanNumber(clean);
        if (photos.front || photos.back) {
          if (!photos.front || !photos.back) {
            showDialog('Photos required', 'Please upload both Front and Back photos of this document.');
            return;
          }
          uploadState = await uploadPhotoPairWithS3Fallback('pan', 'pan', photos.front, photos.back);
        }
      } else if (activeDocModal === 'driving_licence') {
        const clean = drivingLicenceNumber.replace(/\s+/g, '').toUpperCase();
        if (!/^[A-Z0-9]{8,20}$/.test(clean)) {
          showDialog('Invalid Driving Licence', 'Driving licence must be 8 to 20 letters/digits.');
          return;
        }
        setDrivingLicenceNumber(clean);
        if (photos.front || photos.back) {
          if (!photos.front || !photos.back) {
            showDialog('Photos required', 'Please upload both Front and Back photos of this document.');
            return;
          }
          uploadState = await uploadPhotoPairWithS3Fallback(
            'driving_licence',
            'driving_licence',
            photos.front,
            photos.back,
          );
        }
      } else if (activeDocModal === 'vehicle') {
        if (!plateNumber.trim() || !rcNumber.trim() || !insurancePolicyNo.trim() || !insuranceExpiry.trim()) {
          showDialog(
            'Incomplete vehicle details',
            'Please fill Plate, RC number, Insurance policy number, and Expiry (YYYY-MM-DD).',
          );
          return;
        }
        const updatedVehicleKyc = await deliveryApi.updateVehicle({
          vehicleRegistrationNumber: plateNumber.trim(),
          vehicleRcNumber: rcNumber.trim(),
          vehicleInsurancePolicyNumber: insurancePolicyNo.trim(),
          vehicleInsuranceExpiresOn: insuranceExpiry.trim(),
        });
        setKyc(updatedVehicleKyc);
        if (photos.front || photos.back) {
          uploadState = await uploadPhotoPairWithS3Fallback(
            'vehicle_rc',
            'vehicle_insurance',
            photos.front,
            photos.back,
          );
        }
      }

      setSavedDraftDocs((prev) => ({ ...prev, [activeDocModal]: true }));
      setActiveDocModal(null);
      if (uploadState === 's3_unavailable') {
        showToast('Document details saved. Photo storage is unavailable on server (HTTP 503).', 'info');
      } else {
        showToast('Document saved', 'success');
      }
    } catch (error) {
      showDialog(
        'Document save failed',
        getApiErrorMessage(error, 'Unable to save this document. Please try again.'),
      );
    } finally {
      setSavingDocument(false);
    }
  };

  const canSubmitAll =
    savedDraftDocs.aadhaar && savedDraftDocs.pan && savedDraftDocs.driving_licence;

  const handleSubmitKyc = async () => {
    if (submitting || !canSubmitAll) return;
    setSubmitting(true);
    try {
      const updated = await deliveryApi.submitKyc({
        aadhaarNumber: aadhaarNumber.replace(/\s+/g, ''),
        panNumber: panNumber.replace(/\s+/g, '').toUpperCase(),
        drivingLicenceNumber: drivingLicenceNumber.replace(/\s+/g, '').toUpperCase(),
        ...(savedDraftDocs.vehicle
          ? {
              vehicle: {
                vehicleRegistrationNumber: plateNumber.trim(),
                vehicleRcNumber: rcNumber.trim(),
                vehicleInsurancePolicyNumber: insurancePolicyNo.trim(),
                vehicleInsuranceExpiresOn: insuranceExpiry.trim(),
              },
            }
          : {}),
      });
      setKyc(updated);
      showToast('Documents submitted for admin approval', 'success');
    } catch (error) {
      const msg = error instanceof ApiError ? error.message : 'Unable to submit documents';
      showDialog('Submission failed', msg);
    } finally {
      setSubmitting(false);
    }
  };
  const insets = useSafeAreaInsets();
  const headerAnim = useRef(new Animated.Value(0)).current;
  const vehicleAnim = useRef(new Animated.Value(0)).current;
  const documentAnims = useRef(Array.from({ length: 5 }, () => new Animated.Value(0))).current;

  useEffect(() => {
    const entrance = Animated.stagger(100, [
      Animated.timing(headerAnim, {
        toValue: 1,
        duration: 400,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(vehicleAnim, {
        toValue: 1,
        friction: 8,
        tension: 48,
        useNativeDriver: true,
      }),
    ]);
    entrance.start();

    const documentEntries = documentAnims.map((anim, index) =>
      Animated.timing(anim, {
        toValue: 1,
        duration: 350,
        delay: index * 70,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    );
    Animated.stagger(45, documentEntries).start();

    return () => {
      entrance.stop();
      documentEntries.forEach((animation) => animation.stop());
    };
  }, [documentAnims, headerAnim, vehicleAnim]);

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
                  outputRange: [-12, 0],
                }),
              }],
            },
          ]}
        >
          <BackButton
            accessibilityLabel="Go back to profile"
            onPress={() => navigation.goBack()}
            style={{ marginRight: 12 }}
          />
          <View style={styles.headerCopy}>
            <LocalizedText style={styles.eyebrow}>DELIVERY PARTNER</LocalizedText>
            <LocalizedText style={styles.title}>Vehicle & documents</LocalizedText>
          </View>
        </Animated.View>

        <Animated.View
          style={[
            styles.vehicleCard,
            {
              opacity: vehicleAnim,
              transform: [{
                translateY: vehicleAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [22, 0],
                }),
              }, {
                scale: vehicleAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.97, 1],
                }),
              }],
            },
          ]}
        >
          <View style={styles.vehicleCardTop}>
            <View style={styles.vehicleIcon}>
              <Icon name="truck" size={25} color="#ffffff" />
            </View>
            <View style={styles.vehicleStatus}>
              <View style={styles.statusDot} />
              <LocalizedText style={styles.vehicleStatusText}>
                {formatKycStatusLabel(kyc?.status).toUpperCase()}
              </LocalizedText>
            </View>
          </View>
          <LocalizedText style={styles.vehicleType}>
            {profile?.vehicleType ? profile.vehicleType.toUpperCase() : 'Vehicle'}
          </LocalizedText>
          <LocalizedText style={styles.vehicleModel}>
            {isVerified
              ? 'Verified by admin · Ready for deliveries'
              : kycStatusLower === 'submitted'
                ? 'Documents submitted · Waiting for admin approval'
                : kycStatusLower === 'rejected'
                  ? `Rejected: ${kyc?.rejectedReason || 'Please resubmit valid documents'}`
                  : 'Submit your documents to receive orders'}
          </LocalizedText>
          <View style={styles.plate}>
            <Icon name="hash" size={13} color="#62736a" />
            <LocalizedText style={styles.plateText}>
              {kyc?.vehicleRegistrationNumberMasked || 'No vehicle plate on file'}
            </LocalizedText>
          </View>
          <View style={styles.vehicleDivider} />
          <View style={styles.vehicleMeta}>
            <View style={styles.vehicleMetaItem}>
              <LocalizedText style={styles.metaLabel}>VEHICLE TYPE</LocalizedText>
              <LocalizedText style={styles.metaValue}>
                {profile?.vehicleType || 'Not set'}
              </LocalizedText>
            </View>
            <View style={styles.metaSeparator} />
            <View style={styles.vehicleMetaItem}>
              <LocalizedText style={styles.metaLabel}>APPROVAL STATUS</LocalizedText>
              <LocalizedText style={styles.metaValue}>{formatKycStatusLabel(kyc?.status)}</LocalizedText>
            </View>
          </View>
        </Animated.View>

        <View style={styles.sectionHeading}>
          <View>
            <LocalizedText style={styles.sectionTitle}>Required documents</LocalizedText>
            <LocalizedText style={styles.sectionSubtitle}>
              Only submitted documents appear here
            </LocalizedText>
          </View>
          <View style={styles.verifiedCount}>
            <Icon name={isVerified ? 'check' : 'file-text'} size={11} color="#258B3E" />
            <LocalizedText style={styles.verifiedCountText}>
              {documentsList.length} filled
            </LocalizedText>
          </View>
        </View>

        {documentsList.length === 0 ? (
          <View style={[styles.documentCard, { flexDirection: 'column', alignItems: 'center', paddingVertical: 24 }]}>
            <Icon name="file-plus" size={28} color="#9ca3af" />
            <LocalizedText style={[styles.documentTitle, { marginTop: 10 }]}>
              No documents submitted yet
            </LocalizedText>
            <LocalizedText style={[styles.documentDetail, { textAlign: 'center', marginTop: 4 }]}>
              Add your Aadhaar, PAN, Driving Licence, and Vehicle details so an admin can approve your account.
            </LocalizedText>
          </View>
        ) : (
          documentsList.map((document, index) => {
          const anim = documentAnims[index] || documentAnims[0];
          return (
            <Animated.View
              key={document.id}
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
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={`View ${document.title}`}
                activeOpacity={0.8}
                onPress={() => setSelectedDocument(document)}
                style={styles.documentCard}
              >
                <View style={styles.documentIcon}>
                  <Icon name={document.icon} size={18} color="#4a78ad" />
                </View>
                <View style={styles.documentCopy}>
                  <LocalizedText style={styles.documentTitle}>{document.title}</LocalizedText>
                  <LocalizedText style={styles.documentDetail}>{document.detail}</LocalizedText>
                </View>
                <View style={styles.verifiedBadge}>
                  <Icon name="check-circle" size={15} color="#258B3E" />
                </View>
                <Icon name="chevron-right" size={16} color="#a0aaa2" />
              </TouchableOpacity>
            </Animated.View>
          );
        })
        )}

        {canEditDocs && (
          <View style={{ marginTop: 14 }}>
            <LocalizedText style={[styles.sectionTitle, { marginBottom: 8 }]}>
              Fill each document separately
            </LocalizedText>
            {(
              [
                { id: 'aadhaar', title: 'Aadhaar Card', required: true },
                { id: 'pan', title: 'PAN Card', required: true },
                { id: 'driving_licence', title: 'Driving Licence', required: true },
                { id: 'vehicle', title: 'Vehicle RC & Insurance', required: false },
              ] as { id: DocId; title: string; required: boolean }[]
            ).map((item) => {
              const isFilled =
                savedDraftDocs[item.id] ||
                (item.id === 'aadhaar' && Boolean(kyc?.aadhaarNumberMasked)) ||
                (item.id === 'pan' && Boolean(kyc?.panNumberMasked)) ||
                (item.id === 'driving_licence' && Boolean(kyc?.drivingLicenceNumberMasked)) ||
                (item.id === 'vehicle' && Boolean(kyc?.vehicleRegistrationNumberMasked));
              return (
                <TouchableOpacity
                  key={item.id}
                  onPress={() => setActiveDocModal(item.id)}
                  activeOpacity={0.85}
                  style={styles.documentCard}
                >
                  <View style={styles.documentIcon}>
                    <Icon name={isFilled ? 'check-circle' : 'upload'} size={18} color={isFilled ? '#258B3E' : '#4a78ad'} />
                  </View>
                  <View style={styles.documentCopy}>
                    <LocalizedText style={styles.documentTitle}>
                      {item.title} {item.required ? '*' : '(Optional)'}
                    </LocalizedText>
                    <LocalizedText style={styles.documentDetail}>
                      {isFilled ? 'Filled · Tap to update front & back photos' : 'Tap to add number, front & back pics'}
                    </LocalizedText>
                  </View>
                  <Icon name="chevron-right" size={16} color="#a0aaa2" />
                </TouchableOpacity>
              );
            })}

            {canSubmitAll && (
              <TouchableOpacity
                accessibilityRole="button"
                activeOpacity={0.85}
                disabled={submitting}
                onPress={handleSubmitKyc}
                style={{
                  backgroundColor: '#258B3E',
                  borderRadius: 16,
                  paddingVertical: 14,
                  alignItems: 'center',
                  marginTop: 12,
                  marginBottom: 8,
                }}
              >
                <LocalizedText style={{ color: '#ffffff', fontWeight: '700', fontSize: 15 }}>
                  {submitting ? 'Submitting...' : 'Submit All for Admin Approval'}
                </LocalizedText>
              </TouchableOpacity>
            )}
          </View>
        )}

        <View style={styles.infoCard}>
          <View style={styles.infoIcon}>
            <Icon name="info" size={16} color="#5278a8" />
          </View>
          <LocalizedText style={styles.infoText}>
            Tap any document to view its details.
          </LocalizedText>
        </View>
      </ScrollView>
      <Modal
        animationType="slide"
        onRequestClose={() => setSelectedDocument(null)}
        transparent
        visible={selectedDocument !== null}
      >
        <View
          style={[
            styles.previewSafeArea,
            { paddingTop: insets.top, paddingBottom: insets.bottom },
          ]}
        >
          <View style={styles.previewHeader}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Close document preview"
              onPress={() => setSelectedDocument(null)}
              style={styles.previewCloseButton}
            >
              <Icon name="x" size={20} color="#1A632C" />
            </TouchableOpacity>
            <LocalizedText style={styles.previewHeaderTitle}>Document preview</LocalizedText>
            <View style={styles.previewHeaderSpacer} />
          </View>
          {selectedDocument && (
            <ScrollView
              contentContainerStyle={styles.previewContent}
              showsVerticalScrollIndicator={false}
            >
              <View style={styles.previewLabel}>
                <Icon name="eye" size={13} color="#258B3E" />
                <LocalizedText style={styles.previewLabelText}>DOCUMENT PREVIEW</LocalizedText>
              </View>
              <View style={styles.documentPreview}>
                <View style={styles.previewDocumentTop}>
                  <View style={styles.previewIssuerMark}>
                    <Icon
                      name={selectedDocument.icon}
                      size={20}
                      color="#258B3E"
                    />
                  </View>
                  <View style={styles.previewIssuerCopy}>
                    <LocalizedText style={styles.previewIssuer}>{selectedDocument.issuer}</LocalizedText>
                    <LocalizedText style={styles.previewDocumentType}>{selectedDocument.title}</LocalizedText>
                  </View>
                  <View style={styles.previewVerified}>
                    <Icon name="check-circle" size={17} color="#258B3E" />
                  </View>
                </View>

                <View style={styles.previewDivider} />
                <LocalizedText style={styles.previewHolderLabel}>DOCUMENT HOLDER</LocalizedText>
                <LocalizedText style={styles.previewHolder}>{selectedDocument.holder}</LocalizedText>
                <View style={styles.previewFields}>
                  <View style={styles.previewField}>
                    <LocalizedText style={styles.previewFieldLabel}>REFERENCE NUMBER</LocalizedText>
                    <LocalizedText style={styles.previewFieldValue}>{selectedDocument.reference}</LocalizedText>
                  </View>
                  <View style={styles.previewField}>
                    <LocalizedText style={styles.previewFieldLabel}>VALID THROUGH</LocalizedText>
                    <LocalizedText style={styles.previewFieldValue}>{selectedDocument.validUntil}</LocalizedText>
                  </View>
                </View>
                <View style={styles.previewStamp}>
                  <Icon
                    name={kyc?.status === 'verified' ? 'check' : 'clock'}
                    size={13}
                    color={kyc?.status === 'verified' ? '#258B3E' : '#d97706'}
                  />
                  <LocalizedText
                    style={[
                      styles.previewStampText,
                      kyc?.status !== 'verified' && { color: '#d97706' },
                    ]}
                  >
                    {(kyc?.status || 'DRAFT').toUpperCase()}
                  </LocalizedText>
                </View>
                {(selectedDocument.frontUri || selectedDocument.backUri) && (
                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                    {selectedDocument.frontUri ? (
                      <Image
                        source={{ uri: selectedDocument.frontUri }}
                        style={{ flex: 1, height: 90, borderRadius: 10, backgroundColor: '#f3f4f6' }}
                        resizeMode="cover"
                      />
                    ) : null}
                    {selectedDocument.backUri ? (
                      <Image
                        source={{ uri: selectedDocument.backUri }}
                        style={{ flex: 1, height: 90, borderRadius: 10, backgroundColor: '#f3f4f6' }}
                        resizeMode="cover"
                      />
                    ) : null}
                  </View>
                )}
                <LocalizedText style={styles.previewDisclaimer}>
                  Preview only. This is not an official document.
                </LocalizedText>
              </View>
            </ScrollView>
          )}
        </View>
      </Modal>

      <Modal
        transparent
        visible={activeDocModal !== null}
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setActiveDocModal(null)}
      >
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' }}>
            <View style={{ backgroundColor: '#ffffff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '88%' }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <LocalizedText style={{ fontSize: 18, fontWeight: '700', color: '#1a1a1a' }}>
                  {activeDocModal === 'aadhaar'
                    ? 'Aadhaar Card'
                    : activeDocModal === 'pan'
                      ? 'PAN Card'
                      : activeDocModal === 'driving_licence'
                        ? 'Driving Licence'
                        : 'Vehicle RC & Insurance'}
                </LocalizedText>
                <TouchableOpacity onPress={() => setActiveDocModal(null)}>
                  <Icon name="x" size={22} color="#6b7280" />
                </TouchableOpacity>
              </View>
              <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                {activeDocModal === 'aadhaar' && (
                  <>
                    <LocalizedText style={{ fontSize: 12, fontWeight: '600', color: '#4b5563', marginTop: 8 }}>
                      Aadhaar Number (12 digits)
                    </LocalizedText>
                    <LocalizedTextInput
                      style={{ borderWidth: 1, borderColor: '#d1d5db', borderRadius: 12, padding: 12, marginTop: 4, color: '#1a1a1a' }}
                      keyboardType="number-pad"
                      maxLength={14}
                      placeholder="123412341234"
                      placeholderTextColor="#9ca3af"
                      value={aadhaarNumber}
                      onChangeText={setAadhaarNumber}
                    />
                  </>
                )}

                {activeDocModal === 'pan' && (
                  <>
                    <LocalizedText style={{ fontSize: 12, fontWeight: '600', color: '#4b5563', marginTop: 8 }}>
                      PAN Number
                    </LocalizedText>
                    <LocalizedTextInput
                      style={{ borderWidth: 1, borderColor: '#d1d5db', borderRadius: 12, padding: 12, marginTop: 4, color: '#1a1a1a' }}
                      autoCapitalize="characters"
                      maxLength={10}
                      placeholder="ABCDE1234F"
                      placeholderTextColor="#9ca3af"
                      value={panNumber}
                      onChangeText={setPanNumber}
                    />
                  </>
                )}

                {activeDocModal === 'driving_licence' && (
                  <>
                    <LocalizedText style={{ fontSize: 12, fontWeight: '600', color: '#4b5563', marginTop: 8 }}>
                      Driving Licence Number
                    </LocalizedText>
                    <LocalizedTextInput
                      style={{ borderWidth: 1, borderColor: '#d1d5db', borderRadius: 12, padding: 12, marginTop: 4, color: '#1a1a1a' }}
                      autoCapitalize="characters"
                      maxLength={20}
                      placeholder="DL0120210012345"
                      placeholderTextColor="#9ca3af"
                      value={drivingLicenceNumber}
                      onChangeText={setDrivingLicenceNumber}
                    />
                  </>
                )}

                {activeDocModal === 'vehicle' && (
                  <>
                    <LocalizedTextInput
                      style={{ borderWidth: 1, borderColor: '#d1d5db', borderRadius: 12, padding: 12, marginTop: 8, color: '#1a1a1a' }}
                      autoCapitalize="characters"
                      placeholder="Plate e.g. DL 8S AB 2048"
                      placeholderTextColor="#9ca3af"
                      value={plateNumber}
                      onChangeText={setPlateNumber}
                    />
                    <LocalizedTextInput
                      style={{ borderWidth: 1, borderColor: '#d1d5db', borderRadius: 12, padding: 12, marginTop: 8, color: '#1a1a1a' }}
                      autoCapitalize="characters"
                      placeholder="RC Number e.g. DL0820230012345"
                      placeholderTextColor="#9ca3af"
                      value={rcNumber}
                      onChangeText={setRcNumber}
                    />
                    <LocalizedTextInput
                      style={{ borderWidth: 1, borderColor: '#d1d5db', borderRadius: 12, padding: 12, marginTop: 8, color: '#1a1a1a' }}
                      placeholder="Insurance Policy Number"
                      placeholderTextColor="#9ca3af"
                      value={insurancePolicyNo}
                      onChangeText={setInsurancePolicyNo}
                    />
                    <LocalizedTextInput
                      style={{ borderWidth: 1, borderColor: '#d1d5db', borderRadius: 12, padding: 12, marginTop: 8, color: '#1a1a1a' }}
                      placeholder="Insurance Expiry (YYYY-MM-DD)"
                      placeholderTextColor="#9ca3af"
                      value={insuranceExpiry}
                      onChangeText={setInsuranceExpiry}
                    />
                  </>
                )}

                {activeDocModal && (
                  <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
                    {(['front', 'back'] as const).map((side) => {
                      const picked = docPhotos[activeDocModal]?.[side];
                      return (
                        <TouchableOpacity
                          key={side}
                          onPress={() => pickPhoto(activeDocModal, side)}
                          style={{
                            flex: 1,
                            height: 110,
                            borderRadius: 14,
                            borderWidth: 1.5,
                            borderStyle: 'dashed',
                            borderColor: picked ? '#258B3E' : '#cbd5e1',
                            alignItems: 'center',
                            justifyContent: 'center',
                            overflow: 'hidden',
                            backgroundColor: '#f8fafc',
                          }}
                        >
                          {picked ? (
                            <Image source={{ uri: picked.uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                          ) : (
                            <>
                              <Icon name="camera" size={20} color="#64748b" />
                              <LocalizedText style={{ fontSize: 12, color: '#475569', marginTop: 6, fontWeight: '600' }}>
                                {side === 'front' ? 'Front Photo' : 'Back Photo'}
                              </LocalizedText>
                            </>
                          )}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}

                <TouchableOpacity
                  style={{
                    backgroundColor: '#258B3E',
                    borderRadius: 14,
                    paddingVertical: 14,
                    alignItems: 'center',
                    marginTop: 18,
                    marginBottom: Math.max(insets.bottom, 12),
                  }}
                  disabled={savingDocument}
                  onPress={handleSaveSingleDoc}
                >
                  <LocalizedText style={{ color: '#ffffff', fontWeight: '700', fontSize: 15 }}>
                    {savingDocument ? 'Saving...' : 'Save Document'}
                  </LocalizedText>
                </TouchableOpacity>
              </ScrollView>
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
    paddingBottom: 19,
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
  title: { color: '#202820', fontFamily: 'Poppins-Bold', fontSize: 17 },
  vehicleCard: {
    backgroundColor: '#258B3E',
    borderRadius: 22,
    marginBottom: 25,
    overflow: 'hidden',
    padding: 19,
  },
  vehicleCardTop: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  vehicleIcon: {
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.17)',
    borderRadius: 15,
    height: 48,
    justifyContent: 'center',
    width: 48,
  },
  vehicleStatus: {
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderRadius: 10,
    flexDirection: 'row',
    paddingHorizontal: 9,
    paddingVertical: 7,
  },
  statusDot: {
    backgroundColor: '#b8f0c4',
    borderRadius: 3,
    height: 6,
    marginRight: 6,
    width: 6,
  },
  vehicleStatusText: {
    color: '#ffffff',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 8,
    letterSpacing: 0.5,
  },
  vehicleType: {
    color: '#ffffff',
    fontFamily: 'Poppins-Bold',
    fontSize: 25,
    marginTop: 15,
  },
  vehicleModel: {
    color: 'rgba(255,255,255,0.78)',
    fontFamily: 'Poppins-Regular',
    fontSize: 11,
    marginTop: 1,
  },
  plate: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: '#ffffff',
    borderRadius: 8,
    flexDirection: 'row',
    marginTop: 13,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  plateText: {
    color: '#33453a',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 10,
    letterSpacing: 0.8,
    marginLeft: 5,
  },
  vehicleDivider: {
    backgroundColor: 'rgba(255,255,255,0.2)',
    height: StyleSheet.hairlineWidth,
    marginVertical: 16,
  },
  vehicleMeta: { alignItems: 'center', flexDirection: 'row' },
  vehicleMetaItem: { flex: 1 },
  metaSeparator: {
    backgroundColor: 'rgba(255,255,255,0.22)',
    height: 29,
    marginHorizontal: 12,
    width: StyleSheet.hairlineWidth,
  },
  metaLabel: {
    color: 'rgba(255,255,255,0.7)',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 8,
    letterSpacing: 0.5,
  },
  metaValue: {
    color: '#ffffff',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 10,
    marginTop: 3,
  },
  sectionHeading: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  sectionTitle: { color: '#202820', fontFamily: 'Poppins-SemiBold', fontSize: 14 },
  sectionSubtitle: {
    color: '#89918a',
    fontFamily: 'Poppins-Regular',
    fontSize: 9,
    marginTop: 3,
  },
  verifiedCount: {
    alignItems: 'center',
    backgroundColor: '#EAF5ED',
    borderRadius: 9,
    flexDirection: 'row',
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  verifiedCountText: {
    color: '#258B3E',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 9,
    marginLeft: 4,
  },
  documentCard: {
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderColor: '#edf1ed',
    borderRadius: 15,
    borderWidth: 1,
    flexDirection: 'row',
    marginBottom: 10,
    padding: 12,
  },
  documentIcon: {
    alignItems: 'center',
    backgroundColor: '#f0f5fc',
    borderRadius: 12,
    height: 42,
    justifyContent: 'center',
    marginRight: 11,
    width: 42,
  },
  documentCopy: { flex: 1 },
  documentTitle: { color: '#29342c', fontFamily: 'Poppins-SemiBold', fontSize: 11 },
  documentDetail: {
    color: '#89918a',
    fontFamily: 'Poppins-Regular',
    fontSize: 8,
    marginTop: 3,
  },
  verifiedBadge: {
    alignItems: 'center',
    backgroundColor: '#EAF5ED',
    borderRadius: 10,
    height: 30,
    justifyContent: 'center',
    marginLeft: 7,
    width: 30,
  },
  infoCard: {
    alignItems: 'center',
    backgroundColor: '#f3f7fc',
    borderRadius: 13,
    flexDirection: 'row',
    marginTop: 8,
    padding: 12,
  },
  infoIcon: {
    alignItems: 'center',
    backgroundColor: '#e6eef9',
    borderRadius: 9,
    height: 30,
    justifyContent: 'center',
    marginRight: 9,
    width: 30,
  },
  infoText: {
    color: '#6c7c91',
    flex: 1,
    fontFamily: 'Poppins-Regular',
    fontSize: 9,
    lineHeight: 15,
  },
  previewSafeArea: {
    backgroundColor: '#f5f7f5',
    flex: 1,
  },
  previewHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  previewCloseButton: {
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderRadius: 13,
    height: 42,
    justifyContent: 'center',
    width: 42,
  },
  previewHeaderTitle: {
    color: '#202820',
    flex: 1,
    fontFamily: 'Poppins-SemiBold',
    fontSize: 15,
    marginLeft: 12,
  },
  previewHeaderSpacer: { width: 42 },
  previewContent: {
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 28,
    paddingBottom: 36,
  },
  previewLabel: {
    alignItems: 'center',
    backgroundColor: '#EAF5ED',
    borderRadius: 10,
    flexDirection: 'row',
    marginBottom: 16,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  previewLabelText: {
    color: '#258B3E',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 9,
    letterSpacing: 0.6,
    marginLeft: 6,
  },
  documentPreview: {
    backgroundColor: '#ffffff',
    borderColor: '#e4eae4',
    borderRadius: 20,
    borderWidth: 1,
    maxWidth: 440,
    overflow: 'hidden',
    padding: 20,
    width: '100%',
  },
  previewDocumentTop: { alignItems: 'center', flexDirection: 'row' },
  previewIssuerMark: {
    alignItems: 'center',
    backgroundColor: '#EAF5ED',
    borderRadius: 13,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  previewIssuerCopy: { flex: 1, marginHorizontal: 11 },
  previewIssuer: { color: '#6d7a70', fontFamily: 'Poppins-Medium', fontSize: 8 },
  previewDocumentType: {
    color: '#1A632C',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 11,
    marginTop: 2,
  },
  previewVerified: {
    alignItems: 'center',
    backgroundColor: '#EAF5ED',
    borderRadius: 11,
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  previewDivider: {
    backgroundColor: '#edf1ed',
    height: StyleSheet.hairlineWidth,
    marginVertical: 21,
  },
  previewHolderLabel: {
    color: '#89918a',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 8,
    letterSpacing: 0.7,
  },
  previewHolder: {
    color: '#1A632C',
    fontFamily: 'Poppins-Bold',
    fontSize: 17,
    marginTop: 5,
  },
  previewFields: {
    backgroundColor: '#f7f9f7',
    borderRadius: 13,
    marginTop: 18,
    paddingHorizontal: 13,
  },
  previewField: {
    borderBottomColor: '#e8ede8',
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 12,
  },
  previewFieldLabel: {
    color: '#89918a',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 8,
    letterSpacing: 0.5,
  },
  previewFieldValue: {
    color: '#33453a',
    fontFamily: 'Poppins-SemiBold',
    fontSize: 11,
    marginTop: 4,
  },
  previewStamp: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: '#EAF5ED',
    borderRadius: 9,
    flexDirection: 'row',
    marginTop: 17,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  previewStampText: {
    color: '#258B3E',
    fontFamily: 'Poppins-Bold',
    fontSize: 8,
    letterSpacing: 0.6,
    marginLeft: 5,
  },
  previewDisclaimer: {
    color: '#89918a',
    fontFamily: 'Poppins-Regular',
    fontSize: 9,
    lineHeight: 15,
    marginTop: 18,
    textAlign: 'center',
  },
});

export default DeliveryVehicleDocumentsScreen;
