import type { FinalQuote, PreviewQuote, Token } from '../routefi/types';
import type { ValuationResult } from '../market/usd-valuation';
import type { TokenRiskSummary } from '../risk/token-risk';
import type { SwapStatus } from '../swap/swap-machine';
import type { WalletState, WalletTarget } from '../wallet/wallet-types';

export interface SwapAppState {
  chainId: number;
  tokens: Token[];
  tokenIn?: Token;
  tokenOut?: Token;
  payAmount: string;
  receiveAmount: string;
  status: SwapStatus;
  preview?: PreviewQuote;
  finalQuote?: FinalQuote;
  valuation?: ValuationResult;
  risk?: TokenRiskSummary;
  wallets: WalletTarget[];
  wallet?: WalletState;
  error?: string;
}
