import type { HandlerPoolKind } from '../../../domains/handler/handler-types';
import type { InternalPoolMatch } from '../../../domains/quotes/internal/internal-pool-types';
import type { Token } from '../../../domains/routefi/types';
import { getNativeWrapPair, type NativeWrapPair } from '../../../domains/tokens/wrapped-native';

export type SwapMode = 'fourmeme' | 'flap' | 'openfour' | 'native-wrap' | 'routefi';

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
): kind is Exclude<SwapMode, 'native-wrap' | 'routefi'> {
  return kind === 'fourmeme' || kind === 'flap' || kind === 'openfour';
}

export function resolveSelectionMode(input: {
  local: LocalSelectionContext;
  tokenIn: Token;
  tokenOut: Token;
  poolKinds: Record<string, HandlerPoolKind>;
}): SwapMode {
  if (input.local.nativeWrapPair) return 'native-wrap';
  const inputKind = input.poolKinds[input.tokenIn.address.toLowerCase()];
  if (isInternalKind(inputKind)) return inputKind;
  const outputKind = input.poolKinds[input.tokenOut.address.toLowerCase()];
  if (isInternalKind(outputKind)) return outputKind;
  return 'routefi';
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
