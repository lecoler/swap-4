import { getNativeWrapPair, type NativeWrapPair } from '../../tokens/wrapped-native';
import { decimalToUnits } from '../../../../../shared/amount';
import type { PreviewQuote, PreviewRequest } from '../../trading/types';
import type { QuoteRequestContext, QuoteRequestOptions, QuoteResult, QuoteSource } from '../quote-source';
import { QuoteUnsupportedError, toPreviewQuoteSide } from '../quote-source';

export interface NativeWrapQuoteRaw {
  direction: NativeWrapPair['direction'];
  nativeSymbol: string;
  wrappedSymbol: string;
  wrappedAddress: `0x${string}`;
}

export class NativeWrapQuoteSource implements QuoteSource {
  readonly id = 'native-wrap' as const;
  readonly name = 'Native Wrap';
  readonly priority = 1000;

  supports(context: QuoteRequestContext): boolean {
    return Boolean(getNativeWrapPair(context.chainId, context.inputToken, context.outputToken));
  }

  async quote(context: QuoteRequestContext, options: QuoteRequestOptions): Promise<QuoteResult> {
    const pair = getNativeWrapPair(context.chainId, context.inputToken, context.outputToken);
    if (!pair) throw new QuoteUnsupportedError();

    const amount =
      context.quoteSide === 'exactIn'
        ? decimalToUnits(context.payAmount, context.inputToken.decimals)
        : decimalToUnits(context.receiveAmount, context.outputToken.decimals);
    const previewRequest = buildNativeWrapPreviewRequest(context, amount);
    const preview = buildNativeWrapPreview(options.requestKey, context, previewRequest, amount);
    const routeLabel = pair.direction === 'wrap' ? `Wrap ${pair.nativeSymbol}` : `Unwrap ${pair.wrappedSymbol}`;

    return {
      sourceId: this.id,
      presentation: { market: 'wrap', executionKind: 'wrap', revision: pair.wrappedAddress },
      requestKey: options.requestKey,
      inputAmount: amount,
      outputAmount: amount,
      routeLabel,
      routeTokens: [context.inputToken.address, context.outputToken.address],
      minReceiveAmount: context.quoteSide === 'exactIn' ? amount : undefined,
      maxPayAmount: context.quoteSide === 'exactOut' ? amount : undefined,
      previewRequest,
      preview,
      raw: {
        direction: pair.direction,
        nativeSymbol: pair.nativeSymbol,
        wrappedSymbol: pair.wrappedSymbol,
        wrappedAddress: pair.wrappedAddress,
      } satisfies NativeWrapQuoteRaw,
    };
  }
}

function buildNativeWrapPreviewRequest(context: QuoteRequestContext, amount: string): PreviewRequest {
  const request: PreviewRequest = {
    chainId: context.chainId,
    tokenIn: context.inputToken.address,
    tokenOut: context.outputToken.address,
    quoteSide: toPreviewQuoteSide(context.quoteSide),
    slippageBps: context.slippageBps,
    feeMode: context.feeMode,
    feeConfigVersion: context.feeConfigVersion,
    user: context.account,
  };
  if (context.quoteSide === 'exactIn') request.amountIn = amount;
  else request.amountOut = amount;
  return request;
}

function buildNativeWrapPreview(
  requestKey: string,
  context: QuoteRequestContext,
  request: PreviewRequest,
  amount: string,
): PreviewQuote {
  const exactInput = request.quoteSide === 'EXACT_INPUT';
  return {
    previewQuoteId: `native-wrap-${requestKey}`,
    quoteSide: request.quoteSide,
    expectedAmountOut: exactInput ? amount : undefined,
    amountOutMin: exactInput ? amount : undefined,
    requiredAmountIn: exactInput ? amount : undefined,
    maxAmountIn: exactInput ? undefined : amount,
    requestedAmountOut: exactInput ? undefined : amount,
    rawExpectedAmountOut: amount,
    // wrap/unwrap 不是 DEX 路由，路径只保留两端 token，不设置 protocols。
    route: {
      label: context.inputToken.symbol && context.outputToken.symbol ? `${context.inputToken.symbol} -> ${context.outputToken.symbol}` : undefined,
      path: [context.inputToken.address, context.outputToken.address],
    },
    source: 'native-wrap',
  };
}
