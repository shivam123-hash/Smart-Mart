import { apiClient } from '../../../shared/api/apiClient';

export interface AddressView {
  id: string;
  label: string;
  line1: string;
  line2?: string | null;
  city: string;
  state?: string | null;
  pincode: string;
  lat: number;
  lng: number;
  phone: string;
  isDefault: boolean;
}

export interface CreateAddressPayload {
  label?: string;
  line1: string;
  line2?: string;
  city: string;
  state?: string;
  pincode: string;
  lat: number;
  lng: number;
  phone: string;
  isDefault?: boolean;
}

export type UpdateAddressPayload = Partial<CreateAddressPayload>;

export interface PincodeResolution {
  pincode: string;
  city: string;
  lat: number;
  lng: number;
}

export const addressApi = {
  listAddresses(): Promise<AddressView[]> {
    return apiClient.get<AddressView[]>('/addresses');
  },

  getAddress(id: string): Promise<AddressView> {
    return apiClient.get<AddressView>(`/addresses/${encodeURIComponent(id)}`);
  },

  createAddress(payload: CreateAddressPayload): Promise<AddressView> {
    return apiClient.post<AddressView>('/addresses', {
      ...payload,
      label: payload.label?.trim() || 'Home',
      line1: payload.line1.trim(),
      ...(payload.line2?.trim() ? { line2: payload.line2.trim() } : {}),
      city: payload.city.trim(),
      ...(payload.state?.trim() ? { state: payload.state.trim() } : {}),
      pincode: payload.pincode.trim(),
      phone: payload.phone.trim(),
    });
  },

  updateAddress(id: string, payload: UpdateAddressPayload): Promise<AddressView> {
    return apiClient.patch<AddressView>(`/addresses/${encodeURIComponent(id)}`, payload);
  },

  deleteAddress(id: string): Promise<{ deleted: true }> {
    return apiClient.delete<{ deleted: true }>(`/addresses/${encodeURIComponent(id)}`);
  },

  resolvePincode(pincode: string): Promise<PincodeResolution> {
    return apiClient.get<PincodeResolution>(`/pincodes/${encodeURIComponent(pincode.trim())}`, {
      anonymous: true,
    });
  },
};
