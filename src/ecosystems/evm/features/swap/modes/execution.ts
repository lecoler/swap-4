import type { QuoteResult } from '../../../domains/quotes/quote-source';
import type { Token, TxPayload } from '../../../domains/trading/types';
import type { PendingOnchainSubmission } from '../../../domains/wallet/onchain-submit-tracking';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import type { PreviewRequest } from '../../../domains/trading/types';

export interface TradeSubmissionTracking {
  namespace: string;
  findPendingApproval(chainId: number, wallet: string, transaction: TxPayload):
    Extract<PendingOnchainSubmission, { kind: 'approval'; }> | undefined;
  save(entry: PendingOnchainSubmission): void;
  remove(chainId: number, wallet: string, id: string): void;
}

export interface TradeExecutionOptions {
  tracking: TradeSubmissionTracking;
  releaseRoute?: () => void;
}

/** Immutable trade facts and one guarded execution entry; no access to page state. */
export interface TradeExecutionContext {
  chainId: number;
  wallet: WalletState;
  inputToken: Token;
  outputToken: Token;
  payAmount: string;
  receiveAmount: string;
  request: PreviewRequest;
  quote: QuoteResult;
  execute(options: TradeExecutionOptions): Promise<void>;
}
