import type { AppChain } from '../config/chains';

const CHAIN_KEY = 'momoswap.selectedChain.v1';
const DEFAULT_CHAIN_ID = 56;

function resolveStorage(storage?: Storage): Storage | undefined {
  return storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
}

export function readStoredChainId(chains: AppChain[], storage?: Storage): number {
  const targetStorage = resolveStorage(storage);
  const stored = Number(targetStorage?.getItem(CHAIN_KEY));
  if (chains.some((chain) => chain.id === stored)) return stored;
  return DEFAULT_CHAIN_ID;
}

export function hasStoredChainId(chains: AppChain[], storage?: Storage): boolean {
  const targetStorage = resolveStorage(storage);
  const stored = Number(targetStorage?.getItem(CHAIN_KEY));
  return chains.some((chain) => chain.id === stored);
}

export function storeChainId(chainId: number, storage?: Storage): void {
  resolveStorage(storage)?.setItem(CHAIN_KEY, String(chainId));
}
