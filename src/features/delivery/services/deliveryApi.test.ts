import { setAccessToken, setApiBaseUrl } from '../../../shared/api/apiClient';
import { deliveryApi, filterOffersWithinRadius } from './deliveryApi';

function mockJsonResponse(status: number, body?: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: () => 'application/json',
    },
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

describe('deliveryApi', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    setApiBaseUrl('http://49.13.70.253:9988/api/v1');
    setAccessToken('rider-token');
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('fetches rider profile, active order, earnings, wallet, history, and KYC', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          partnerId: 'dp1',
          userId: 'u1',
          name: 'Ravi Kumar',
          phone: '9876543210',
          isOnline: true,
          isAvailable: true,
          today: { deliveries: 4, earningsPaise: 12000, onlineMinutes: 180 },
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          orderId: 'o1',
          orderNo: 'TK-1001',
          status: 'assigned',
          customerName: 'Aman',
          customerPhone: '9876500000',
          pickup: { label: 'Store', address: 'Market Rd', lat: null, lng: null },
          drop: { label: 'Home', address: 'Sector 5', lat: null, lng: null },
          items: [],
          itemCount: 1,
          payment: { method: 'cod', status: 'pending', codAmountPaise: 10000 },
          distanceKm: 2.1,
          etaMinutes: 10,
          payoutPaise: 3500,
          otp: { attemptsUsed: 0, attemptsRemaining: 5, locked: false },
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          from: '2026-12-01',
          to: '2026-12-09',
          deliveries: 10,
          payoutPaise: 35000,
          codCollectedPaise: 50000,
          byDay: [{ date: '2026-12-09', deliveries: 4, payoutPaise: 12000 }],
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          balancePaise: 25000,
          lifetimeEarnedPaise: 35000,
          lifetimeToppedUpPaise: 10000,
          lifetimeSpentPaise: 5000,
          lowBalance: false,
          pickFeeMinPaise: 500,
          pickFeeMaxPaise: 1500,
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          data: [],
          meta: { page: 1, limit: 20, total: 0, pages: 0 },
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          status: 'verified',
          aadhaarNumberMasked: 'XXXX XXXX 1234',
          panNumberMasked: 'XXXXX1234X',
          drivingLicenceNumberMasked: 'KA01XXXX2345',
          vehicleRegistrationNumberMasked: 'DL8SXXXX48',
          vehicleRcNumberMasked: 'DL08XXXX45',
          vehicleInsurancePolicyNumberMasked: '3005XXXX00',
          vehicleInsuranceExpiresOn: '2027-06-01',
          documents: [],
          canResubmit: false,
        }),
      );

    globalThis.fetch = fetchMock;

    const profile = await deliveryApi.getProfile();
    expect(profile.partnerId).toBe('dp1');
    expect(profile.today.deliveries).toBe(4);

    const active = await deliveryApi.getActiveOrder();
    expect(active?.orderNo).toBe('TK-1001');

    const earnings = await deliveryApi.getEarnings();
    expect(earnings.payoutPaise).toBe(35000);

    const wallet = await deliveryApi.getWalletSummary();
    expect(wallet.balancePaise).toBe(25000);

    const history = await deliveryApi.getHistory(1, 20);
    expect(history.meta.pages).toBe(0);

    const kyc = await deliveryApi.getKyc();
    expect(kyc.status).toBe('verified');
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it('submits rider KYC documents to POST /delivery/profile/kyc', async () => {
    const fetchMock = jest.fn().mockResolvedValueOnce(
      mockJsonResponse(200, {
        status: 'submitted',
        aadhaarNumberMasked: 'XXXX XXXX 1234',
        panNumberMasked: 'XXXXX1234F',
        drivingLicenceNumberMasked: 'DL01XXXX2345',
        vehicleRegistrationNumberMasked: 'DL8SXXXX48',
        vehicleRcNumberMasked: 'DL08XXXX45',
        vehicleInsurancePolicyNumberMasked: '3005XXXX00',
        vehicleInsuranceExpiresOn: '2027-06-01',
        documents: [],
        canResubmit: true,
      }),
    );
    globalThis.fetch = fetchMock;

    const submitted = await deliveryApi.submitKyc({
      aadhaarNumber: '123412341234',
      panNumber: 'ABCDE1234F',
      drivingLicenceNumber: 'DL0120210012345',
    });
    expect(submitted.status).toBe('submitted');
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://49.13.70.253:9988/api/v1/delivery/profile/kyc',
    );
  });

  it('advances order status through picked-up, out-for-delivery, and deliver with OTP', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(mockJsonResponse(200, { orderId: 'o1', status: 'picked_up' }))
      .mockResolvedValueOnce(mockJsonResponse(200, { orderId: 'o1', status: 'out_for_delivery' }))
      .mockResolvedValueOnce(mockJsonResponse(200, { orderId: 'o1', status: 'delivered' }));

    globalThis.fetch = fetchMock;

    const picked = await deliveryApi.markPickedUp('o1');
    expect(picked.status).toBe('picked_up');

    const ofd = await deliveryApi.markOutForDelivery('o1');
    expect(ofd.status).toBe('out_for_delivery');

    const delivered = await deliveryApi.deliverOrder('o1', '4821');
    expect(delivered.status).toBe('delivered');
    expect(fetchMock.mock.calls[2][1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ otp: '4821' }),
    });
  });

  it('sends lat/lng on setAvailability and filters offers within 10km radius', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          partnerId: 'dp1',
          isOnline: true,
          isAvailable: true,
          currentLocation: { lat: 28.6139, lng: 77.209 },
        }),
      );
    globalThis.fetch = fetchMock;

    const updated = await deliveryApi.setAvailability(true, true, {
      lat: 28.6139,
      lng: 77.209,
    });
    expect(updated.isOnline).toBe(true);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      method: 'PATCH',
      body: JSON.stringify({
        isOnline: true,
        isAvailable: true,
        lat: 28.6139,
        lng: 77.209,
      }),
    });

    const filtered = filterOffersWithinRadius(
      [
        { id: '1', distanceKm: 3.2 } as any,
        { id: '2', distanceKm: 10.0 } as any,
        { id: '3', distanceKm: 12.4 } as any,
      ],
      10,
    );
    expect(filtered.map((o) => o.id)).toEqual(['1', '2']);
  });

  it('presigns proof photo and creates/verifies wallet top-ups', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        mockJsonResponse(201, {
          uploadUrl: 'https://s3.example.com/presigned',
          publicUrl: 'https://cdn.example.com/proof.jpg',
          expiresInSeconds: 300,
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(201, {
          topupId: 'top-1',
          amountPaise: 25000,
          gatewayOrder: {
            providerOrderId: 'order_rzp_1',
            amount: 25000,
            currency: 'INR',
            keyId: 'rzp_test_1',
          },
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          status: 'paid',
          balancePaise: 50000,
        }),
      );
    globalThis.fetch = fetchMock;

    const presign = await deliveryApi.presignProofPhoto('o1', 'image/jpeg', 120000);
    expect(presign.publicUrl).toBe('https://cdn.example.com/proof.jpg');
    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://49.13.70.253:9988/api/v1/delivery/orders/o1/proof-photo',
    );

    const topup = await deliveryApi.createWalletTopup(25000);
    expect(topup.topupId).toBe('top-1');
    expect(fetchMock.mock.calls[1][1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ amountPaise: 25000 }),
    });

    const verified = await deliveryApi.verifyWalletTopup('top-1', {
      providerOrderId: 'order_rzp_1',
      providerPaymentId: 'pay_rzp_1',
      signature: 'sig_1',
    });
    expect(verified.balancePaise).toBe(50000);
    expect(fetchMock.mock.calls[2][0]).toBe(
      'http://49.13.70.253:9988/api/v1/delivery/wallet/topup/top-1/verify',
    );
  });

  it('fetches offer detail and updates vehicle details separately', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          id: 'off-1',
          orderId: 'ord-1',
          orderNo: 'TK-301',
          pickFeePaise: 500,
          walletBalancePaise: 10000,
          canAfford: true,
          payoutPaise: 4500,
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          status: 'verified',
          vehicleRegistrationNumberMasked: 'MH12XXXX99',
        }),
      );
    globalThis.fetch = fetchMock;

    const detail = await deliveryApi.getOfferDetail('off-1');
    expect(detail.canAfford).toBe(true);
    expect(detail.pickFeePaise).toBe(500);

    const kyc = await deliveryApi.updateVehicle({
      vehicleRegistrationNumber: 'MH12AB9999',
      vehicleRcNumber: 'RC123456',
      vehicleInsurancePolicyNumber: 'INS987654',
      vehicleInsuranceExpiresOn: '2027-08-01',
    });
    expect(kyc.vehicleRegistrationNumberMasked).toBe('MH12XXXX99');
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: 'PUT' });
  });

  it('supports rider payout accounts, withdrawals, and COD cash remittances', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          method: 'upi',
          accountHolderName: 'Ravi Kumar',
          accountNumberMasked: null,
          ifsc: null,
          bankName: null,
          upiId: 'ravi@okhdfcbank',
          updatedAt: '2026-12-17T08:00:00Z',
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          balancePaise: 50000,
          codCashInHandPaise: 10000,
          withdrawablePaise: 40000,
          minWithdrawalPaise: 10000,
          lifetimeWithdrawnPaise: 0,
          payoutAccount: { method: 'upi', accountHolderName: 'Ravi Kumar', upiId: 'ravi@okhdfcbank' },
          pendingWithdrawal: null,
          canWithdraw: true,
          blockedReason: null,
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(201, {
          id: 'wd-1',
          partnerId: 'dp1',
          amountPaise: 25000,
          status: 'requested',
          destination: { method: 'upi', accountHolderName: 'Ravi Kumar', upiId: 'ravi@okhdfcbank' },
          requestedAt: '2026-12-17T08:05:00Z',
          processedAt: null,
          utr: null,
          note: null,
          rejectionReason: null,
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, { id: 'wd-1', status: 'cancelled' }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          cashInHandPaise: 10000,
          pendingRemittancePaise: 0,
          remittablePaise: 10000,
          lifetimeCollectedPaise: 10000,
          lifetimeRemittedPaise: 0,
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(201, {
          id: 'rem-1',
          partnerId: 'dp1',
          amountPaise: 10000,
          mode: 'upi',
          reference: '412345678901',
          status: 'submitted',
          submittedAt: '2026-12-17T08:10:00Z',
        }),
      );
    globalThis.fetch = fetchMock;

    const acct = await deliveryApi.upsertPayoutAccount({
      method: 'upi',
      accountHolderName: 'Ravi Kumar',
      upiId: 'ravi@okhdfcbank',
    });
    expect(acct.upiId).toBe('ravi@okhdfcbank');

    const summary = await deliveryApi.getWithdrawalSummary();
    expect(summary.withdrawablePaise).toBe(40000);

    const wd = await deliveryApi.requestWithdrawal(25000);
    expect(wd.status).toBe('requested');

    const cancelled = await deliveryApi.cancelWithdrawal('wd-1');
    expect(cancelled.status).toBe('cancelled');

    const cod = await deliveryApi.getCodSummary();
    expect(cod.remittablePaise).toBe(10000);

    const rem = await deliveryApi.submitCodRemittance({
      amountPaise: 10000,
      mode: 'upi',
      reference: '412345678901',
    });
    expect(rem.status).toBe('submitted');
  });
});
