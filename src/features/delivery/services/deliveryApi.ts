import { apiClient, ApiError } from '../../../shared/api/apiClient';

export interface LatLngDto {
  lat: number;
  lng: number;
}

export interface RiderTodayStats {
  deliveries: number;
  earningsPaise: number;
  onlineMinutes: number;
}

export interface DeliveryRiderProfile {
  partnerId: string;
  userId: string;
  name: string;
  phone: string;
  vendorId: string | null;
  vehicleType: string;
  status: string;
  kycStatus?: string;
  canGoOnline?: boolean;
  isOnline: boolean;
  isAvailable: boolean;
  rating: number;
  completedCount: number;
  activeOrderId: string | null;
  currentLocation: LatLngDto | null;
  locationAt: string | null;
  socketConnected: boolean;
  today: RiderTodayStats;
}

export interface Waypoint {
  label: string;
  address: string;
  lat: number | null;
  lng: number | null;
}

export interface DeliveryOfferDetail extends DeliveryOffer {
  pickFeePaise?: number;
  walletBalancePaise?: number;
  canAfford?: boolean;
  shortfallPaise?: number;
}

export interface DeliveryOffer {
  id: string;
  orderId: string;
  orderNo: string;
  attemptNo: number;
  offeredAt: string;
  expiresAt: string;
  expiresInMs: number;
  pickup: Waypoint;
  drop: Waypoint;
  distanceKm: number | null;
  itemCount: number;
  codAmountPaise: number;
  payoutPaise: number;
}

export interface ActiveDeliveryOrderDetail {
  orderId: string;
  orderNo: string;
  status: string;
  assignmentId: string | null;
  placedAt: string;
  pickup: Waypoint;
  drop: Waypoint;
  customerName: string | null;
  customerPhone: string;
  items: {
    name: string;
    qty: number;
    unit: string;
    image: string | null;
  }[];
  itemCount: number;
  payment: {
    method: string;
    status: string;
    codAmountPaise: number;
  };
  distanceKm: number | null;
  etaMinutes: number | null;
  payoutPaise: number;
  otp: {
    attemptsUsed: number;
    attemptsRemaining: number;
    locked: boolean;
  };
  pickupCode?: string | null;
  pickupHandover?: {
    required: boolean;
    verifiedAt: string | null;
  };
}

export interface DeliveryHistoryRow {
  orderId: string;
  orderNo: string;
  status: string;
  deliveredAt: string | null;
  city: string;
  pincode: string;
  distanceKm: number | null;
  payoutPaise: number;
  codCollectedPaise: number;
}

export interface PaginatedDeliveryResponse<T> {
  data: T[];
  meta: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
}

export interface EarningsDay {
  date: string;
  deliveries: number;
  payoutPaise: number;
}

export interface EarningsSummary {
  from: string;
  to: string;
  deliveries: number;
  payoutPaise: number;
  codCollectedPaise: number;
  byDay: EarningsDay[];
}

export interface WalletSummary {
  balancePaise: number;
  lifetimeEarnedPaise: number;
  lifetimeToppedUpPaise: number;
  lifetimeSpentPaise: number;
  lifetimeWithdrawnPaise?: number;
  codCashInHandPaise?: number;
  withdrawablePaise?: number;
  totalDelivered?: number;
  lowBalance: boolean;
  warnThresholdPaise?: number;
  pickFeeMinPaise: number;
  pickFeeMaxPaise: number;
}

export type PayoutAccountMethod = 'bank' | 'upi';

export interface PayoutAccountView {
  method: PayoutAccountMethod;
  accountHolderName: string;
  accountNumberMasked: string | null;
  ifsc: string | null;
  bankName: string | null;
  upiId: string | null;
  updatedAt: string | null;
}

export interface UpsertPayoutAccountPayload {
  method: PayoutAccountMethod;
  accountHolderName: string;
  accountNumber?: string;
  ifsc?: string;
  bankName?: string;
  upiId?: string;
}

export type WithdrawalStatus = 'requested' | 'processing' | 'paid' | 'rejected' | 'cancelled';

export interface WithdrawalRow {
  id: string;
  partnerId: string;
  amountPaise: number;
  status: WithdrawalStatus;
  destination: Omit<PayoutAccountView, 'updatedAt'>;
  requestedAt: string;
  processedAt: string | null;
  utr: string | null;
  note: string | null;
  rejectionReason: string | null;
}

export type WithdrawalBlockedReason =
  | 'KYC_NOT_VERIFIED'
  | 'RIDER_SUSPENDED'
  | 'PAYOUT_ACCOUNT_REQUIRED'
  | 'WITHDRAWAL_PENDING'
  | 'BELOW_MIN_WITHDRAWAL';

export interface WithdrawalSummary {
  balancePaise: number;
  codCashInHandPaise: number;
  withdrawablePaise: number;
  minWithdrawalPaise: number;
  lifetimeWithdrawnPaise: number;
  payoutAccount: PayoutAccountView | null;
  pendingWithdrawal: WithdrawalRow | null;
  canWithdraw: boolean;
  blockedReason: WithdrawalBlockedReason | null;
}

export type RemittanceMode = 'cash_deposit' | 'upi' | 'bank_transfer' | 'store_handover';
export type RemittanceStatus = 'submitted' | 'verified' | 'rejected';

export interface CodSummary {
  cashInHandPaise: number;
  pendingRemittancePaise: number;
  remittablePaise: number;
  lifetimeCollectedPaise: number;
  lifetimeRemittedPaise: number;
}

export interface RemittanceRow {
  id: string;
  partnerId: string;
  amountPaise: number;
  mode: RemittanceMode;
  reference: string | null;
  vendorId: string | null;
  note: string | null;
  status: RemittanceStatus;
  submittedAt: string;
  processedAt: string | null;
  rejectionReason: string | null;
}

export interface SubmitRemittancePayload {
  amountPaise: number;
  mode: RemittanceMode;
  reference?: string;
  vendorId?: string;
  note?: string;
}

export interface WalletLedgerRow {
  id: string;
  type: string;
  amountPaise: number;
  balanceAfterPaise: number;
  note: string | null;
  orderId: string | null;
  createdAt: string;
}

export interface RiderKycView {
  status: string;
  submittedAt?: string | null;
  verifiedAt?: string | null;
  rejectedReason?: string | null;
  slaDueAt?: string | null;
  slaRemainingMs?: number | null;
  slaHours?: number;
  aadhaarNumberMasked: string | null;
  panNumberMasked: string | null;
  drivingLicenceNumberMasked: string | null;
  vehicleRegistrationNumberMasked: string | null;
  vehicleRcNumberMasked: string | null;
  vehicleInsurancePolicyNumberMasked: string | null;
  vehicleInsuranceExpiresOn: string | null;
  vehicleInsuranceStatus?: string | null;
  vehicleInsuranceDaysLeft?: number | null;
  documents: {
    kind: string;
    url: string;
    uploadedAt?: string;
  }[];
  canResubmit?: boolean;
}

export type KycDocumentKind =
  | 'aadhaar'
  | 'pan'
  | 'driving_licence'
  | 'selfie'
  | 'vehicle_rc'
  | 'vehicle_insurance';

export interface PresignedKycUpload {
  uploadUrl: string;
  publicUrl: string;
  key: string;
  expiresInSeconds: number;
}
export interface VehicleDetailsPayload {
  vehicleRegistrationNumber: string;
  vehicleRcNumber: string;
  vehicleInsurancePolicyNumber: string;
  vehicleInsuranceExpiresOn: string;
}

export interface SubmitKycPayload {
  aadhaarNumber: string;
  panNumber: string;
  drivingLicenceNumber: string;
  vehicle?: VehicleDetailsPayload;
}

async function withApiLog<T>(label: string, request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (err) {
    const status = err instanceof ApiError ? ` (HTTP ${err.status})` : '';
    console.warn(`[deliveryApi] ${label} FAILED${status}`);
    throw err;
  }
}

export function filterOffersWithinRadius(
  offers: DeliveryOffer[],
  maxRadiusKm = 10,
): DeliveryOffer[] {
  return offers.filter(
    (offer) => offer.distanceKm == null || offer.distanceKm <= maxRadiusKm,
  );
}

export const deliveryApi = {
  getProfile(): Promise<DeliveryRiderProfile> {
    return withApiLog('GET /delivery/me', apiClient.get<DeliveryRiderProfile>('/delivery/me'));
  },

  async setAvailability(
    isOnline: boolean,
    isAvailable = isOnline,
    coords?: LatLngDto | null,
  ): Promise<DeliveryRiderProfile> {
    const body: Record<string, unknown> = { isOnline, isAvailable };
    if (coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lng)) {
      body.lat = coords.lat;
      body.lng = coords.lng;
    }
    try {
      return await withApiLog(
        'PATCH /delivery/availability',
        apiClient.patch<DeliveryRiderProfile>('/delivery/availability', body),
      );
    } catch (error) {
      if (coords && error instanceof ApiError && error.status === 400) {
        return withApiLog(
          'PATCH /delivery/availability (fallback without coords)',
          apiClient.patch<DeliveryRiderProfile>('/delivery/availability', {
            isOnline,
            isAvailable,
          }),
        );
      }
      throw error;
    }
  },

  getOffers(): Promise<DeliveryOffer[]> {
    return withApiLog('GET /delivery/offers', apiClient.get<DeliveryOffer[]>('/delivery/offers'));
  },

  getOfferDetail(offerId: string): Promise<DeliveryOfferDetail> {
    return withApiLog(
      `GET /delivery/offers/${offerId}`,
      apiClient.get<DeliveryOfferDetail>(`/delivery/offers/${encodeURIComponent(offerId)}`),
    );
  },

  acceptOffer(offerId: string): Promise<{
    order: ActiveDeliveryOrderDetail | null;
    pickFeePaise: number;
    walletBalancePaise: number;
  }> {
    return withApiLog(
      `POST /delivery/offers/${offerId}/accept`,
      apiClient.post(`/delivery/offers/${encodeURIComponent(offerId)}/accept`),
    );
  },

  rejectOffer(offerId: string, reason?: string): Promise<DeliveryOffer[]> {
    return withApiLog(
      `POST /delivery/offers/${offerId}/reject`,
      apiClient.post(`/delivery/offers/${encodeURIComponent(offerId)}/reject`, {
        ...(reason ? { reason } : {}),
      }),
    );
  },

  getActiveOrder(): Promise<ActiveDeliveryOrderDetail | null> {
    return withApiLog(
      'GET /delivery/orders/active',
      apiClient.get<ActiveDeliveryOrderDetail | null>('/delivery/orders/active'),
    );
  },

  markPickedUp(orderId: string): Promise<ActiveDeliveryOrderDetail> {
    return withApiLog(
      `PATCH /delivery/orders/${orderId}/picked-up`,
      apiClient.patch<ActiveDeliveryOrderDetail>(
        `/delivery/orders/${encodeURIComponent(orderId)}/picked-up`,
      ),
    );
  },

  markOutForDelivery(orderId: string): Promise<ActiveDeliveryOrderDetail> {
    return withApiLog(
      `PATCH /delivery/orders/${orderId}/out-for-delivery`,
      apiClient.patch<ActiveDeliveryOrderDetail>(
        `/delivery/orders/${encodeURIComponent(orderId)}/out-for-delivery`,
      ),
    );
  },

  presignProofPhoto(
    orderId: string,
    contentType: string,
    sizeBytes: number,
  ): Promise<PresignedKycUpload> {
    return withApiLog(
      `POST /delivery/orders/${orderId}/proof-photo`,
      apiClient.post<PresignedKycUpload>(
        `/delivery/orders/${encodeURIComponent(orderId)}/proof-photo`,
        { contentType, sizeBytes },
      ),
    );
  },

  deliverOrder(orderId: string, otp: string, photoUrl?: string): Promise<ActiveDeliveryOrderDetail> {
    return withApiLog(
      `POST /delivery/orders/${orderId}/deliver`,
      apiClient.post<ActiveDeliveryOrderDetail>(
        `/delivery/orders/${encodeURIComponent(orderId)}/deliver`,
        { otp: otp.trim(), ...(photoUrl ? { photoUrl } : {}) },
      ),
    );
  },

  failOrder(orderId: string, reason: string): Promise<ActiveDeliveryOrderDetail> {
    return withApiLog(
      `POST /delivery/orders/${orderId}/failed`,
      apiClient.post<ActiveDeliveryOrderDetail>(
        `/delivery/orders/${encodeURIComponent(orderId)}/failed`,
        { reason: reason.trim() },
      ),
    );
  },

  recordLocation(lat: number, lng: number): Promise<{ accepted: true; at: string }> {
    return withApiLog('POST /delivery/location', apiClient.post('/delivery/location', { lat, lng }));
  },

  getHistory(page = 1, limit = 20): Promise<PaginatedDeliveryResponse<DeliveryHistoryRow>> {
    return withApiLog(
      `GET /delivery/history?page=${page}&limit=${limit}`,
      apiClient.get<PaginatedDeliveryResponse<DeliveryHistoryRow>>(
        `/delivery/history?page=${page}&limit=${limit}`,
      ),
    );
  },

  getEarnings(from?: string, to?: string): Promise<EarningsSummary> {
    const params = new URLSearchParams();
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    const qs = params.toString();
    return withApiLog(
      `GET /delivery/earnings${qs ? `?${qs}` : ''}`,
      apiClient.get<EarningsSummary>(`/delivery/earnings${qs ? `?${qs}` : ''}`),
    );
  },

  getWalletSummary(): Promise<WalletSummary> {
    return withApiLog('GET /delivery/wallet', apiClient.get<WalletSummary>('/delivery/wallet'));
  },

  getWalletTransactions(page = 1, limit = 20): Promise<PaginatedDeliveryResponse<WalletLedgerRow>> {
    return withApiLog(
      `GET /delivery/wallet/transactions?page=${page}&limit=${limit}`,
      apiClient.get<PaginatedDeliveryResponse<WalletLedgerRow>>(
        `/delivery/wallet/transactions?page=${page}&limit=${limit}`,
      ),
    );
  },

  createWalletTopup(amountPaise: number): Promise<{
    topupId: string;
    amountPaise: number;
    gatewayOrder: {
      providerOrderId: string;
      amount: number;
      currency: 'INR';
      keyId: string;
    } | null;
  }> {
    return withApiLog(
      'POST /delivery/wallet/topup',
      apiClient.post('/delivery/wallet/topup', { amountPaise: Math.round(amountPaise) }),
    );
  },

  verifyWalletTopup(
    topupId: string,
    payload: {
      providerOrderId: string;
      providerPaymentId: string;
      signature: string;
    },
  ): Promise<{ status: string; balancePaise: number }> {
    return withApiLog(
      `POST /delivery/wallet/topup/${topupId}/verify`,
      apiClient.post(`/delivery/wallet/topup/${encodeURIComponent(topupId)}/verify`, payload),
    );
  },

  getPayoutAccount(): Promise<PayoutAccountView | null> {
    return withApiLog(
      'GET /delivery/payout-account',
      apiClient.get<PayoutAccountView | null>('/delivery/payout-account'),
    );
  },

  upsertPayoutAccount(payload: UpsertPayoutAccountPayload): Promise<PayoutAccountView> {
    return withApiLog(
      'PUT /delivery/payout-account',
      apiClient.put<PayoutAccountView>('/delivery/payout-account', payload),
    );
  },

  getWithdrawalSummary(): Promise<WithdrawalSummary> {
    return withApiLog(
      'GET /delivery/wallet/withdrawals/summary',
      apiClient.get<WithdrawalSummary>('/delivery/wallet/withdrawals/summary'),
    );
  },

  getWithdrawals(page = 1, limit = 20): Promise<PaginatedDeliveryResponse<WithdrawalRow>> {
    return withApiLog(
      `GET /delivery/wallet/withdrawals?page=${page}&limit=${limit}`,
      apiClient.get<PaginatedDeliveryResponse<WithdrawalRow>>(
        `/delivery/wallet/withdrawals?page=${page}&limit=${limit}`,
      ),
    );
  },

  requestWithdrawal(amountPaise: number): Promise<WithdrawalRow> {
    return withApiLog(
      'POST /delivery/wallet/withdrawals',
      apiClient.post<WithdrawalRow>('/delivery/wallet/withdrawals', {
        amountPaise: Math.round(amountPaise),
      }),
    );
  },

  cancelWithdrawal(withdrawalId: string): Promise<WithdrawalRow> {
    return withApiLog(
      `POST /delivery/wallet/withdrawals/${withdrawalId}/cancel`,
      apiClient.post<WithdrawalRow>(
        `/delivery/wallet/withdrawals/${encodeURIComponent(withdrawalId)}/cancel`,
      ),
    );
  },

  getCodSummary(): Promise<CodSummary> {
    return withApiLog('GET /delivery/cod', apiClient.get<CodSummary>('/delivery/cod'));
  },

  getCodRemittances(page = 1, limit = 20): Promise<PaginatedDeliveryResponse<RemittanceRow>> {
    return withApiLog(
      `GET /delivery/cod/remittances?page=${page}&limit=${limit}`,
      apiClient.get<PaginatedDeliveryResponse<RemittanceRow>>(
        `/delivery/cod/remittances?page=${page}&limit=${limit}`,
      ),
    );
  },

  submitCodRemittance(payload: SubmitRemittancePayload): Promise<RemittanceRow> {
    return withApiLog(
      'POST /delivery/cod/remittances',
      apiClient.post<RemittanceRow>('/delivery/cod/remittances', {
        ...payload,
        amountPaise: Math.round(payload.amountPaise),
      }),
    );
  },

  getKyc(): Promise<RiderKycView> {
    return withApiLog('GET /delivery/profile/kyc', apiClient.get<RiderKycView>('/delivery/profile/kyc'));
  },

  submitKyc(payload: SubmitKycPayload): Promise<RiderKycView> {
    return withApiLog(
      'POST /delivery/profile/kyc',
      apiClient.post<RiderKycView>('/delivery/profile/kyc', payload),
    );
  },

  updateVehicle(payload: VehicleDetailsPayload): Promise<RiderKycView> {
    return withApiLog(
      'PUT /delivery/profile/kyc/vehicle',
      apiClient.put<RiderKycView>('/delivery/profile/kyc/vehicle', payload),
    );
  },

  presignKycDocument(
    kind: KycDocumentKind,
    contentType: string,
    sizeBytes: number,
  ): Promise<PresignedKycUpload> {
    return withApiLog(
      'POST /delivery/profile/kyc/document',
      apiClient.post<PresignedKycUpload>('/delivery/profile/kyc/document', {
        kind,
        contentType,
        sizeBytes,
      }),
    );
  },

  attachKycDocument(kind: KycDocumentKind, url: string): Promise<RiderKycView> {
    return withApiLog(
      'POST /delivery/profile/kyc/document/attach',
      apiClient.post<RiderKycView>('/delivery/profile/kyc/document/attach', {
        kind,
        url,
      }),
    );
  },
};
