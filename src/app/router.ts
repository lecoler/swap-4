import { APP_ROUTES, DEFAULT_ROUTE, type AppRoute } from './routes';

export function routeFromHash(hash: string): AppRoute {
  const normalized = hash.replace(/^#/, '') || DEFAULT_ROUTE.path;
  return APP_ROUTES.find((route) => route.path === normalized) ?? DEFAULT_ROUTE;
}

export function routeHref(path: string): string {
  // Hash 路由对纯静态部署最稳，刷新页面不需要服务端 fallback。
  return `#${path}`;
}
