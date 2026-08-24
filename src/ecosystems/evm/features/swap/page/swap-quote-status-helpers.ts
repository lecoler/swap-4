import type { QuoteResult, QuoteSide as SourceQuoteSide } from '../../../domains/quotes/quote-source';
import type { RouteFiOnchainRawQuote, RouteFiOnchainRoute } from '../../../domains/routefi/onchain/types';
import { isUnifiedV7RawQuote } from '../../../domains/unified/core/types';
import type { SwapStatus } from '../tx/swap-status';
import { shouldPauseQuoteForSubmitAttempt, type SubmitAttemptPhase } from '../tx/swap-submit-attempt';

export function getOnchainRouteFromQuoteResult(result?: QuoteResult): RouteFiOnchainRoute | undefined {
  if (result?.sourceId === 'unified-v7' && isUnifiedV7RawQuote(result.raw)) {
    return result.raw.executionPlan.mainRoute;
  }
  if (result?.sourceId !== 'routefi') return undefined;
  const raw = result.raw as Partial<RouteFiOnchainRawQuote> | undefined;
  return raw?.quote?.route?.legs?.length ? raw.quote.route : undefined;
}

export function toSourceQuoteSide(side: 'EXACT_INPUT' | 'EXACT_OUTPUT'): SourceQuoteSide {
  return side === 'EXACT_INPUT' ? 'exactIn' : 'exactOut';
}

export function shouldPauseQuotePolling(submitPhase: SubmitAttemptPhase = 'idle'): boolean {
  return shouldPauseQuoteForSubmitAttempt(submitPhase);
}

function normalizeInternalProgressPercent(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined;
  // 内盘来源可能返回 0-1 比例或 0-100 百分比；业务判断先统一成百分比。
  return value > 0 && value <= 1 ? value * 100 : value;
}

export function resolveQuoteReadyStatus(result: QuoteResult): SwapStatus {
  const details = result.internalDetails;
  if (!details) return 'previewReady';
  if ((normalizeInternalProgressPercent(details.progressRate) ?? 0) >= 100) return 'launched';
  if (details.kind === 'fourmeme' && details.status !== undefined && details.status !== 0) return 'tradingUnavailable';
  if (details.kind === 'openfour' && details.status !== undefined && details.status !== 0) return 'tradingUnavailable';
  if (details.kind === 'flap' && details.status !== undefined && details.status !== 1) return 'tradingUnavailable';
  if (details.kind === 'cheese' && details.status !== undefined && details.status !== 0) return 'tradingUnavailable';
  return 'previewReady';
}
