import { getRouteFiOnchainConfig } from '../../../domains/routefi/onchain/config';
import type { Token } from '../../../domains/routefi/types';
import { isCommonToken, resolveDefaultTokenPair } from '../../../domains/tokens/common-tokens';
import {
  applyTokenPairSelection,
  type TokenPairSelection,
  type TokenPairSide,
} from '../../../domains/tokens/token-pair-selection';

export interface SwapTokenPairPolicyResult extends TokenPairSelection {
  autoReplacedOpposite: boolean;
}

function hasCommonAnchor(pair: TokenPairSelection): boolean {
  return isCommonToken(pair.first) || isCommonToken(pair.second);
}

export function isAllowedStoredSwapPair(chainId: number, pair: TokenPairSelection): boolean {
  if (!getRouteFiOnchainConfig(chainId).enabled) return true;
  return Boolean(pair.first && pair.second && hasCommonAnchor(pair));
}

export function applySwapTokenPairSelection(input: {
  chainId: number;
  current: TokenPairSelection;
  side: TokenPairSide;
  selectedToken: Token;
  availableTokens: readonly Token[];
}): SwapTokenPairPolicyResult {
  const selectedPair = applyTokenPairSelection(input.current, input.side, input.selectedToken);
  if (!getRouteFiOnchainConfig(input.chainId).enabled || hasCommonAnchor(selectedPair)) {
    return { ...selectedPair, autoReplacedOpposite: false };
  }

  const defaultMain = resolveDefaultTokenPair(input.chainId, [...input.availableTokens]).tokenIn;
  if (!defaultMain) return { ...selectedPair, autoReplacedOpposite: false };

  return input.side === 'first'
    ? { first: selectedPair.first, second: defaultMain, autoReplacedOpposite: true }
    : { first: defaultMain, second: selectedPair.second, autoReplacedOpposite: true };
}
