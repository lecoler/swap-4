import type { TradeExecutionAdapter } from '../../trading/trade-adapter';

export const execution: TradeExecutionAdapter = {
  async buildFinalQuote(input) {
    const { buildV2ChildFinalQuote } = await import('./v2-child-final-quote');
    return buildV2ChildFinalQuote({
      ...input,
      publicClient: input.routeFiPublicClient,
    });
  },
};
