import type { AppChain } from './config/chains';
import { readUserPreferences, setUserPreference } from '../../shared/preferences/user-preferences';

const DEFAULT_CHAIN_ID = 56;

function resolveStorage(storage?: Storage): Storage | undefined {
  return storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
}

export function readStoredChainId(chains: AppChain[], storage?: Storage): number {
  const targetStorage = resolveStorage(storage);
  const stored = readUserPreferences(targetStorage).navigation.selectedEvmChainId;
  if (stored !== undefined && chains.some((chain) => chain.id === stored)) return stored;
  return DEFAULT_CHAIN_ID;
}

export function hasStoredChainId(chains: AppChain[], storage?: Storage): boolean {
  const targetStorage = resolveStorage(storage);
  const stored = readUserPreferences(targetStorage).navigation.selectedEvmChainId;
  return chains.some((chain) => chain.id === stored);
}

export function storeChainId(chainId: number, storage?: Storage): void {
  setUserPreference('navigation', 'selectedEvmChainId', chainId, resolveStorage(storage));
}
