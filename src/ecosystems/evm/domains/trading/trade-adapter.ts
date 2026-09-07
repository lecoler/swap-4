import type { QuoteResult } from '../quotes/quote-source';
import type { FinalQuote, Token } from './types';
import type { AllowanceReadClient } from '../wallet/allowance';
import type { SwapApprovalMode } from '../wallet/swap-approval-mode';

/** 引擎负责解释报价、授权目标和最终载荷；公共流程只传递当前会话。 */
export interface BuildTradeInput {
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

export interface TradeExecutionAdapter {
  buildFinalQuote(input: BuildTradeInput): Promise<FinalQuote>;
}
