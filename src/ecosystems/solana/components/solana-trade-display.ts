import { formatDisplayNumber } from '../../../shared/format/number';
import { formatTokenSymbol } from '../../../shared/format/token-symbol';
import { formatSolanaUnits } from '../domains/amount';
import type { SolanaQuoteRoutePlanStep, SolanaToken } from '../domains/types';

export function solanaTokenSymbol(tokens: SolanaToken[] | undefined, mint: string | undefined): string | undefined {
  if (!mint) return undefined;
  return tokens?.find((token) => token.mint === mint)?.symbol;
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
  return `${formatted} ${formatTokenSymbol(token.symbol)}`;
}

export function routePlanLabel(routePlan: SolanaQuoteRoutePlanStep[] | undefined): string {
  const labels = routePlan?.map((step) => step.swapInfo?.label).filter(Boolean) as string[] | undefined;
  return labels?.length ? Array.from(new Set(labels)).join(' -> ') : '';
}
