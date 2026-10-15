import type { QuoteSide } from '../../../domains/quotes/quote-source';
import type { Address, Token } from '../../../domains/trading/types';

export interface SelectionDisplayRateInput {
  chainId: number;
  tokenIn: Token;
  tokenOut: Token;
  owner?: Address;
  recipient?: Address;
  quoteSide: QuoteSide;
  slippageBps: number;
  activeAmount: string;
}
