import { compactAddress, isHexAddress } from '../domains/tokens/address-format';
import type { Token } from '../domains/trading/types';

interface RouteTokenSymbolProps {
  value: string;
  token?: Token;
  loading?: boolean;
}

export function RouteTokenSymbol({ value, token, loading }: RouteTokenSymbolProps) {
  if (!isHexAddress(value)) return <span class="route-token-symbol" title={value}>{value}</span>;
  if (token) return <span class="route-token-symbol" title={token.symbol}>{token.symbol}</span>;
  if (loading) return <span class="route-token-symbol">...</span>;
  return <span class="route-token-symbol" title={value}>{compactAddress(value)}</span>;
}
