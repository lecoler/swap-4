import { ZERO_ADDRESS } from '../../../config/chains';
import type { InternalPoolKind } from '../../../domains/quotes/internal/internal-pool-types';
import type { Address, Token } from '../../../domains/routefi/types';
import { getWrappedNative } from '../../../domains/tokens/wrapped-native';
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
  if (
    wrapped
    && sameTokenAddress(actualRaised, wrapped.address)
    && (
      mode === 'fourmeme'
      || mode === 'flap'
      || mode === 'openfour'
      || sameTokenAddress(selectedRaised?.address, ZERO_ADDRESS)
    )
  ) {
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
