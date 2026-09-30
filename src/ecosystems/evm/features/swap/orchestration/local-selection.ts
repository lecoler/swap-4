import type { HandlerPoolKind } from '../../../domains/handler/handler-types';
import type { InternalPoolMatch } from '../../../domains/quotes/internal/internal-pool-types';
import type { Token } from '../../../domains/trading/types';
import { getNativeWrapPair, type NativeWrapPair } from '../../../domains/tokens/wrapped-native';
import { isUnifiedSwapRuntime } from '../../../domains/unified/core/chain-engine';
import { isAggregatorChain } from '../../../domains/swap-aggregator/chain-support';

export type SwapMode =
  | 'fourmeme'
  | 'flap'
  | 'openfour'
  | 'cheese'
  | 'native-wrap'
  | 'evm-v2-child'
  | 'unified'
  | 'swap-aggregator'
  | 'swap-aggregator-internal'
  | 'routefi';

export function standardSwapModeForChain(chainId: number): 'unified' | 'routefi' | 'swap-aggregator' {
  if (isAggregatorChain(chainId)) return 'swap-aggregator';
  return isUnifiedSwapRuntime(chainId) ? 'unified' : 'routefi';
}

export function isStandardOnchainSwapMode(
  mode: SwapMode,
): mode is 'unified' | 'routefi' | 'swap-aggregator' | 'swap-aggregator-internal' {
  return mode === 'unified' || mode === 'routefi' || mode === 'swap-aggregator' || mode === 'swap-aggregator-internal';
}

export function isUnifiedOnchainSwapMode(
  mode: SwapMode,
): mode is 'unified' | 'evm-v2-child' {
  return mode === 'unified' || mode === 'evm-v2-child';
}

export interface LocalSelectionContext {
  readonly nativeWrapPair?: NativeWrapPair;
}

export function resolveLocalSelectionContext(input: {
  chainId: number;
  tokenIn: Token;
  tokenOut: Token;
}): LocalSelectionContext {
  return {
    nativeWrapPair: getNativeWrapPair(input.chainId, input.tokenIn, input.tokenOut),
  };
}

function isInternalKind(
  kind: HandlerPoolKind | SwapMode | undefined,
): kind is 'fourmeme' | 'flap' | 'openfour' | 'cheese' {
  return kind === 'fourmeme' || kind === 'flap' || kind === 'openfour' || kind === 'cheese';
}

export function resolveSelectionMode(input: {
  chainId?: number;
  local: LocalSelectionContext;
  tokenIn: Token;
  tokenOut: Token;
  poolKinds: Record<string, HandlerPoolKind>;
  v2RoutingEnabled?: boolean;
}): SwapMode {
  if (input.local.nativeWrapPair) return 'native-wrap';
  const inputKind = input.poolKinds[input.tokenIn.address.toLowerCase()];
  if (isInternalKind(inputKind)) return inputKind;
  const outputKind = input.poolKinds[input.tokenOut.address.toLowerCase()];
  if (isInternalKind(outputKind)) return outputKind;
  const v2ChildCount = [input.tokenIn, input.tokenOut]
    .filter((token) => token.v2Routing).length;
  if (input.v2RoutingEnabled && v2ChildCount > 0) return 'evm-v2-child';
  return standardSwapModeForChain(input.chainId ?? input.tokenIn.chainId);
}

export function resolveInternalMatchFromPoolKinds(input: {
  mode: SwapMode;
  tokenIn: Token;
  tokenOut: Token;
  poolKinds: Record<string, HandlerPoolKind>;
}): InternalPoolMatch | undefined {
  if (!isInternalKind(input.mode)) return undefined;
  const inputKind = input.poolKinds[input.tokenIn.address.toLowerCase()];
  if (inputKind === input.mode) {
    return {
      kind: input.mode,
      mainTokenAddress: input.tokenIn.address.toLowerCase() as `0x${string}`,
      raisedTokenAddress: input.tokenOut.address.toLowerCase() as `0x${string}`,
      isSell: true,
    };
  }
  const outputKind = input.poolKinds[input.tokenOut.address.toLowerCase()];
  if (outputKind !== input.mode) return undefined;
  return {
    kind: input.mode,
    mainTokenAddress: input.tokenOut.address.toLowerCase() as `0x${string}`,
    raisedTokenAddress: input.tokenIn.address.toLowerCase() as `0x${string}`,
    isSell: false,
  };
}
