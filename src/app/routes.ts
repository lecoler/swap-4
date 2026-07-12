export type AppRouteId = 'swap' | 'liquidity' | 'transactions';
export type AppRouteIcon = 'swap' | 'liquidity' | 'transactions';

export interface AppRoute {
  id: AppRouteId;
  path: string;
  labelKey: string;
  icon: AppRouteIcon;
}

export const APP_ROUTES: AppRoute[] = [
  { id: 'swap', path: '/swap', labelKey: 'Swap', icon: 'swap' },
  { id: 'liquidity', path: '/liquidity', labelKey: 'Liquidity', icon: 'liquidity' },
  { id: 'transactions', path: '/transactions', labelKey: 'Transaction records', icon: 'transactions' },
];

export const DEFAULT_ROUTE = APP_ROUTES[0];
export const NAV_ROUTES = APP_ROUTES;
