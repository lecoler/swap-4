import { resolveThirdPartyTokenTaxBps } from '../risk/risk-tax';
import type { TokenRiskSummary } from '../risk/token-risk-model';
import { isCommonToken } from '../tokens/common-tokens';
import { combineTaxBps, officialTaxBasis, scopedTaxPolicy, validTaxBps } from './tax-evidence';
import type { Token } from './types';
import type { ResolvedTradeTaxes, TokenTaxPolicy, TradeTaxPolicy } from './market-details';

export const ordinaryTaxPolicy: TradeTaxPolicy = { id: 'ordinary', showPathTax: true, probeTransferTax: true, tokens: {} };

export function resolveMarketTaxes(input: {
  policy?: TradeTaxPolicy; tokenIn?: Token; tokenOut?: Token;
  tokenInRisk?: TokenRiskSummary; tokenOutRisk?: TokenRiskSummary;
  routeScopes?: Readonly<Record<string, string>>; exactOutput?: boolean;
}): ResolvedTradeTaxes {
  const policy = input.policy ?? ordinaryTaxPolicy;
  const read = (token: Token | undefined, risk: TokenRiskSummary | undefined, side: 'buy' | 'sell') => {
    if (!token) return [] as const;
    const address = token.address.toLowerCase();
    const configured = scopedTaxPolicy(policy.tokens[address], input.routeScopes?.[address]);
    const value: TokenTaxPolicy = configured ?? { source: 'third-party', buyTaxBps: resolveThirdPartyTokenTaxBps(risk, 'buy'), sellTaxBps: resolveThirdPartyTokenTaxBps(risk, 'sell') };
    const displayed = value[`${side}TaxBps`];
    const basis = value.source === 'official'
      ? officialTaxBasis(value, side, input.exactOutput)
      : isCommonToken(token) ? 0 : displayed;
    return [value, basis] as const;
  };
  const [a, inBps] = read(input.tokenIn, input.tokenInRisk, 'sell');
  const [b, outBps] = read(input.tokenOut, input.tokenOutRisk, 'buy');
  const officialIn = a?.source === 'official', officialOut = b?.source === 'official';
  const hasOfficial = officialIn || officialOut;
  const evidence = hasOfficial && validTaxBps(inBps) && validTaxBps(outBps)
    ? { bps: combineTaxBps(inBps, outBps), source: 'internal' as const } : undefined;
  const mainBps = officialIn ? officialOut ? evidence?.bps : inBps : officialOut ? outBps : undefined;
  return { policy, tokenIn: a, tokenOut: b, evidence, valuationTaxBps: mainBps,
    // 兼容当前普通交易第三方兜底的相加口径，不改动其自动滑点算法。
    thirdPartyTaxBps: !hasOfficial && validTaxBps(inBps) && validTaxBps(outBps) ? inBps + outBps : undefined };
}
