export type AppRouteId = 'swap' | 'liquidity';

export interface AppRoute {
  id: AppRouteId;
  path: string;
  labelKey: string;
}

export const APP_ROUTES: AppRoute[] = [
  { id: 'swap', path: '/swap', labelKey: 'nav.swap' },
  { id: 'liquidity', path: '/liquidity', labelKey: 'nav.liquidity' },
];

export const DEFAULT_ROUTE = APP_ROUTES[0];
export const NAV_ROUTES = APP_ROUTES;
