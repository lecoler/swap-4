import { applyTokenPairSelection, type TokenPairSelection, type TokenPairSide } from '../../../domains/tokens/token-pair-selection';
import type { Token } from '../../../domains/trading/types';

export interface SwapTokenPairPolicyResult extends TokenPairSelection {
  autoReplacedOpposite: boolean;
}

export function isAllowedStoredSwapPair(chainId: number, pair: TokenPairSelection): boolean {
  return pair.first?.chainId === chainId && pair.second?.chainId === chainId;
}

export function applySwapTokenPairSelection(input: {
  chainId: number;
  current: TokenPairSelection;
  side: TokenPairSide;
  selectedToken: Token;
  availableTokens: readonly Token[];
}): SwapTokenPairPolicyResult {
  return { ...applyTokenPairSelection(input.current, input.side, input.selectedToken), autoReplacedOpposite: false };
}
