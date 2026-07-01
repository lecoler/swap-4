import type { NetworkKind } from '../../config/networks';

export type { NetworkKind };

const NETWORK_KIND_KEY = 'w.selectedNetworkKind.v1';

function resolveStorage(storage?: Storage): Storage | undefined {
  return storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
}

export function isNetworkKind(value: string | null | undefined): value is NetworkKind {
  return value === 'evm' || value === 'solana';
}

export function readStoredNetworkKind(storage?: Storage): NetworkKind | undefined {
  const stored = resolveStorage(storage)?.getItem(NETWORK_KIND_KEY);
  return isNetworkKind(stored) ? stored : undefined;
}

export function storeNetworkKind(kind: NetworkKind, storage?: Storage): void {
  resolveStorage(storage)?.setItem(NETWORK_KIND_KEY, kind);
}
