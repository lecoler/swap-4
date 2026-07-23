import type { HandlerPoolKind } from '../handler/handler-types';
import type { Address } from '../routefi/types';

const IMPORT_POOL_KIND_FRESH_MS = 5_000;
const IMPORT_POOL_KIND_MAX_ENTRIES = 128;

interface ImportPoolKindSnapshot {
  kind: HandlerPoolKind;
  probedAt: number;
}

const importPoolKindSnapshots = new Map<string, ImportPoolKindSnapshot>();

function poolKindKey(chainId: number, address: string): string {
  return `${chainId}:${address.toLowerCase()}`;
}

export function rememberCustomTokenImportPoolKind(
  chainId: number,
  address: Address,
  kind: HandlerPoolKind | undefined,
  probedAt: number,
): void {
  if (!kind || kind === 'unknown') return;
  for (const [key, snapshot] of importPoolKindSnapshots) {
    if (probedAt - snapshot.probedAt > IMPORT_POOL_KIND_FRESH_MS) importPoolKindSnapshots.delete(key);
  }
  importPoolKindSnapshots.set(poolKindKey(chainId, address), { kind, probedAt });
  while (importPoolKindSnapshots.size > IMPORT_POOL_KIND_MAX_ENTRIES) {
    const oldestKey = importPoolKindSnapshots.keys().next().value as string | undefined;
    if (!oldestKey) break;
    importPoolKindSnapshots.delete(oldestKey);
  }
}

export function consumeCustomTokenImportPoolKind(
  chainId: number,
  address: Address,
  now = Date.now(),
): HandlerPoolKind | undefined {
  const key = poolKindKey(chainId, address);
  const snapshot = importPoolKindSnapshots.get(key);
  importPoolKindSnapshots.delete(key);
  if (!snapshot || now - snapshot.probedAt > IMPORT_POOL_KIND_FRESH_MS) return undefined;
  return snapshot.kind;
}

export function clearCustomTokenImportProbeCache(): void {
  importPoolKindSnapshots.clear();
}
