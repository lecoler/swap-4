import type { NetworkKind } from '../../config/networks';
import { readUserPreferences, setUserPreference } from '../../shared/preferences/user-preferences';

export type { NetworkKind };

function resolveStorage(storage?: Storage): Storage | undefined {
  return storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
}

export function isNetworkKind(value: string | null | undefined): value is NetworkKind {
  return value === 'evm' || value === 'solana';
}

export function readStoredNetworkKind(storage?: Storage): NetworkKind | undefined {
  const stored = readUserPreferences(resolveStorage(storage)).navigation.networkKind;
  return isNetworkKind(stored) ? stored : undefined;
}

export function storeNetworkKind(kind: NetworkKind, storage?: Storage): void {
  setUserPreference('navigation', 'networkKind', kind, resolveStorage(storage));
}
