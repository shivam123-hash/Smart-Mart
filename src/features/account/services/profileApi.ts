import { apiClient, getApiBaseUrl } from '../../../shared/api/apiClient';
import type { SessionUser } from '../../auth/services/authApi';

export interface UpdateProfilePayload {
  name?: string;
  email?: string | null;
  phoneToken?: string;
  currentPassword?: string;
}

export const profileApi = {
  getProfile(): Promise<SessionUser> {
    console.log(`[profileApi] GET ${getApiBaseUrl()}/auth/me`);
    return apiClient.get<SessionUser>('/auth/me');
  },

  updateProfile(payload: UpdateProfilePayload): Promise<SessionUser> {
    const body: UpdateProfilePayload = {};
    if (payload.name !== undefined && payload.name.trim().length > 0) {
      body.name = payload.name.trim();
    }
    if (payload.email !== undefined) {
      body.email =
        payload.email === null || payload.email.trim().length === 0
          ? null
          : payload.email.trim().toLowerCase();
    }
    if (payload.phoneToken !== undefined && payload.phoneToken.trim().length > 0) {
      body.phoneToken = payload.phoneToken.trim();
    }
    if (payload.currentPassword !== undefined && payload.currentPassword.length > 0) {
      body.currentPassword = payload.currentPassword;
    }
    console.log(`[profileApi] PATCH ${getApiBaseUrl()}/auth/me`, {
      fields: Object.keys(body),
    });
    return apiClient.patch<SessionUser>('/auth/me', body);
  },
};
