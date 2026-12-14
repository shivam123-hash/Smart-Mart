import { setAccessToken, setApiBaseUrl, setWebBaseUrl } from '../../../shared/api/apiClient';
import { getFallbackFaqs, supportApi } from './supportApi';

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

describe('supportApi', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    setApiBaseUrl('http://localhost:4000/api/v1');
    setWebBaseUrl('http://localhost:3000');
    setAccessToken('customer-token');
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('creates a ticket, loads it, lists tickets, and appends a reply', async () => {
    const ticket = {
      id: 'ticket-1',
      code: 'ISS-20261208-0001',
      type: 'payment',
      status: 'open',
      subject: 'Payment issue',
      description: 'I was charged twice.',
      messages: [],
    };
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(mockJsonResponse(201, ticket))
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          data: [ticket],
          meta: { page: 1, limit: 20, total: 1, pages: 1 },
        }),
      )
      .mockResolvedValueOnce(mockJsonResponse(200, ticket))
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          ...ticket,
          status: 'in_progress',
          messages: [{ byRole: 'customer', body: 'Please check.', at: '2026-12-08T10:00:00Z' }],
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, [
          {
            id: '1',
            category: 'orders',
            question: 'How do I track my order?',
            answer: 'Track it in My Orders.',
          },
        ]),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(200, {
          platformName: 'Tokri',
          supportEmail: 'support@tokri.app',
          supportPhone: '9000000000',
          deliveryFeePaise: 2900,
          freeDeliveryThresholdPaise: 49900,
          serviceRadiusKm: 5,
        }),
      );
    globalThis.fetch = fetchMock;

    const created = await supportApi.createTicket({
      type: 'payment',
      subject: 'Payment issue',
      description: 'I was charged twice.',
    });
    expect(created.code).toBe('ISS-20261208-0001');

    const list = await supportApi.listTickets(1, 20, 'open');
    expect(list.data).toHaveLength(1);
    expect(fetchMock.mock.calls[1][0]).toContain('/support/tickets?page=1&limit=20&status=open');

    const detail = await supportApi.getTicket('ticket-1');
    expect(detail.id).toBe('ticket-1');

    const reply = await supportApi.addMessage('ticket-1', 'Please check.');
    expect(reply.status).toBe('in_progress');

    const faqs = await supportApi.getFaqs('customer', 'track');
    expect(faqs[0].category).toBe('orders');
    expect(fetchMock.mock.calls[4][0]).toContain('/support/faqs?audience=customer&q=track');

    const settings = await supportApi.getPublicSettings();
    expect(settings.supportEmail).toBe('support@tokri.app');
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it('provides saved help articles for the selected audience when the FAQ API is unavailable', () => {
    const customerFaqs = getFallbackFaqs('customer');
    const deliveryFaqs = getFallbackFaqs('delivery');

    expect(customerFaqs.length).toBeGreaterThan(0);
    expect(customerFaqs.every((faq) => faq.audience === 'customer' || faq.audience === 'all')).toBe(true);
    expect(deliveryFaqs.some((faq) => faq.audience === 'delivery')).toBe(true);
  });
});
