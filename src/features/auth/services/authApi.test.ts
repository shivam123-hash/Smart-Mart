import {
  ApiError,
  getAccessToken,
  setAccessToken,
  setApiBaseUrl,
} from '../../../shared/api/apiClient';
import { authApi } from './authApi';

function mockJsonResponse(status: number, body?: unknown, contentType = 'application/json') {
  const text = body === undefined ? '' : JSON.stringify(body);
  const res = {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (key: string) => (key.toLowerCase() === 'content-type' ? contentType : null),
    },
    json: async () => body,
    text: async () => text,
    clone: () => res,
  };
  return res as unknown as Response;
}

describe('authApi & apiClient', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    setApiBaseUrl('http://localhost:4000/api/v1');
    setAccessToken(null);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('logs in with normalized identifier and stores accessToken in memory', async () => {
    const fetchMock = jest.fn().mockResolvedValueOnce(
      mockJsonResponse(200, {
        accessToken: 'access-123',
        user: { id: 'u1', name: 'Aman', role: 'customer', phone: '9876543210' },
      }),
    );
    globalThis.fetch = fetchMock;

    const session = await authApi.login('  User@Example.COM ', 'Str0ng!Pass');

    expect(session.accessToken).toBe('access-123');
    expect(getAccessToken()).toBe('access-123');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:4000/api/v1/auth/login',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        body: JSON.stringify({ identifier: 'user@example.com', password: 'Str0ng!Pass' }),
      }),
    );
  });

  it('performs single-flight refresh on 401 and retries the original /auth/me call', async () => {
    setAccessToken('expired-token');
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(mockJsonResponse(401, { detail: 'Token expired' }))
      .mockResolvedValueOnce(mockJsonResponse(200, { accessToken: 'fresh-token' }))
      .mockResolvedValueOnce(
        mockJsonResponse(200, { id: 'u1', name: 'Aman', role: 'customer' }),
      );
    globalThis.fetch = fetchMock;

    const me = await authApi.me();

    expect(me.id).toBe('u1');
    expect(getAccessToken()).toBe('fresh-token');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[1][0]).toBe('http://localhost:4000/api/v1/auth/refresh');
  });

  it('completes 3-step customer registration flow (request-otp -> verify-otp -> register)', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(mockJsonResponse(200, { requestId: 'req-1', expiresInSec: 300 }))
      .mockResolvedValueOnce(
        mockJsonResponse(200, { registrationToken: 'reg-tok', expiresInSec: 600 }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(201, {
          accessToken: 'new-access',
          user: { id: 'u2', name: 'Aman Sharma', role: 'customer', phone: '9876543210' },
        }),
      );
    globalThis.fetch = fetchMock;

    const otpRes = await authApi.requestOtp('9876543210');
    const verifyRes = await authApi.verifyOtp({
      requestId: otpRes.requestId,
      phone: '9876543210',
      otp: '482913',
    });
    const regRes = await authApi.registerCustomer({
      registrationToken: verifyRes.registrationToken,
      name: 'Aman Sharma',
      password: 'Str0ng!Pass',
    });

    expect(regRes.user.role).toBe('customer');
    expect(getAccessToken()).toBe('new-access');
  });

  it('submits vendor and rider applications and parses RFC 7807 errors', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(mockJsonResponse(201, { status: 'pending' }))
      .mockResolvedValueOnce(
        mockJsonResponse(
          400,
          { detail: 'phone must be 10 digits', title: 'Bad Request' },
          'application/problem+json',
        ),
      );
    globalThis.fetch = fetchMock;

    const vendorRes = await authApi.applyVendor({
      name: 'Priya Sharma',
      email: 'PRIYA@Example.com',
      phone: '9876543210',
      password: 'Str0ng!Pass',
      storeName: 'Sharma Fresh Mandi',
      address: {
        line1: '12 Mandi Road',
        city: 'Pune',
        state: 'Maharashtra',
        pincode: '411001',
      },
      lat: 18.5204,
      lng: 73.8567,
    });
    expect(vendorRes.status).toBe('pending');

    await expect(
      authApi.applyRider({
        name: 'Ramesh',
        phone: '123',
        password: 'Str0ng!Pass',
        vehicleType: 'scooter',
      }),
    ).rejects.toThrow(ApiError);
  });

  it('clears in-memory accessToken on logout even if server returns 204', async () => {
    setAccessToken('active-token');
    const fetchMock = jest.fn().mockResolvedValueOnce(mockJsonResponse(204));
    globalThis.fetch = fetchMock;

    await authApi.logout();

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:4000/api/v1/auth/logout',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(getAccessToken()).toBeNull();
  });

  it('submits the current password and clears the access token after account deletion', async () => {
    setAccessToken('active-token');
    const fetchMock = jest.fn().mockResolvedValueOnce(mockJsonResponse(204));
    globalThis.fetch = fetchMock;

    await authApi.deleteAccount('CurrentPassword123');

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:4000/api/v1/auth/me',
      expect.objectContaining({
        method: 'DELETE',
        body: JSON.stringify({ password: 'CurrentPassword123' }),
        headers: expect.objectContaining({
          Authorization: 'Bearer active-token',
        }),
      }),
    );
    expect(getAccessToken()).toBeNull();
  });

  it('supports password reset OTP flow, customer-to-delivery application, and role switching', async () => {
    setAccessToken('customer-token');
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        mockJsonResponse(200, { requestId: 'reset-req-1', expiresInSec: 300 }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, { reset: true }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(201, {
          applicationId: 'dp1',
          status: 'pending',
          kycStatus: 'not_started',
          next: 'switch_to_delivery_and_submit_kyc',
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          accessToken: 'rider-access',
          user: { id: 'u1', name: 'Aman', role: 'delivery', roles: ['customer', 'delivery'] },
        }),
      );
    globalThis.fetch = fetchMock;

    const reqRes = await authApi.requestPasswordResetOtp('9876543210');
    expect(reqRes.requestId).toBe('reset-req-1');

    const resetRes = await authApi.resetPassword({
      requestId: 'reset-req-1',
      otp: '123456',
      newPassword: 'NewPassword123',
    });
    expect(resetRes.reset).toBe(true);

    const riderApp = await authApi.applyToDeliver('scooter');
    expect(riderApp.applicationId).toBe('dp1');
    expect(riderApp.next).toBe('switch_to_delivery_and_submit_kyc');

    const switched = await authApi.switchRole('delivery');
    expect(switched.user.role).toBe('delivery');
    expect(getAccessToken()).toBe('rider-access');
  });
});
