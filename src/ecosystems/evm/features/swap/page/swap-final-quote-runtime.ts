import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { FinalQuote, Token } from '../../../domains/routefi/types';
import type { AllowanceReadClient } from '../../../domains/wallet/allowance';
import type { SwapApprovalMode } from '../../../domains/wallet/swap-approval-mode';

export interface BuildFinalQuoteForSourceInput {
  chainId: number;
  quote: QuoteResult;
  inputToken: Token;
  outputToken: Token;
  account: `0x${string}`;
  recipient?: `0x${string}`;
  baseSlippageBps?: number;
  routeFiPublicClient?: AllowanceReadClient;
  allowanceMode?: 'refresh-if-needed' | 'cache-only' | 'force';
  approvalMode: SwapApprovalMode;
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
    const { isUnifiedV7RawQuote } = await import('../../../domains/unified/core/types');
    if (isUnifiedV7RawQuote(input.quote.raw)) {
      const { buildUnifiedV7FinalQuote } = await import(
        '../../../domains/unified/versions/single-plan-v7/final-quote',
      );
      return buildUnifiedV7FinalQuote({
        chainId: input.chainId,
        quote: input.quote,
        inputToken: input.inputToken,
        account: input.account,
        recipient: input.recipient,
        publicClient: input.routeFiPublicClient,
        allowanceMode: input.allowanceMode,
        approvalMode: input.approvalMode,
      });
    }
    const { buildRouteFiOnchainFinalQuote } = await import('../../../domains/routefi/onchain/final-quote');
    return buildRouteFiOnchainFinalQuote({
      chainId: input.chainId,
      quote: input.quote,
      inputToken: input.inputToken,
      account: input.account,
      recipient: input.recipient,
      baseSlippageBps: input.baseSlippageBps,
      publicClient: input.routeFiPublicClient,
      allowanceMode: input.allowanceMode,
      approvalMode: input.approvalMode,
    });
  }
  if (input.quote.sourceId === 'evm-v2-child') {
    const { buildV2ChildFinalQuote } = await import(
      '../../../domains/quotes/v2-child/v2-child-final-quote',
    );
    return buildV2ChildFinalQuote({
      chainId: input.chainId,
      quote: input.quote,
      inputToken: input.inputToken,
      account: input.account,
      recipient: input.recipient,
      publicClient: input.routeFiPublicClient,
      allowanceMode: input.allowanceMode,
      approvalMode: input.approvalMode,
    });
  }

  const { buildInternalFinalQuote } = await import('../../../domains/quotes/internal/internal-trade-plan');
  return buildInternalFinalQuote({
    chainId: input.chainId,
    quote: input.quote,
    inputToken: input.inputToken,
    outputToken: input.outputToken,
    account: input.account,
    recipient: input.recipient,
    baseSlippageBps: input.baseSlippageBps,
    approvalMode: input.approvalMode,
    allowanceMode: input.allowanceMode,
  });
}
