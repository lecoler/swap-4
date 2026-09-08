import { createUnifiedEvidenceCache } from './evidence-cache';

export interface UnifiedSimulatorEvidenceRecord<T> {
  id: string;
  chainId: number;
  profileRevision: string;
  simulator: string;
  tokenIn: string;
  tokenOut: string;
  routeHash: string;
  observedAt: number;
  evidence: T;
}

export function buildUnifiedSimulatorEvidenceKey(input: Omit<
  UnifiedSimulatorEvidenceRecord<unknown>,
  'id' | 'observedAt' | 'evidence'
>): string {
  return [
    input.chainId,
    'unified-simulator',
    input.profileRevision,
    input.simulator.toLowerCase(),
    input.tokenIn.toLowerCase(),
    input.tokenOut.toLowerCase(),
    input.routeHash.toLowerCase(),
  ].join(':');
}

const cache = /* @__PURE__ */ createUnifiedEvidenceCache();

export const readUnifiedSimulatorEvidence = cache.read;
export function writeUnifiedSimulatorEvidence<T>(record: UnifiedSimulatorEvidenceRecord<T>): Promise<void> {
  return cache.write(record);
}
