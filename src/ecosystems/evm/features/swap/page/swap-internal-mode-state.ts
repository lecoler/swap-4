import type {
  InternalExecutionRoute,
  InternalPoolKind,
  InternalPoolMatch,
} from '../../../domains/quotes/internal/internal-pool-types';
import type { Address, Token } from '../../../domains/routefi/types';
import type { SwapMode } from '../orchestration/swap-mode-orchestrator';

export function isInternalSwapMode(mode: SwapMode): mode is InternalPoolKind {
  return mode === 'fourmeme' || mode === 'flap' || mode === 'openfour' || mode === 'cheese';
}

export function isInternalReceiveInputReadonly(
  mode: SwapMode,
  executionRoute?: InternalExecutionRoute,
  aggregatorRouteRequiresOrdinaryLeg = false,
  unifiedExactOutputEnabled?: boolean,
): boolean {
  if (unifiedExactOutputEnabled && isInternalSwapMode(mode)) return false;
  return mode === 'flap'
    || mode === 'cheese'
    || executionRoute === 'fourmeme-native-bridge'
    || aggregatorRouteRequiresOrdinaryLeg;
}

export function buildInternalModeInitKey(input: {
  chainId: number;
  mode: SwapMode;
  match?: InternalPoolMatch;
  tokenIn?: Token;
  tokenOut?: Token;
  owner?: Address;
}): string {
  if (!isInternalSwapMode(input.mode) || !input.match || !input.tokenIn || !input.tokenOut) return '';
  const displayedMainToken = input.match.isSell ? input.tokenIn : input.tokenOut;
  if (displayedMainToken.address.toLowerCase() !== input.match.mainTokenAddress.toLowerCase()) return '';
  return [
    input.chainId,
    input.mode,
    input.match.mainTokenAddress.toLowerCase(),
    input.match.raisedTokenAddress.toLowerCase(),
    input.match.isSell ? 'sell' : 'buy',
    input.tokenIn.address.toLowerCase(),
    input.tokenOut.address.toLowerCase(),
    input.owner?.toLowerCase() ?? '',
  ].join(':');
}
