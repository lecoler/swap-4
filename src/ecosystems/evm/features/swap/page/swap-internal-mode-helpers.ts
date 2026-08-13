import { ZERO_ADDRESS } from '../../../config/chains';
import type { InternalPoolKind, InternalPoolMatch } from '../../../domains/quotes/internal/internal-pool-types';
import type { Address, Token } from '../../../domains/routefi/types';
import { getWrappedNative } from '../../../domains/tokens/wrapped-native';
import type { SwapMode } from '../orchestration/swap-mode-orchestrator';
import { sameTokenAddress } from './swap-address-helpers';

function isNativeWrappedEquivalent(chainId: number, left: string | undefined, right: string | undefined): boolean {
  const wrapped = getWrappedNative(chainId);
  if (!wrapped || !left || !right) return false;
  return (
    (sameTokenAddress(left, ZERO_ADDRESS) && sameTokenAddress(right, wrapped.address)) ||
    (sameTokenAddress(left, wrapped.address) && sameTokenAddress(right, ZERO_ADDRESS))
  );
}

export function resolveDisplayedInternalRaisedAddress(
  mode: InternalPoolKind,
  chainId: number,
  actualRaised: string | undefined,
  selectedRaised?: Token,
): Address | undefined {
  if (!actualRaised) return undefined;
  if (mode === 'cheese') return actualRaised.toLowerCase() as Address;
  const wrapped = getWrappedNative(chainId);
  if (wrapped && selectedRaised && sameTokenAddress(selectedRaised.address, ZERO_ADDRESS) && sameTokenAddress(actualRaised, wrapped.address)) {
    return ZERO_ADDRESS as Address;
  }
  return actualRaised.toLowerCase() as Address;
}

export function internalRaisedMatches(
  mode: InternalPoolKind,
  chainId: number,
  actualRaised: string | undefined,
  selectedRaised?: Token,
): boolean {
  if (!actualRaised || !selectedRaised) return false;
  return sameTokenAddress(actualRaised, selectedRaised.address)
    || (mode !== 'cheese' && isNativeWrappedEquivalent(chainId, actualRaised, selectedRaised.address));
}

export function isInternalSwapMode(mode: SwapMode): mode is InternalPoolKind {
  return mode === 'fourmeme' || mode === 'flap' || mode === 'openfour' || mode === 'cheese';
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
  if (!sameTokenAddress(displayedMainToken.address, input.match.mainTokenAddress)) return '';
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
