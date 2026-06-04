import { APP_ROUTES, DEFAULT_ROUTE, type AppRoute } from './routes';

function normalizeRoutePath(pathname: string): string {
  if (!pathname || pathname === '/') return DEFAULT_ROUTE.path;
  return pathname;
}

export function routeFromLocation(pathname: string): AppRoute {
  const normalized = normalizeRoutePath(pathname);
  return APP_ROUTES.find((route) => route.path === normalized) ?? DEFAULT_ROUTE;
}

export function routeHref(path: string): string {
  return path;
}
