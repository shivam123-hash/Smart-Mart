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

export type FaqCategory = 'orders' | 'payments' | 'delivery' | 'account';

export interface Faq {
  id: string;
  category: FaqCategory;
  question: string;
  answer: string;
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
  getFaqs(category?: FaqCategory, query?: string): Promise<Faq[]> {
    const params = new URLSearchParams();
    if (category) params.set('category', category);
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
