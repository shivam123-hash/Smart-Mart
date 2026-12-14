import { apiRequest, setAccessToken } from './apiClient';

function mockJsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: () => 'application/json',
    },
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

describe('apiRequest response logging', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    setAccessToken(null);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('logs development responses with sensitive values redacted', async () => {
    globalThis.fetch = jest.fn().mockResolvedValueOnce(
      mockJsonResponse(200, {
        accessToken: 'secret-token',
        user: { id: 'user-1', name: 'Customer Name', email: 'person@example.com' },
        products: [{ name: 'Apples', price: 100 }],
      }),
    );
    const consoleInfo = jest.spyOn(console, 'info').mockImplementation(() => {});

    await apiRequest('/products?page=1', { anonymous: true });

    expect(consoleInfo).toHaveBeenCalledWith('[API Response] GET /products (200)', {
      accessToken: '[REDACTED]',
      user: { id: 'user-1', name: '[REDACTED]', email: '[REDACTED]' },
      products: [{ name: 'Apples', price: 100 }],
    });
  });
});
