import { getChain, ZERO_ADDRESS } from '../../config/chains';
import type { Token } from '../trading/types';

export type NativeWrapDirection = 'wrap' | 'unwrap';

export interface NativeWrapPair {
  direction: NativeWrapDirection;
  nativeSymbol: string;
  wrappedSymbol: string;
  wrappedAddress: `0x${string}`;
  decimals: number;
}

function sameAddress(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}

export function getWrappedNative(chainId: number) {
  return getChain(chainId).wrappedNative;
}

export function getNativeWrapPair(
  chainId: number,
  tokenIn: Pick<Token, 'address'>,
  tokenOut: Pick<Token, 'address'>,
): NativeWrapPair | undefined {
  const chain = getChain(chainId);
  const wrapped = chain.wrappedNative;
  if (!wrapped) return undefined;

  const inputIsNative = sameAddress(tokenIn.address, ZERO_ADDRESS);
  const outputIsNative = sameAddress(tokenOut.address, ZERO_ADDRESS);
  const inputIsWrapped = sameAddress(tokenIn.address, wrapped.address);
  const outputIsWrapped = sameAddress(tokenOut.address, wrapped.address);

  // wrap/unwrap 只能按 ZERO_ADDRESS 与链级 wrappedNative 精确匹配，不能按 symbol 猜测。
  if (inputIsNative && outputIsWrapped) {
    return {
      direction: 'wrap',
      nativeSymbol: chain.nativeCurrency.symbol,
      wrappedSymbol: wrapped.symbol,
      wrappedAddress: wrapped.address,
      decimals: wrapped.decimals,
    };
  }
  if (inputIsWrapped && outputIsNative) {
    return {
      direction: 'unwrap',
      nativeSymbol: chain.nativeCurrency.symbol,
      wrappedSymbol: wrapped.symbol,
      wrappedAddress: wrapped.address,
      decimals: wrapped.decimals,
    };
  }
  return undefined;
}
