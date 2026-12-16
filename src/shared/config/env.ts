/**
 * Centralized runtime environment configuration for API, Web, and Socket endpoints.
 * Override via globalThis.__SMARTMART_ENV__ before initialization or pass HTTPS URLs for production.
 */
export interface AppEnvConfig {
  API_BASE_URL: string;
  WEB_BASE_URL: string;
  SOCKET_URL: string;
}

const DEFAULT_API_BASE_URL = 'http://49.13.70.253:9988/api/v1';
const DEFAULT_WEB_BASE_URL = 'http://49.13.70.253:9989';

function readGlobalEnv(): Partial<AppEnvConfig> {
  const g = globalThis as { __SMARTMART_ENV__?: Partial<AppEnvConfig> };
  return g.__SMARTMART_ENV__ ?? {};
}

export function getAppEnv(): AppEnvConfig {
  const overrides = readGlobalEnv();
  const apiBase = (overrides.API_BASE_URL || DEFAULT_API_BASE_URL).replace(/\/+$/, '');
  const webBase = (overrides.WEB_BASE_URL || DEFAULT_WEB_BASE_URL).replace(/\/+$/, '');
  const socketBase = (
    overrides.SOCKET_URL || apiBase.replace(/\/api\/v1\/?$/, '')
  ).replace(/\/+$/, '');

  return {
    API_BASE_URL: apiBase,
    WEB_BASE_URL: webBase,
    SOCKET_URL: socketBase,
  };
}
