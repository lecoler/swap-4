import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { RouteFiExecutionMode } from '../../../domains/routefi/onchain/final-quote';
import type { FinalQuote, Token } from '../../../domains/routefi/types';

export interface BuildFinalQuoteForSourceInput {
  chainId: number;
  quote: QuoteResult;
  inputToken: Token;
  outputToken: Token;
  account: `0x${string}`;
  routeFiExecutionMode?: RouteFiExecutionMode;
}

export async function buildFinalQuoteForSource(input: BuildFinalQuoteForSourceInput): Promise<FinalQuote> {
  if (input.quote.sourceId === 'native-wrap') {
    const { buildNativeWrapFinalQuote } = await import('../../../domains/quotes/native-wrap/native-wrap-final-quote');
    return buildNativeWrapFinalQuote({
      chainId: input.chainId,
      inputToken: input.inputToken,
      outputToken: input.outputToken,
      inputAmount: input.quote.inputAmount ?? '0',
      account: input.account,
    });
  }
  if (input.quote.sourceId === 'routefi') {
    const { buildRouteFiOnchainFinalQuote } = await import('../../../domains/routefi/onchain/final-quote');
    return buildRouteFiOnchainFinalQuote({
      chainId: input.chainId,
      quote: input.quote,
      inputToken: input.inputToken,
      account: input.account,
      executionMode: input.routeFiExecutionMode ?? 'fixed-route',
    });
  }

  const { buildInternalFinalQuote } = await import('../../../domains/quotes/internal/internal-trade-plan');
  return buildInternalFinalQuote({
    chainId: input.chainId,
    quote: input.quote,
    inputToken: input.inputToken,
    account: input.account,
  });
}
