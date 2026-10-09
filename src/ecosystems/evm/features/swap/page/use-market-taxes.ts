import { useRef } from 'preact/hooks';
import { resolveMarketTaxes } from '../../../domains/trading/market-tax';
import type { TradeTaxPolicy } from '../../../domains/trading/market-details';

/** 金额重报暂空时保留来源策略；已确认的新策略（包括空策略）立即替换。 */
export function useMarketTaxes(input: Parameters<typeof resolveMarketTaxes>[0] & { chainId: number; policyResolved: boolean }) {
  const key = `${input.chainId}:${[input.tokenIn?.address, input.tokenOut?.address].map(a => a?.toLowerCase()).sort().join(':')}`;
  const retained = useRef<{ key: string; policy?: TradeTaxPolicy; routeScopes?: Readonly<Record<string, string>> }>({ key });
  if (retained.current.key !== key) retained.current = { key };
  if (input.policyResolved) retained.current.policy = input.policy;
  if (input.routeScopes)retained.current.routeScopes = input.routeScopes;
  return resolveMarketTaxes({ ...input, ...retained.current });
}
