import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiClient } from '../../../shared/api/apiClient';

const FCM_TOKEN_STORAGE_KEY = '@smartmart/fcm_token';

export type DevicePlatform = 'android' | 'ios';

function getDevicePlatform(): DevicePlatform {
  return Platform.OS === 'ios' ? 'ios' : 'android';
}

export const devicesApi = {
  async getStoredToken(): Promise<string | null> {
    try {
      return await AsyncStorage.getItem(FCM_TOKEN_STORAGE_KEY);
    } catch {
      return null;
    }
  },

  async setStoredToken(token: string | null): Promise<void> {
    try {
      if (token && token.trim().length > 0) {
        await AsyncStorage.setItem(FCM_TOKEN_STORAGE_KEY, token.trim());
      } else {
        await AsyncStorage.removeItem(FCM_TOKEN_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  },

  async registerDevice(
    token: string,
    platform: DevicePlatform = getDevicePlatform(),
  ): Promise<void> {
    const trimmed = token.trim();
    if (trimmed.length < 20) return;
    await this.setStoredToken(trimmed);
    await apiClient.post<void>('/devices/register', {
      token: trimmed,
      platform,
    });
  },

  async unregisterDevice(token?: string): Promise<void> {
    const resolved = token?.trim() || (await this.getStoredToken());
    if (!resolved || resolved.length < 20) return;
    await apiClient.post<void>('/devices/unregister', {
      token: resolved,
    });
  },

  async syncStoredDeviceIfPresent(): Promise<void> {
    const token = await this.getStoredToken();
    if (!token) return;
    await this.registerDevice(token).catch(() => {});
  },
};
