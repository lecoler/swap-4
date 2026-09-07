import type { TradeExecutionAdapter } from '../../trading/trade-adapter';

export const execution: TradeExecutionAdapter = {
  async buildFinalQuote(input) {
    const { buildUnifiedV7FinalQuote } = await import('../versions/single-plan-v7/final-quote');
    return buildUnifiedV7FinalQuote({
      ...input,
      publicClient: input.routeFiPublicClient,
    });
  },
};
