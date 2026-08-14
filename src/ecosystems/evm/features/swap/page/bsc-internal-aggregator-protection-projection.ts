import { computeExactInputAmountOutMin } from '../../../domains/quotes/exact-input-min-receive';
import type { BscInternalAggregatorIntent, BscInternalAggregatorRawQuote } from '../../../domains/quotes/internal/aggregator/bsc-internal-aggregator-types';
import type { QuoteResult } from '../../../domains/quotes/quote-source';

function sameAddress(left: string | undefined, right: string | undefined): boolean {
  return (left ?? '').toLowerCase() === (right ?? '').toLowerCase();
}

function sameIntent(left: BscInternalAggregatorIntent, right: BscInternalAggregatorIntent): boolean {
  return left.provider === right.provider
    && left.chainId === right.chainId
    && left.kind === right.kind
    && left.direction === right.direction
    && left.quoteSide === right.quoteSide
    && left.nativeIn === right.nativeIn
    && left.nativeOut === right.nativeOut
    && sameAddress(left.selectedInputTokenAddress, right.selectedInputTokenAddress)
    && sameAddress(left.selectedOutputTokenAddress, right.selectedOutputTokenAddress)
    && sameAddress(left.quoteParamTokenInAddress, right.quoteParamTokenInAddress)
    && sameAddress(left.quoteParamTokenOutAddress, right.quoteParamTokenOutAddress)
    && sameAddress(left.routeInputTokenAddress, right.routeInputTokenAddress)
    && sameAddress(left.routeOutputTokenAddress, right.routeOutputTokenAddress)
    && sameAddress(left.mainTokenAddress, right.mainTokenAddress)
    && sameAddress(left.actualRaisedTokenAddress, right.actualRaisedTokenAddress)
    && sameAddress(left.settlementRouteTokenAddress, right.settlementRouteTokenAddress)
    && left.venueKey.toLowerCase() === right.venueKey.toLowerCase()
    && sameAddress(left.adapterAddress, right.adapterAddress)
    && left.adapterDataHash.toLowerCase() === right.adapterDataHash.toLowerCase()
    && sameAddress(left.quoteEngineAddress, right.quoteEngineAddress)
    && sameAddress(left.swapExecutorAddress, right.swapExecutorAddress)
    && left.capabilityRevision === right.capabilityRevision
    && left.configVersion === right.configVersion;
}

export function reprojectFreshBscInternalAggregatorQuote(input: {
  quote?: QuoteResult;
  requestKey: string;
  amountIn?: string;
  slippageBps: number;
  inputTokenAddress: string;
  outputTokenAddress: string;
  account?: string;
  intent?: BscInternalAggregatorIntent;
  now?: number;
}): QuoteResult | undefined {
  const quote = input.quote;
  const raw = quote?.raw as Partial<BscInternalAggregatorRawQuote> | undefined;
  const now = input.now ?? Date.now();
  const previewExpiry = Date.parse(quote?.preview?.expiresAt ?? '');
  if (
    !quote
    || !raw
    || raw.executionProvider !== 'bsc-internal-aggregator-v1'
    || !input.intent
    || !raw.intent
    || !sameIntent(raw.intent, input.intent)
    || quote.sourceId !== raw.kind
    || !quote.preview
    || quote.preview.quoteSide !== 'EXACT_INPUT'
    || !Number.isFinite(previewExpiry)
    || now >= previewExpiry
    || !sameAddress(raw.selectedInputToken, input.inputTokenAddress)
    || !sameAddress(raw.selectedOutputToken, input.outputTokenAddress)
    || !sameAddress(raw.recipient, input.account)
    || raw.params?.amountIn.toString() !== input.amountIn
    || !raw.quote
    || raw.quote.amountOut <= 0n
    || !raw.executionIdentityBase
    || raw.effectiveSlippageBps === input.slippageBps
  ) return undefined;

  const amountOutMin = computeExactInputAmountOutMin(raw.quote.amountOut, input.slippageBps);
  const executableIdentity = `${raw.executionIdentityBase}|${input.slippageBps}|${amountOutMin}`;
  const nextRaw: BscInternalAggregatorRawQuote = {
    ...(raw as BscInternalAggregatorRawQuote),
    effectiveSlippageBps: input.slippageBps,
    previewAmountOutMin: amountOutMin,
    executableIdentity,
  };
  return {
    ...quote,
    requestKey: input.requestKey,
    minReceiveAmount: amountOutMin.toString(),
    preview: {
      ...quote.preview,
      previewQuoteId: `internal-aggregator-${nextRaw.kind}-${input.requestKey}`,
      amountOutMin: amountOutMin.toString(),
    },
    raw: nextRaw,
  };
}
