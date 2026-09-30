import { resolveThirdPartyTokenTaxBps } from '../risk/risk-tax';
import type { TokenRiskSummary } from '../risk/token-risk-model';
import { isCommonToken } from '../tokens/common-tokens';
import { combineTaxBps, validTaxBps } from './tax-evidence';
import type { Token } from './types';
import type { ResolvedTradeTaxes, TokenTaxPolicy, TradeTaxPolicy } from './market-details';

export const ordinaryTaxPolicy: TradeTaxPolicy = { id: 'ordinary', showPathTax: true, probeTransferTax: true, tokens: {} };

export function resolveMarketTaxes(input: {
  policy?: TradeTaxPolicy; tokenIn?: Token; tokenOut?: Token;
  tokenInRisk?: TokenRiskSummary; tokenOutRisk?: TokenRiskSummary;
}): ResolvedTradeTaxes {
  const policy = input.policy ?? ordinaryTaxPolicy;
  const read = (token: Token | undefined, risk: TokenRiskSummary | undefined): TokenTaxPolicy | undefined => {
    if (!token) return undefined;
    const configured = policy.tokens[token.address.toLowerCase()];
    const value: TokenTaxPolicy = configured ?? { source: 'third-party', buyTaxBps: resolveThirdPartyTokenTaxBps(risk, 'buy'), sellTaxBps: resolveThirdPartyTokenTaxBps(risk, 'sell') };
    return { ...value,
      buyTaxBps: validTaxBps(value.buyTaxBps) ? value.buyTaxBps : undefined,
      sellTaxBps: validTaxBps(value.sellTaxBps) ? value.sellTaxBps : undefined,
      transferTaxBps: validTaxBps(value.transferTaxBps) ? value.transferTaxBps : undefined };
  };
  const a = read(input.tokenIn, input.tokenInRisk);
  const b = read(input.tokenOut, input.tokenOutRisk);
  const direction = (value: TokenTaxPolicy | undefined, token: Token | undefined, sell: boolean) => {
    const displayed = sell ? value?.sellTaxBps : value?.buyTaxBps;
    if (value?.source === 'official') return validTaxBps(displayed)
      ? (sell ? value.sellBasisBps : value.buyBasisBps) ?? displayed : undefined;
    return token && isCommonToken(token) ? 0 : displayed;
  };
  const hasOfficial = a?.source === 'official' || b?.source === 'official';
  const inBps = direction(a, input.tokenIn, true);
  const outBps = direction(b, input.tokenOut, false);
  const evidence = hasOfficial && validTaxBps(inBps) && validTaxBps(outBps)
    ? { bps: combineTaxBps(inBps, outBps), source: 'internal' as const } : undefined;
  const mainBps = a?.source === 'official' && b?.source === 'official' ? evidence?.bps
    : a?.source === 'official' ? inBps : b?.source === 'official' ? outBps : undefined;
  return { policy, tokenIn: a, tokenOut: b, evidence, valuationTaxBps: validTaxBps(mainBps) ? mainBps : undefined,
    // 兼容当前普通交易第三方兜底的相加口径，不改动其自动滑点算法。
    thirdPartyTaxBps: !hasOfficial && validTaxBps(inBps) && validTaxBps(outBps) ? inBps + outBps : undefined };
}
