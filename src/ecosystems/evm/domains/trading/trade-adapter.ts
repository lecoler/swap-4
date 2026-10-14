import type { QuoteResult } from '../quotes/quote-source';
import type { FinalQuote, Token } from './types';
import type { AllowanceReadClient } from '../wallet/allowance';
import type { SwapApprovalMode } from '../wallet/swap-approval-mode';
import type { TradeTaxPolicy } from './market-details';
import type { TradeTaxEvidence } from './tax-evidence';

/** Independent, fixed-route sample. Key includes deployment, direction and route semantics. */
export interface PathTaxProbe {
  key: string;
  measure(signal: AbortSignal): Promise<TradeTaxEvidence | undefined>;
}

/** 引擎负责解释报价、授权目标和最终载荷；公共流程只传递当前会话。 */
export interface BuildTradeInput {
  chainId: number;
  quote: QuoteResult;
  inputToken: Token;
  outputToken: Token;
  account: `0x${string}`;
  recipient?: `0x${string}`;
  baseSlippageBps?: number;
  publicClient?: AllowanceReadClient;
  allowanceMode?: 'refresh-if-needed' | 'cache-only' | 'force';
  /** Submission may refresh quantities on the approved route; readiness stays read-cache-only. */
  purpose?: 'readiness' | 'submission';
  approvalMode: SwapApprovalMode;
}

export interface TradeExecutionAdapter {
  buildFinalQuote(input: BuildTradeInput): Promise<FinalQuote>;
}

/** 引擎在产出报价时提供此契约，展示和授权层无需理解原始协议字段。 */
export interface TradePresentation {
  recipientPolicy?: 'custom' | 'payer';
  accountSimulation?: 'exact-input-net-output';
  executionKind?: 'onchain' | 'router' | 'wrap';
  market: 'ordinary' | 'internal' | 'wrap';
  revision: string;
  taxPolicy?: TradeTaxPolicy;
  /** Opaque per-token fee scopes supplied by the mode; public UI does not decode pools. */
  taxScopes?: Readonly<Record<string, string>>;
  approvalSpender?: `0x${string}`;
  /** 仅未补偿 Exact Input 使用，补偿 Exact Output 不提供此字段。 */
  slippageOutputBasis?: string;
  probeTransferTax?: (token: Token, account: `0x${string}`) => Promise<number | undefined>;
  pathTaxProbe?: PathTaxProbe;
}
