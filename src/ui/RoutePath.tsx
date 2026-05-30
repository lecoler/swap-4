import type { Token } from '../routefi/types';

interface RoutePathProps {
  path?: string[];
  tokenIn?: Token;
  tokenOut?: Token;
}

export function RoutePath({ path, tokenIn, tokenOut }: RoutePathProps) {
  const display = path?.length ? path : [tokenIn?.symbol, tokenOut?.symbol].filter(Boolean);
  return <span>{display.length ? display.join(' -> ') : '--'}</span>;
}
