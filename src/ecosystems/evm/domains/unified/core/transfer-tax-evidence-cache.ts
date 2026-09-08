import { createUnifiedEvidenceCache } from './evidence-cache';

export interface UnifiedTransferTaxEvidenceRecord<T> {
  id: string;
  chainId: number;
  profileRevision: string;
  abiAdapterRevision: string;
  simulator: string;
  quoteFacade: string;
  executor: string;
  token: string;
  recipient: string;
  fundingRevision: string;
  observedAt: number;
  evidence: T;
}

type UnifiedTransferTaxEvidenceIdentity = Omit<
  UnifiedTransferTaxEvidenceRecord<unknown>,
  'id' | 'observedAt' | 'evidence'
>;

export function buildUnifiedTransferTaxEvidenceKey(input: UnifiedTransferTaxEvidenceIdentity): string {
  return [
    input.chainId,
    'unified-transfer-tax',
    input.profileRevision,
    input.abiAdapterRevision,
    input.simulator.toLowerCase(),
    input.quoteFacade.toLowerCase(),
    input.executor.toLowerCase(),
    input.token.toLowerCase(),
    input.recipient.toLowerCase(),
    input.fundingRevision,
  ].join(':');
}

const cache = /* @__PURE__ */ createUnifiedEvidenceCache();

export const readUnifiedTransferTaxEvidence = cache.read;
export function writeUnifiedTransferTaxEvidence<T>(record: UnifiedTransferTaxEvidenceRecord<T>): Promise<void> {
  return cache.write(record);
}

export const clearUnifiedTransferTaxEvidenceCacheForTests = cache.clear;
