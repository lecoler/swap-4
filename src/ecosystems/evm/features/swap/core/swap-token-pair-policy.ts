import { getLoadedEvmFeatureProfiles } from '../../../config/chain-feature-profiles';
import type { Token } from '../../../domains/routefi/types';
import { isCommonToken, resolveDefaultTokenPair } from '../../../domains/tokens/common-tokens';
import { isBscUnifiedHotToken } from '../../../domains/unified/chains/bsc/hot-tokens';
import { allowsArbitraryUnifiedTokenPairs } from '../../../domains/unified/core/chain-engine';
import {
  applyTokenPairSelection,
  type TokenPairSelection,
  type TokenPairSide,
} from '../../../domains/tokens/token-pair-selection';
import { isStandardOnchainSwapEnabled } from './quote-mode';

export interface SwapTokenPairPolicyResult extends TokenPairSelection {
  autoReplacedOpposite: boolean;
}

function hasCommonAnchor(pair: TokenPairSelection): boolean {
  return isCommonToken(pair.first) || isCommonToken(pair.second);
}

function hasBscUnifiedHotAnchor(chainId: number, pair: TokenPairSelection): boolean {
  return chainId === 56 && Boolean(
    (pair.first && isBscUnifiedHotToken(pair.first.address))
    || (pair.second && isBscUnifiedHotToken(pair.second.address)),
  );
}

function hasV2ChildBaseAnchor(chainId: number, pair: TokenPairSelection): boolean {
  const { first, second } = pair;
  if (!first || !second || first.chainId !== chainId || second.chainId !== chainId) return false;
  if (getLoadedEvmFeatureProfiles(chainId).handlerProfile?.v2RoutingHandler?.status !== 'deployed') return false;

  const child = first.v2Routing && !second.v2Routing
    ? first
    : second.v2Routing && !first.v2Routing
      ? second
      : undefined;
  if (!child?.v2Routing) return false;

  const base = child === first ? second : first;
  return child.v2Routing.additionalBaseAddresses.some(
    (address) => address.toLowerCase() === base.address.toLowerCase(),
  );
}

function hasAdditionalAnchor(
  pair: TokenPairSelection,
  additionalAnchorAddresses: readonly string[] | undefined,
): boolean {
  if (!additionalAnchorAddresses?.length) return false;
  const addresses = new Set(additionalAnchorAddresses.map((address) => address.toLowerCase()));
  return Boolean(
    (pair.first && addresses.has(pair.first.address.toLowerCase()))
    || (pair.second && addresses.has(pair.second.address.toLowerCase())),
  );
}

function hasAllowedAnchor(
  chainId: number,
  pair: TokenPairSelection,
  additionalAnchorAddresses?: readonly string[],
): boolean {
  if (
    allowsArbitraryUnifiedTokenPairs(chainId)
    && pair.first?.chainId === chainId
    && pair.second?.chainId === chainId
  ) return true;

  const hasDeployedV2RoutingHandler =
    getLoadedEvmFeatureProfiles(chainId).handlerProfile?.v2RoutingHandler?.status === 'deployed';
  const v2ChildCount = Number(Boolean(pair.first?.v2Routing)) + Number(Boolean(pair.second?.v2Routing));
  if (hasDeployedV2RoutingHandler && v2ChildCount > 1) return false;

  return hasCommonAnchor(pair)
    || hasBscUnifiedHotAnchor(chainId, pair)
    || hasV2ChildBaseAnchor(chainId, pair)
    || hasAdditionalAnchor(pair, additionalAnchorAddresses);
}

export function isAllowedStoredSwapPair(chainId: number, pair: TokenPairSelection): boolean {
  if (!isStandardOnchainSwapEnabled(chainId)) return true;
  return Boolean(pair.first && pair.second && hasAllowedAnchor(chainId, pair));
}

export function applySwapTokenPairSelection(input: {
  chainId: number;
  current: TokenPairSelection;
  side: TokenPairSide;
  selectedToken: Token;
  availableTokens: readonly Token[];
  additionalAnchorAddresses?: readonly string[];
}): SwapTokenPairPolicyResult {
  const selectedPair = applyTokenPairSelection(input.current, input.side, input.selectedToken);
  if (
    !isStandardOnchainSwapEnabled(input.chainId)
    || hasAllowedAnchor(input.chainId, selectedPair, input.additionalAnchorAddresses)
  ) {
    return { ...selectedPair, autoReplacedOpposite: false };
  }

  const defaultMain = resolveDefaultTokenPair(input.chainId, [...input.availableTokens]).tokenIn;
  if (!defaultMain) return { ...selectedPair, autoReplacedOpposite: false };

  return input.side === 'first'
    ? { first: selectedPair.first, second: defaultMain, autoReplacedOpposite: true }
    : { first: defaultMain, second: selectedPair.second, autoReplacedOpposite: true };
}
