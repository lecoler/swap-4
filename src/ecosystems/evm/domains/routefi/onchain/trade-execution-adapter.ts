import type { TradeExecutionAdapter } from '../../trading/trade-adapter';

export const execution: TradeExecutionAdapter = {
  async buildFinalQuote(input) {
    const { buildRouteFiOnchainFinalQuote } = await import('./final-quote');
    return buildRouteFiOnchainFinalQuote({
      ...input,
      publicClient: input.routeFiPublicClient,
    });
  },
};
