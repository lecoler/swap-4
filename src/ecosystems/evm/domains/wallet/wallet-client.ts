import { createPublicClient, createWalletClient, custom } from 'viem';
import { getChain, toViemChain } from '../../config/chains';
import type { WalletState } from './wallet-types';

export function createSelectedWalletClient(state: WalletState) {
  const chain = toViemChain(getChain(state.chainId));
  return createWalletClient({
    account: state.account,
    chain,
    transport: custom(state.provider),
  });
}

export function createSelectedWalletPublicClient(state: WalletState) {
  const chain = toViemChain(getChain(state.chainId));
  return createPublicClient({
    chain,
    transport: custom(state.provider),
  });
}
