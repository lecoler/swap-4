import type { TradeExecutionAdapter } from '../trading/trade-adapter';

export const execution: TradeExecutionAdapter = {
  async buildFinalQuote(input) {
    const { buildAggregatorFinalQuote } = await import('./final-quote');
    return buildAggregatorFinalQuote(input);
  },
};
