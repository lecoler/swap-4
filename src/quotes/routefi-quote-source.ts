import type { RouteFiClient } from '../routefi/client';
import { buildPreviewRequest } from '../swap/quote-mapping';
import type { QuoteRequestContext, QuoteRequestOptions, QuoteResult, QuoteSource } from './quote-source';
import { toRouteFiQuoteSide } from './quote-source';

export class RouteFiQuoteSource implements QuoteSource {
  readonly id = 'routefi' as const;
  readonly name = 'RouteFi';
  readonly priority = 10;

  constructor(private readonly client: RouteFiClient) {}

  supports(): boolean {
    return true;
  }

  async quote(context: QuoteRequestContext, options: QuoteRequestOptions): Promise<QuoteResult> {
    const previewRequest = buildPreviewRequest({
      chainId: context.chainId,
      tokenIn: context.inputToken,
      tokenOut: context.outputToken,
      payAmount: context.payAmount,
      receiveAmount: context.receiveAmount,
      quoteSide: toRouteFiQuoteSide(context.quoteSide),
      slippageBps: context.slippageBps,
      feeMode: context.feeMode,
      feeConfigVersion: context.feeConfigVersion,
      user: context.account,
    });
    const preview = await this.client.previewSwap(previewRequest, { signal: options.signal });

    return {
      sourceId: this.id,
      requestKey: options.requestKey,
      inputAmount: preview.requiredAmountIn ?? preview.maxAmountIn ?? previewRequest.amountIn,
      outputAmount: preview.expectedAmountOut ?? preview.requestedAmountOut ?? previewRequest.amountOut,
      routeLabel: preview.route?.label ?? preview.route?.protocols?.join(' / ') ?? this.name,
      routeTokens: preview.route?.path ?? [context.inputToken.address, context.outputToken.address],
      dexType: preview.route?.protocols?.join(', ') ?? preview.source,
      minReceiveAmount: preview.amountOutMin,
      maxPayAmount: preview.maxAmountIn,
      previewRequest,
      preview,
      raw: preview,
    };
  }
}
