export interface AppEnv {
  routeFiBaseUrl: string;
  riskApiBaseUrl: string;
  geckoTerminalBaseUrl: string;
  klineApiBaseUrl: string;
}

export function getEnv(): AppEnv {
  return {
    routeFiBaseUrl:
      import.meta.env.VITE_ROUTEFI_API_BASE_URL?.replace(/\/$/, '') || '/api',
    riskApiBaseUrl:
      import.meta.env.VITE_RISK_API_BASE_URL?.replace(/\/$/, '') ||
      'https://api.gopluslabs.io/api/v1',
    geckoTerminalBaseUrl:
      import.meta.env.VITE_GECKO_API_BASE_URL?.replace(/\/$/, '') ||
      'https://api.geckoterminal.com/api/v2',
    klineApiBaseUrl:
      import.meta.env.VITE_KLINE_API_BASE_URL?.replace(/\/$/, '') ||
      (import.meta.env.DEV ? '/musk-api' : 'https://app.muskcloud.club'),
  };
}
