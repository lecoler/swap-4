import type { InternalQuoteDetails } from '../quote-source';
import type { Token } from '../../trading/types';
import type { TokenRiskSummary } from '../../risk/token-risk-model';
import { resolveThirdPartyTokenTaxBps } from '../../risk/risk-tax';
import { isCommonToken } from '../../tokens/common-tokens';
import { combineTaxBps, validTaxBps } from '../../trading/tax-evidence';

/** 官方费率文本只描述本次交易方向，不能据此伪造反向费率。 */
export function parseInternalTaxRateBps(value?: string): number | undefined {
  if (!value?.trim()) return undefined;
  const text = value.replace(/%$/, '').trim();
  if (!text) return undefined;
  const percent = Number(text);
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) return undefined;
  const bps = Math.round(percent * 100);
  return validTaxBps(bps) ? bps : undefined;
}

export function resolveInternalTradeTax(input: {
  details?: InternalQuoteDetails;
  tokenIn?: Token;
  tokenOut?: Token;
  tokenInRisk?: TokenRiskSummary;
  tokenOutRisk?: TokenRiskSummary;
}) {
  const { details, tokenIn, tokenOut } = input;
  const mainAddress = details?.availableTokenAddress?.toLowerCase();
  const mainSide = mainAddress && tokenIn?.address.toLowerCase() === mainAddress ? 'in'
    : mainAddress && tokenOut?.address.toLowerCase() === mainAddress ? 'out' : undefined;
  if (!details || !mainSide || !tokenIn || !tokenOut) return undefined;
  const isSell = mainSide === 'in';
  const fallback = details.buyTaxBps === undefined && details.sellTaxBps === undefined
    ? parseInternalTaxRateBps(details.taxRateText) : undefined;
  const buyTaxBps = details.buyTaxBps === undefined && !isSell ? fallback : details.buyTaxBps ?? undefined;
  const sellTaxBps = details.sellTaxBps === undefined && isSell ? fallback : details.sellTaxBps ?? undefined;
  const directionTaxBps = isSell ? sellTaxBps : buyTaxBps;
  const mainTaxBps = directionTaxBps === undefined ? undefined : details.autoSlippageTaxBps ?? directionTaxBps;
  const raisedToken = isSell ? tokenOut : tokenIn;
  const raisedRisk = isSell ? input.tokenOutRisk : input.tokenInRisk;
  const raised = {
    buyTaxBps: resolveThirdPartyTokenTaxBps(raisedRisk, 'buy'),
    sellTaxBps: resolveThirdPartyTokenTaxBps(raisedRisk, 'sell'),
  };
  const raisedTaxBps = isCommonToken(raisedToken) ? 0 : isSell ? raised.buyTaxBps : raised.sellTaxBps;
  return {
    mainSide,
    main: { buyTaxBps, sellTaxBps },
    raised,
    // 内盘主币只用官方来源；官方缺失时不能用主币的第三方报告补成有效总税率。
    totalTaxBps: validTaxBps(mainTaxBps) && validTaxBps(raisedTaxBps)
      ? combineTaxBps(mainTaxBps, raisedTaxBps) : undefined,
  };
}
