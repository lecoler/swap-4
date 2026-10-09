import { MAX_SLIPPAGE_BPS } from '../../../../shared/settings/slippage';
import { AUTO_SLIPPAGE_EXTRA_BPS } from '../quotes/slippage-policy';
import type { TokenTaxPolicy } from './market-details';

export type TaxEvidenceSource = 'account-simulation' | 'path-simulation' | 'internal' | 'third-party';

/** 只接受经过引擎校验、属于当前交易上下文的原始扣减；不包含市场缓冲。 */
export interface TradeTaxEvidence {
  bps: number;
  source: TaxEvidenceSource;
}

export function validTaxBps(value: number | undefined | null): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 10_000;
}

/** 两段依次扣减的税率，按剩余比例合成，避免重复扣除同一部分。 */
export function combineTaxBps(first: number, second: number): number {
  return Math.ceil(first + (10_000 - first) * second / 10_000);
}

/** 模式已声明的 EI/EO 费率基数；没有有效方向费率时保持未知。 */
export function officialTaxBasis(policy: TokenTaxPolicy, side: 'buy' | 'sell', exactOutput?: boolean): number | undefined {
  if (!validTaxBps(policy[`${side}TaxBps`]))return undefined;
  const basis = (exactOutput ? policy[`${side}ExactOutBasisBps`] : undefined) ?? policy[`${side}BasisBps`] ?? policy[`${side}TaxBps`];
  return validTaxBps(basis) ? basis : undefined;
}

export function scopedTaxPolicy(policy: TokenTaxPolicy | undefined, scope?: string): TokenTaxPolicy | undefined {
  if (!policy || policy.routeScope && policy.routeScope !== scope) return undefined;
  const value = { ...policy };
  for (const field of ['buyTaxBps', 'sellTaxBps', 'transferTaxBps'] as const)
    if (!validTaxBps(value[field]))value[field] = undefined;
  return value;
}

export function resolveTradeSlippage(input: {
  enabled: boolean;
  manualBps: number;
  totalTax?: TradeTaxEvidence;
  thirdPartyTaxBps?: number;
  blocked?: 'zero-output' | 'slippage-too-high';
  blockedSlippageBps?: number;
}) {
  if (!input.enabled) return { slippageBps: input.manualBps, source: 'manual' as const };
  if (input.blocked) {
    return {
      slippageBps: input.blockedSlippageBps ?? input.manualBps,
      source: 'blocked' as const,
      blocked: input.blocked,
    };
  }
  const evidence = validTaxBps(input.totalTax?.bps)
    ? input.totalTax
    : validTaxBps(input.thirdPartyTaxBps)
      ? { bps: input.thirdPartyTaxBps, source: 'third-party' as const }
      : undefined;
  if (!evidence) return { slippageBps: input.manualBps, source: 'manual-fallback' as const };
  const slippageBps = evidence.bps + AUTO_SLIPPAGE_EXTRA_BPS;
  return {
    slippageBps,
    source: evidence.source,
    evidence,
    blocked: slippageBps > MAX_SLIPPAGE_BPS ? 'slippage-too-high' as const : undefined,
  };
}
