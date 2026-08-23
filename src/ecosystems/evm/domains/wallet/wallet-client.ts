import {
  createClient,
  custom,
  type Client,
  type PublicClient,
  type WalletClient,
} from 'viem';
import { estimateGas, readContract, sendTransaction } from 'viem/actions';
import { getChain, toViemChain } from '../../config/chains';
import type { WalletState } from './wallet-types';

type SelectedWalletActions = Pick<WalletClient, 'sendTransaction'>;
type SelectedWalletClient = Client & SelectedWalletActions;
type SelectedWalletPublicActions = Pick<PublicClient, 'estimateGas' | 'readContract'>;
type SelectedWalletPublicClient = Client & SelectedWalletPublicActions;

export function createSelectedWalletClient(state: WalletState) {
  const chain = toViemChain(getChain(state.chainId));
  const client = createClient({
    account: state.account,
    chain,
    transport: custom(state.provider),
  });
  const actions: SelectedWalletActions = {
    sendTransaction: (parameters) => sendTransaction(client, parameters),
  };
  return Object.assign(client, actions) as SelectedWalletClient;
}

export function createSelectedWalletPublicClient(
  state: WalletState,
  transportOptions?: { retryCount?: number },
) {
  const chain = toViemChain(getChain(state.chainId));
  const client = createClient({
    chain,
    transport: custom(state.provider, transportOptions),
  });
  const actions: SelectedWalletPublicActions = {
    estimateGas: (parameters) => estimateGas(client, parameters),
    readContract: (parameters) => readContract(client, parameters),
  };
  return Object.assign(client, actions) as SelectedWalletPublicClient;
}
