import type { Token } from '../routefi/types';
import { isCommonToken } from '../tokens/common-tokens';
import type { TokenRiskSourceSummary, TokenRiskSummary } from './token-risk-model';

type TaxDirection = 'buy' | 'sell';

function parseSourceTaxBps(source: TokenRiskSourceSummary, direction: TaxDirection): number | undefined {
  if (source.status !== 'success') return undefined;
  if (source.id === 'honeypot' && source.simulationSuccess === false) return undefined;
  const value = direction === 'buy' ? source.buyTax : source.sellTax;
  if (value === undefined || value === null || !String(value).trim()) return undefined;
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 0) return undefined;
  const bps = source.taxFormat === 'fraction'
    ? numeric * 10_000
    : source.taxFormat === 'percent'
      ? numeric * 100
      : Number.NaN;
  if (!Number.isFinite(bps) || bps < 0 || bps > 10_000) return undefined;
  return Math.round(bps);
}

export function resolveThirdPartyTokenTaxBps(
  risk: TokenRiskSummary | undefined,
  direction: TaxDirection,
): number | undefined {
  const values = (risk?.sources ?? [])
    .map((source) => parseSourceTaxBps(source, direction))
    .filter((value): value is number => value !== undefined);
  if (!values.length) return undefined;
  return Math.ceil(values.reduce((total, value) => total + value, 0) / values.length);
}

function resolveTokenDirectionTax(input: {
  token: Token;
  risk?: TokenRiskSummary;
  direction: TaxDirection;
}): number | undefined {
  if (isCommonToken(input.token)) return 0;
  return resolveThirdPartyTokenTaxBps(input.risk, input.direction);
}

export function resolveThirdPartyPairTaxBps(input: {
  tokenIn: Token;
  tokenOut: Token;
  tokenInRisk?: TokenRiskSummary;
  tokenOutRisk?: TokenRiskSummary;
}): { buyTaxBps?: number; sellTaxBps?: number } {
  const inputSell = resolveTokenDirectionTax({ token: input.tokenIn, risk: input.tokenInRisk, direction: 'sell' });
  const outputBuy = resolveTokenDirectionTax({ token: input.tokenOut, risk: input.tokenOutRisk, direction: 'buy' });
  const inputBuy = resolveTokenDirectionTax({ token: input.tokenIn, risk: input.tokenInRisk, direction: 'buy' });
  const outputSell = resolveTokenDirectionTax({ token: input.tokenOut, risk: input.tokenOutRisk, direction: 'sell' });
  return {
    buyTaxBps: inputSell === undefined || outputBuy === undefined ? undefined : inputSell + outputBuy,
    sellTaxBps: inputBuy === undefined || outputSell === undefined ? undefined : inputBuy + outputSell,
  };
}
