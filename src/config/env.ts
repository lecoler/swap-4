export interface AppEnv {
  routeFiBaseUrl: string;
  riskApiBaseUrl: string;
  geckoTerminalBaseUrl: string;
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
  };
}
