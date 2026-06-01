export type AppRouteId = 'swap' | 'liquidity' | 'portfolio' | 'history';

export interface AppRoute {
  id: AppRouteId;
  path: string;
  labelKey: string;
}

export const APP_ROUTES: AppRoute[] = [
  { id: 'swap', path: '/swap', labelKey: 'nav.swap' },
  { id: 'liquidity', path: '/liquidity', labelKey: 'nav.liquidity' },
  { id: 'portfolio', path: '/portfolio', labelKey: 'nav.portfolio' },
  { id: 'history', path: '/history', labelKey: 'nav.history' },
];

export const DEFAULT_ROUTE = APP_ROUTES[0];
