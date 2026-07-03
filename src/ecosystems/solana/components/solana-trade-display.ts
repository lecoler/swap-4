import { formatDisplayNumber } from '../../../shared/format/number';
import { formatSolanaUnits } from '../domains/amount';
import type { SolanaQuoteRoutePlanStep, SolanaToken } from '../domains/types';
import { compactSolanaValue } from './solana-ui-adapters';

export function formatSolanaPriceImpactPercent(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const numeric = Math.abs(Number(value));
  if (!Number.isFinite(numeric)) return undefined;
  const precision = numeric < 0.01 ? 4 : 2;
  const formatted = formatDisplayNumber(numeric, precision);
  return formatted ? `${formatted}%` : undefined;
}

export function solanaTokenSymbol(tokens: SolanaToken[] | undefined, mint: string | undefined): string | undefined {
  if (!mint) return undefined;
  return tokens?.find((token) => token.mint === mint)?.symbol ?? compactSolanaValue(mint);
}

export function solanaTokenByMint(tokens: Array<SolanaToken | undefined>, mint: string | undefined): SolanaToken | undefined {
  if (!mint) return undefined;
  return tokens.find((token) => token?.mint === mint);
}

export function formatSolanaRouteAmount(
  rawAmount: string | undefined,
  token: SolanaToken | undefined,
): string | undefined {
  if (!rawAmount || !token) return undefined;
  const decimal = formatSolanaUnits(BigInt(rawAmount), token.decimals);
  const formatted = formatDisplayNumber(decimal, 6) ?? decimal;
  return `${formatted} ${token.symbol}`;
}

export function routePlanLabel(routePlan: SolanaQuoteRoutePlanStep[] | undefined): string {
  const labels = routePlan?.map((step) => step.swapInfo?.label).filter(Boolean) as string[] | undefined;
  return labels?.length ? Array.from(new Set(labels)).join(' -> ') : '';
}
