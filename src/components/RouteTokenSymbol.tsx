import { compactAddress, isHexAddress } from '../domains/tokens/address-format';
import type { Token } from '../domains/routefi/types';

interface RouteTokenSymbolProps {
  value: string;
  token?: Token;
  loading?: boolean;
}

export function RouteTokenSymbol({ value, token, loading }: RouteTokenSymbolProps) {
  if (!isHexAddress(value)) return <span>{value}</span>;
  if (token) return <span>{token.symbol}</span>;
  if (loading) return <span>...</span>;
  return <span>{compactAddress(value)}</span>;
}
