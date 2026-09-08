import type { DynamicSlippageResolutionView } from '../../../domains/quotes/dynamic-slippage';
import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { Address, Token } from '../../../domains/trading/types';
import type { SwapAllowanceContext, SwapAllowanceSnapshot } from '../../../domains/wallet/swap-allowance-snapshot';

/** A mode receives current trade facts, never page setters or another mode's state. */
export interface TradeProtectionInput {
  enabled: boolean;
  chainId: number;
  walletChainId?: number;
  account?: Address;
  recipient?: Address;
  editedSide: 'pay' | 'receive';
  payAmount: string;
  receiveAmount: string;
  currentQuoteKey: string;
  executablePreviewKey: string;
  quote?: QuoteResult;
  inputToken?: Token;
  outputToken?: Token;
  balanceReady: boolean;
  balanceSufficient: boolean;
  allowanceContext?: SwapAllowanceContext;
  allowanceSnapshot?: SwapAllowanceSnapshot;
}

export interface TradeProtectionView {
  resolution: DynamicSlippageResolutionView;
  resolutionKey: string;
  requestIdentity?: string;
  /** Identity of the read-only measurement to run, empty while idle or cooling down. */
  refreshKey: string;
  wakeAt?: number;
}

export interface TradeProtectionSession {
  read(input: TradeProtectionInput): TradeProtectionView;
  measure(onChange: () => void): () => void;
}

export interface TradeProtectionAdapter {
  createSession(): TradeProtectionSession;
  executionKey(quote: QuoteResult): string;
  /** Unified builds its next executable plan using the resolved account slippage. */
  quoteUsesEffectiveSlippage: boolean;
  /** false 表示测量只在后台更新，不作为提交前置条件；已知危险结果仍阻止提交。 */
  measurementRequiredForSubmit?(quote: QuoteResult): boolean;
}
