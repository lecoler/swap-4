import type { TradePresentation } from '../../trading/trade-adapter';
import type { RouteFiOnchainRawQuote } from './types';

export function describeRouteFiTrade(raw: RouteFiOnchainRawQuote): TradePresentation {
  return {
    accountSimulation: raw.config.accountSimulation,
    executionKind: 'onchain',
    market: 'ordinary',
    revision: `${raw.config.chainId}:${raw.config.contracts.swapExecutor}`,
    approvalSpender: raw.config.contracts.swapExecutor,
    slippageOutputBasis: raw.params.amountIn > 0n && raw.params.amountOut === 0n
      && !raw.exactOutputCompatibility ? raw.quote.amountOut.toString() : undefined,
  };
}
