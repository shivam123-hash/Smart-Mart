import { apiClient, refreshAccessToken, setAccessToken } from '../../../shared/api/apiClient';

export type ApiRole = 'super_admin' | 'admin' | 'vendor' | 'staff' | 'customer' | 'delivery';

export type VehicleType = 'bicycle' | 'scooter' | 'motorcycle' | 'ev_scooter';

export type AppLanguage = 'en' | 'hi';

export type Gender = 'male' | 'female' | 'other' | 'prefer_not_to_say';

export interface RiderApplicationSummary {
  partnerId: string;
  status: 'pending' | 'active' | 'suspended';
  statusReason: string | null;
  kycStatus: 'not_started' | 'submitted' | 'verified' | 'rejected';
  kycRejectedReason: string | null;
  canGoOnline: boolean;
}

export interface SessionUser {
  id: string;
  name: string;
  role: ApiRole;
  email?: string | null;
  phone?: string;
  status?: string;
  vendorId?: string | null;
  gender?: Gender | null;
  language?: AppLanguage;
  roles?: ApiRole[];
  riderApplication?: RiderApplicationSummary | null;
}

export interface RiderApplicationResponse {
  applicationId: string;
  status: 'pending' | 'active' | 'suspended';
  kycStatus: 'not_started' | 'submitted' | 'verified' | 'rejected';
  next: 'switch_to_delivery_and_submit_kyc';
}

export interface AuthSessionResponse {
  accessToken: string;
  user: SessionUser;
}

export interface RequestOtpResponse {
  requestId: string;
  expiresInSec: number;
  devOtp?: string;
}

export interface VerifyOtpResponse {
  registrationToken: string;
  expiresInSec: number;
}

export interface ApplyVendorPayload {
  name: string;
  email: string;
  phone: string;
  password: string;
  storeName: string;
  address: {
    line1: string;
    line2?: string;
    city: string;
    state: string;
    pincode: string;
  };
  lat: number;
  lng: number;
}

export interface ApplyRiderPayload {
  name: string;
  email?: string;
  phone: string;
  password: string;
  vehicleType: VehicleType;
}

export interface ApplicationStatusResponse {
  message?: string;
  status?: string;
  userId?: string;
  vendorId?: string;
  partnerId?: string;
}

export const authApi = {
  async login(identifier: string, password: string): Promise<AuthSessionResponse> {
    const res = await apiClient.post<AuthSessionResponse>(
      '/auth/login',
      { identifier: identifier.trim().toLowerCase(), password },
      { anonymous: true },
    );
    setAccessToken(res.accessToken);
    return res;
  },

  async refresh(timeoutMs = 2500): Promise<string | null> {
    return refreshAccessToken(timeoutMs);
  },

  async logout(): Promise<void> {
    try {
      await apiClient.post<void>('/auth/logout');
    } finally {
      setAccessToken(null);
    }
  },

  async deleteAccount(password: string): Promise<void> {
    await apiClient.delete<void>('/auth/me', { body: { password } });
    setAccessToken(null);
  },

  async me(): Promise<SessionUser> {
    return apiClient.get<SessionUser>('/auth/me');
  },

  async requestOtp(phone: string): Promise<RequestOtpResponse> {
    return apiClient.post<RequestOtpResponse>(
      '/auth/register/request-otp',
      { phone: phone.trim() },
      { anonymous: true },
    );
  },

  async verifyOtp(input: {
    requestId: string;
    phone: string;
    otp: string;
  }): Promise<VerifyOtpResponse> {
    return apiClient.post<VerifyOtpResponse>(
      '/auth/register/verify-otp',
      {
        requestId: input.requestId,
        phone: input.phone.trim(),
        otp: input.otp.trim(),
      },
      { anonymous: true },
    );
  },

  async registerCustomer(input: {
    registrationToken: string;
    name: string;
    password: string;
    email?: string;
  }): Promise<AuthSessionResponse> {
    const payload: Record<string, string> = {
      registrationToken: input.registrationToken,
      name: input.name.trim(),
      password: input.password,
    };
    if (input.email && input.email.trim().length > 0) {
      payload.email = input.email.trim().toLowerCase();
    }
    const res = await apiClient.post<AuthSessionResponse>('/auth/register', payload, {
      anonymous: true,
    });
    setAccessToken(res.accessToken);
    return res;
  },

  async applyVendor(input: ApplyVendorPayload): Promise<ApplicationStatusResponse> {
    return apiClient.post<ApplicationStatusResponse>(
      '/auth/apply/vendor',
      {
        ...input,
        name: input.name.trim(),
        email: input.email.trim().toLowerCase(),
        phone: input.phone.trim(),
        storeName: input.storeName.trim(),
        address: {
          line1: input.address.line1.trim(),
          ...(input.address.line2?.trim() ? { line2: input.address.line2.trim() } : {}),
          city: input.address.city.trim(),
          state: input.address.state.trim(),
          pincode: input.address.pincode.trim(),
        },
      },
      { anonymous: true },
    );
  },

  async applyRider(input: ApplyRiderPayload): Promise<ApplicationStatusResponse> {
    const payload: Record<string, unknown> = {
      name: input.name.trim(),
      phone: input.phone.trim(),
      password: input.password,
      vehicleType: input.vehicleType,
    };
    if (input.email && input.email.trim().length > 0) {
      payload.email = input.email.trim().toLowerCase();
    }
    return apiClient.post<ApplicationStatusResponse>('/auth/apply/rider', payload, {
      anonymous: true,
    });
  },

  async requestPasswordResetOtp(identifier: string): Promise<RequestOtpResponse> {
    return apiClient.post<RequestOtpResponse>(
      '/auth/forgot-password/request-otp',
      { identifier: identifier.trim().toLowerCase() },
      { anonymous: true },
    );
  },

  async resetPassword(input: {
    requestId: string;
    otp: string;
    newPassword: string;
  }): Promise<{ reset: boolean }> {
    return apiClient.post<{ reset: boolean }>(
      '/auth/forgot-password/reset',
      {
        requestId: input.requestId,
        otp: input.otp.trim(),
        newPassword: input.newPassword,
      },
      { anonymous: true },
    );
  },

  async applyToDeliver(vehicleType: VehicleType): Promise<RiderApplicationResponse> {
    return apiClient.post<RiderApplicationResponse>('/auth/me/rider-application', {
      vehicleType,
    });
  },

  async switchRole(role: 'customer' | 'delivery'): Promise<AuthSessionResponse> {
    const res = await apiClient.post<AuthSessionResponse>('/auth/switch-role', {
      role,
    });
    setAccessToken(res.accessToken);
    return res;
  },
};
