import { apiClient } from '../../../shared/api/apiClient';

export type SupportIssueType =
  | 'delivery_failed'
  | 'missing_item'
  | 'damaged'
  | 'late'
  | 'payment'
  | 'refund_request'
  | 'other';

export type SupportTicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

export interface SupportTicketMessage {
  byRole: string | null;
  body: string;
  at: string;
}

export interface SupportTicketSummary {
  id: string;
  code: string;
  orderId: string | null;
  type: SupportIssueType;
  status: SupportTicketStatus;
  subject: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface SupportTicket extends SupportTicketSummary {
  description: string;
  resolution: string | null;
  messages: SupportTicketMessage[];
}

export interface PaginatedSupportTickets {
  data: SupportTicketSummary[];
  meta: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
}

export type FaqCategory = 'orders' | 'payments' | 'delivery' | 'account' | 'stores' | 'other';
export type FaqAudience = 'all' | 'customer' | 'delivery' | 'vendor';

export interface Faq {
  id: string;
  category: FaqCategory;
  question: string;
  answer: string;
  audience?: FaqAudience;
}

const FALLBACK_FAQS: Faq[] = [
  {
    id: 'offline-order-tracking',
    category: 'orders',
    audience: 'customer',
    question: 'Where can I check my order status?',
    answer: 'Open My Orders and select Track Order to see the latest status available.',
  },
  {
    id: 'offline-order-cancellation',
    category: 'orders',
    audience: 'customer',
    question: 'When can I cancel an order?',
    answer:
      'Cancellation is available while an order is still placed and its online payment is unpaid. Paid online orders cannot currently be cancelled in the app.',
  },
  {
    id: 'offline-payment',
    category: 'payments',
    audience: 'customer',
    question: 'My payment was charged but the order is still unpaid. What should I do?',
    answer:
      'Check the order again after a few minutes. If it still shows unpaid, do not pay again; contact support with your order and transaction details.',
  },
  {
    id: 'offline-delivery-otp',
    category: 'delivery',
    audience: 'customer',
    question: 'When should I share my delivery OTP?',
    answer:
      'Share the OTP with the delivery partner only at your door, after you have received your order.',
  },
  {
    id: 'offline-profile',
    category: 'account',
    audience: 'all',
    question: 'How do I update my profile?',
    answer: 'Open Profile and choose Edit Profile to update the details available for your account.',
  },
  {
    id: 'offline-delivery-profile',
    category: 'account',
    audience: 'delivery',
    question: 'How do I update my delivery account profile?',
    answer: 'Open your delivery profile and choose Edit Profile to update your account details.',
  },
];

export function getFallbackFaqs(audience: Exclude<FaqAudience, 'all'>): Faq[] {
  return FALLBACK_FAQS.filter(
    (faq) => faq.audience === 'all' || faq.audience === audience,
  );
}

export interface PublicSupportSettings {
  platformName: string;
  supportEmail: string;
  supportPhone: string;
  deliveryFeePaise: number;
  freeDeliveryThresholdPaise: number;
  serviceRadiusKm: number;
}

export const supportApi = {
  getFaqs(audience?: Exclude<FaqAudience, 'all'>, query?: string): Promise<Faq[]> {
    const params = new URLSearchParams();
    if (audience) params.set('audience', audience);
    if (query?.trim()) params.set('q', query.trim());
    const queryString = params.toString();
    return apiClient.get<Faq[]>(`/support/faqs${queryString ? `?${queryString}` : ''}`, {
      anonymous: true,
    });
  },

  getPublicSettings(): Promise<PublicSupportSettings> {
    return apiClient.get<PublicSupportSettings>('/settings/public', {
      anonymous: true,
    });
  },

  listTickets(
    page = 1,
    limit = 20,
    status?: SupportTicketStatus,
  ): Promise<PaginatedSupportTickets> {
    const statusQuery = status ? `&status=${encodeURIComponent(status)}` : '';
    return apiClient.get<PaginatedSupportTickets>(
      `/support/tickets?page=${page}&limit=${limit}${statusQuery}`,
    );
  },

  createTicket(input: {
    type: SupportIssueType;
    subject: string;
    description: string;
    orderId?: string;
  }): Promise<SupportTicket> {
    return apiClient.post<SupportTicket>('/support/tickets', input);
  },

  getTicket(ticketId: string): Promise<SupportTicket> {
    return apiClient.get<SupportTicket>(
      `/support/tickets/${encodeURIComponent(ticketId)}`,
    );
  },

  addMessage(ticketId: string, body: string): Promise<SupportTicket> {
    return apiClient.post<SupportTicket>(
      `/support/tickets/${encodeURIComponent(ticketId)}/messages`,
      { body },
    );
  },
};
