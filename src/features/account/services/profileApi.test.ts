import { setAccessToken, setApiBaseUrl } from '../../../shared/api/apiClient';
import { profileApi } from './profileApi';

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

describe('profileApi', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    setApiBaseUrl('http://49.13.70.253:9988/api/v1');
    setAccessToken('user-token');
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('fetches and updates authenticated user profile via /auth/me', async () => {
    const consoleLog = jest.spyOn(console, 'log').mockImplementation(() => {});
    const user = {
      id: 'u1',
      name: 'Aman Sharma',
      email: 'aman@example.com',
      phone: '9876543210',
      role: 'customer',
      vendorId: null,
    };

    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(mockJsonResponse(200, user))
      .mockResolvedValueOnce(
        mockJsonResponse(200, { ...user, name: 'Aman Kumar', email: 'aman.k@example.com' }),
      );

    globalThis.fetch = fetchMock;

    const me = await profileApi.getProfile();
    expect(me.name).toBe('Aman Sharma');

    const payload = {
      name: '  Aman Kumar ',
      email: 'AMAN.K@Example.com',
      phoneToken: 'reg-token-123',
      currentPassword: 'Password123',
      gender: 'female' as const,
      image: 'file:///local/profile.jpg',
    };
    const updated = await profileApi.updateProfile(payload);
    expect(updated.name).toBe('Aman Kumar');
    expect(fetchMock.mock.calls[1][0]).toBe('http://49.13.70.253:9988/api/v1/auth/me');
    expect(fetchMock.mock.calls[1][1]).toMatchObject({
      method: 'PATCH',
      body: JSON.stringify({
        name: 'Aman Kumar',
        email: 'aman.k@example.com',
        phoneToken: 'reg-token-123',
        currentPassword: 'Password123',
        gender: 'female',
      }),
    });
    expect(consoleLog).toHaveBeenNthCalledWith(
      1,
      '[profileApi] GET http://49.13.70.253:9988/api/v1/auth/me',
    );
    expect(consoleLog).toHaveBeenNthCalledWith(
      2,
      '[profileApi] PATCH http://49.13.70.253:9988/api/v1/auth/me',
      { fields: ['name', 'email', 'phoneToken', 'currentPassword', 'gender'] },
    );
  });

  it('sends null when clearing an optional email address', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      mockJsonResponse(200, {
        id: 'u1',
        name: 'Aman Sharma',
        phone: '9876543210',
        role: 'customer',
      }),
    );
    globalThis.fetch = fetchMock;

    await profileApi.updateProfile({ email: '  ', currentPassword: 'Password123' });

    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      method: 'PATCH',
      body: JSON.stringify({ email: null, currentPassword: 'Password123' }),
    });
  });
});
