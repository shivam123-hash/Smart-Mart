import { setAccessToken, setApiBaseUrl } from '../../../shared/api/apiClient';
import { addressApi } from './addressApi';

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

describe('addressApi', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    setApiBaseUrl('http://49.13.70.253:9988/api/v1');
    setAccessToken('customer-token');
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('lists, creates, gets, updates, and deletes addresses', async () => {
    const sampleAddress = {
      id: 'addr-1',
      label: 'Home',
      line1: '12 Mandi Road',
      line2: 'Near Park',
      city: 'Pune',
      pincode: '411001',
      lat: 18.5204,
      lng: 73.8567,
      phone: '9876543210',
      isDefault: true,
    };

    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(mockJsonResponse(200, [sampleAddress]))
      .mockResolvedValueOnce(mockJsonResponse(201, sampleAddress))
      .mockResolvedValueOnce(mockJsonResponse(200, sampleAddress))
      .mockResolvedValueOnce(mockJsonResponse(200, { ...sampleAddress, label: 'Work' }))
      .mockResolvedValueOnce(mockJsonResponse(200, { deleted: true }));

    globalThis.fetch = fetchMock;

    const list = await addressApi.listAddresses();
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe('addr-1');

    const created = await addressApi.createAddress({
      label: 'Home',
      line1: '12 Mandi Road',
      line2: 'Near Park',
      city: 'Pune',
      pincode: '411001',
      lat: 18.5204,
      lng: 73.8567,
      phone: '9876543210',
      isDefault: true,
    });
    expect(created.pincode).toBe('411001');

    const one = await addressApi.getAddress('addr-1');
    expect(one.city).toBe('Pune');

    const updated = await addressApi.updateAddress('addr-1', { label: 'Work' });
    expect(updated.label).toBe('Work');

    const deleted = await addressApi.deleteAddress('addr-1');
    expect(deleted.deleted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it('resolves a 6-digit pincode via GET /pincodes/:pincode', async () => {
    globalThis.fetch = jest.fn().mockResolvedValueOnce(
      mockJsonResponse(200, {
        pincode: '560034',
        city: 'Bengaluru',
        lat: 12.9302,
        lng: 77.6201,
      }),
    );

    const resolved = await addressApi.resolvePincode('560034');
    expect(resolved.city).toBe('Bengaluru');
    expect(resolved.lat).toBe(12.9302);
  });
});
