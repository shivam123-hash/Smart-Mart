import { getAppEnv } from '../config/env';

const initialEnv = getAppEnv();
let apiBaseUrl = initialEnv.API_BASE_URL;
let webBaseUrl = initialEnv.WEB_BASE_URL;

let accessToken: string | null = null;
let refreshPromise: Promise<string | null> | null = null;

const sensitiveResponseKey = /access.?token|refresh.?token|password|secret|authorization|cookie|otp|e-?mail|phone|mobile|address|latitude|longitude|location|coordinates?/i;
const identityField = /^(name|fullName|firstName|lastName|displayName|username)$/i;
const identityContainer = /^(user|customer|rider|deliveryPartner|profile|recipient)$/i;

function sanitizeResponseForLogging(value: unknown, key = '', inIdentity = false): unknown {
  if (
    (sensitiveResponseKey.test(key) && typeof value !== 'boolean') ||
    (inIdentity && identityField.test(key))
  ) {
    return '[REDACTED]';
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeResponseForLogging(item, key, inIdentity));
  }
  if (value !== null && typeof value === 'object') {
    const identityContext = inIdentity || identityContainer.test(key);
    return Object.fromEntries(
      Object.entries(value).map(([childKey, childValue]) => [
        childKey,
        sanitizeResponseForLogging(childValue, childKey, identityContext),
      ]),
    );
  }
  return value;
}

function logApiResponse(method: string, path: string, status: number, payload?: unknown): void {
  if (!__DEV__) return;
  const endpoint = path.split('?')[0];
  console.info(
    `[API Response] ${method.toUpperCase()} ${endpoint} (${status})`,
    sanitizeResponseForLogging(payload),
  );
}

export function setApiBaseUrl(url: string): void {
  apiBaseUrl = url.replace(/\/+$/, '');
}

export function getApiBaseUrl(): string {
  return apiBaseUrl;
}

export function setWebBaseUrl(url: string): void {
  webBaseUrl = url.replace(/\/+$/, '');
}

export function getWebBaseUrl(): string {
  return webBaseUrl;
}

export function resolveMediaUrl(url?: string | null): string | undefined {
  if (!url) {
    return undefined;
  }
  const trimmed = url.trim();
  if (!trimmed) {
    return undefined;
  }
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('file:')
  ) {
    return trimmed;
  }
  return trimmed.startsWith('/') ? `${webBaseUrl}${trimmed}` : `${webBaseUrl}/${trimmed}`;
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  details?: unknown;

  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function httpErrorMessage(status: number): string {
  if (status === 401) return 'Your session has expired. Please sign in again.';
  if (status === 403) return 'You do not have permission to do that.';
  if (status === 404) return 'The requested information could not be found.';
  if (status === 409) return 'The information has changed. Please review it and try again.';
  if (status === 429) return 'Too many requests. Please wait a moment and try again.';
  if (status >= 500) return 'The service is temporarily unavailable. Please try again shortly.';
  return 'The request could not be completed. Please check the information and try again.';
}

export function getApiErrorMessage(
  error: unknown,
  fallback = 'Something went wrong. Please try again.',
): string {
  if (error instanceof ApiError) {
    if (error.status === 0) return error.message || fallback;
    const genericStatusMessages: Record<number, string> = {
      401: 'unauthorized',
      403: 'forbidden',
      404: 'not found',
      409: 'conflict',
      429: 'too many requests',
    };
    if (
      error.status >= 500 &&
      ['internal server error', 'an unexpected server error occurred.'].includes(
        error.message.toLowerCase(),
      )
    ) {
      return httpErrorMessage(error.status);
    }
    if (error.message.toLowerCase() === genericStatusMessages[error.status]) {
      return httpErrorMessage(error.status);
    }
    return error.message || httpErrorMessage(error.status);
  }
  if (error instanceof Error) {
    if (error.name === 'AbortError' || /timed out|timeout/i.test(error.message)) {
      return 'The request took too long. Check your connection and try again.';
    }
    if (/network request failed|failed to fetch|networkerror/i.test(error.message)) {
      return 'Could not connect to the service. Check your internet connection and try again.';
    }
    return fallback;
  }
  return fallback;
}

interface RequestOptions extends Omit<RequestInit, 'body' | 'headers'> {
  body?: unknown;
  headers?: Record<string, string>;
  anonymous?: boolean;
  timeoutMs?: number;
  silentStatuses?: number[];
  _retried?: boolean;
}

async function parseErrorResponse(response: Response): Promise<ApiError> {
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json') || contentType.includes('application/problem+json')) {
    try {
      const payload = (await response.json()) as Record<string, unknown>;
      const rawMessage = payload.detail ?? payload.message ?? payload.title;
      const message = Array.isArray(rawMessage)
        ? rawMessage.join(', ')
        : typeof rawMessage === 'string' && rawMessage.trim().length > 0
          ? rawMessage
        : httpErrorMessage(response.status);
      const code = typeof payload.type === 'string' ? payload.type : undefined;
      return new ApiError(message, response.status, code, payload);
    } catch {
      // Fall through to generic status message
    }
  }
  return new ApiError(httpErrorMessage(response.status), response.status);
}

/**
 * Single-flight refresh using the httpOnly refresh cookie.
 * Prevents concurrent 401 responses from sending duplicate refresh requests
 * and tripping server-side refresh-token reuse detection.
 */
export async function refreshAccessToken(timeoutMs = 3000): Promise<string | null> {
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${apiBaseUrl}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
      });

      if (!response.ok) {
        const error = await parseErrorResponse(response.clone());
        logApiResponse('POST', '/auth/refresh', response.status, {
          message: error.message,
          code: error.code,
          details: error.details,
        });
        setAccessToken(null);
        return null;
      }

      const data = (await response.json()) as { accessToken?: string };
      logApiResponse('POST', '/auth/refresh', response.status, data);
      const nextToken = data.accessToken ?? null;
      setAccessToken(nextToken);
      return nextToken;
    } catch {
      setAccessToken(null);
      return null;
    } finally {
      clearTimeout(timer);
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const {
    body,
    headers,
    anonymous = false,
    timeoutMs = 10000,
    _retried = false,
    ...init
  } = options;
  const method = init.method ?? 'GET';

  const requestHeaders: Record<string, string> = {
    Accept: 'application/json',
    ...headers,
  };

  if (body !== undefined && !(body instanceof FormData)) {
    requestHeaders['Content-Type'] = 'application/json';
  }

  if (!anonymous && accessToken) {
    requestHeaders.Authorization = `Bearer ${accessToken}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl}${path}`, {
      ...init,
      credentials: 'include',
      signal: controller.signal,
      headers: requestHeaders,
      body:
        body === undefined
          ? undefined
          : body instanceof FormData
            ? body
            : JSON.stringify(body),
    });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new ApiError(
        'The request took too long. Check your connection and try again.',
        0,
        'TIMEOUT',
      );
    }
    if (
      error instanceof TypeError &&
      /network request failed|failed to fetch|networkerror/i.test(error.message)
    ) {
      throw new ApiError(
        'Could not connect to the service. Check your internet connection and try again.',
        0,
        'NETWORK_ERROR',
      );
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 401 && !anonymous && !_retried) {
    const error = await parseErrorResponse(
      typeof response.clone === 'function' ? response.clone() : response,
    );
    logApiResponse(method, path, response.status, {
      message: error.message,
      code: error.code,
      details: error.details,
    });
    const newToken = await refreshAccessToken();
    if (newToken) {
      return apiRequest<T>(path, { ...options, _retried: true });
    }
  }

  if (!response.ok) {
    const error = await parseErrorResponse(response);
    if (!options.silentStatuses?.includes(response.status)) {
      logApiResponse(method, path, response.status, {
        message: error.message,
        code: error.code,
        details: error.details,
      });
    }
    throw error;
  }

  if (response.status === 204) {
    logApiResponse(method, path, response.status);
    return undefined as T;
  }

  const text = await response.text();
  if (!text) {
    logApiResponse(method, path, response.status);
    return undefined as T;
  }
  const data = JSON.parse(text) as T;
  logApiResponse(method, path, response.status, data);
  return data;
}

export const apiClient = {
  get: <T>(path: string, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'GET' }),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'POST', body }),
  put: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'PUT', body }),
  patch: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'PATCH', body }),
  delete: <T>(path: string, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: 'DELETE' }),
};
