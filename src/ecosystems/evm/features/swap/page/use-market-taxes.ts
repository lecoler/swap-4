import { useRef } from 'preact/hooks';
import { resolveMarketTaxes } from '../../../domains/trading/market-tax';
import type { TradeTaxPolicy } from '../../../domains/trading/market-details';

/** 金额重报暂空时保留来源策略；已确认的新策略（包括空策略）立即替换。 */
export function useMarketTaxes(input: Parameters<typeof resolveMarketTaxes>[0] & { chainId: number; policyResolved: boolean }) {
  const key = [input.chainId, ...[input.tokenIn?.address.toLowerCase() ?? '', input.tokenOut?.address.toLowerCase() ?? ''].sort()].join(':');
  const retained = useRef<{ key: string; policy?: TradeTaxPolicy }>({ key });
  if (retained.current.key !== key) retained.current = { key };
  if (input.policyResolved) retained.current.policy = input.policy;
  return resolveMarketTaxes({ ...input, policy: retained.current.policy });
}
