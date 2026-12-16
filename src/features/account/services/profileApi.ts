import { apiClient, getApiBaseUrl } from '../../../shared/api/apiClient';
import type { AppLanguage, Gender, SessionUser } from '../../auth/services/authApi';

export interface UpdateProfilePayload {
  name?: string;
  email?: string | null;
  phone?: string;
  phoneToken?: string;
  currentPassword?: string;
  gender?: Gender | null;
  language?: AppLanguage;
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
    if (payload.phone !== undefined && payload.phone.trim().length > 0) {
      body.phone = payload.phone.trim();
    }
    if (payload.phoneToken !== undefined && payload.phoneToken.trim().length > 0) {
      body.phoneToken = payload.phoneToken.trim();
    }
    if (payload.currentPassword !== undefined && payload.currentPassword.length > 0) {
      body.currentPassword = payload.currentPassword;
    }
    if (payload.gender !== undefined) {
      body.gender = payload.gender;
    }
    if (payload.language !== undefined) {
      body.language = payload.language;
    }
    console.log(`[profileApi] PATCH ${getApiBaseUrl()}/auth/me`, {
      fields: Object.keys(body),
    });
    return apiClient.patch<SessionUser>('/auth/me', body);
  },
};
