export const UNIFIED_ROUTE_MAX_RECORDS_PER_CHAIN = 48;
export const UNIFIED_RATE_MAX_RECORDS_PER_CHAIN = 96;
export const UNIFIED_EVIDENCE_MAX_RECORDS_PER_CHAIN = 128;

export const UNIFIED_ROUTE_RETENTION_MS = 30 * 24 * 60 * 60 * 1_000;
export const UNIFIED_RATE_RETENTION_MS = 7 * 24 * 60 * 60 * 1_000;
export const UNIFIED_EVIDENCE_RETENTION_MS = 15_000;

export interface UnifiedCacheRetentionEntry {
  id: string;
  chainId: number;
  timestamp: number;
}

export interface UnifiedCacheRetentionPolicy {
  maxRecordsPerChain: number;
  maxAgeMs: number;
}

export function isUnifiedCacheTimestampFresh(
  timestamp: number,
  maxAgeMs: number,
  now = Date.now(),
): boolean {
  return Number.isFinite(timestamp)
    && timestamp >= 0
    && now - timestamp <= maxAgeMs
    && timestamp - now <= maxAgeMs;
}

export function selectUnifiedCacheDeletionIds(
  entries: readonly UnifiedCacheRetentionEntry[],
  policy: UnifiedCacheRetentionPolicy,
  now = Date.now(),
): string[] {
  const deletions = new Set<string>();
  const recordsByChain = new Map<number, UnifiedCacheRetentionEntry[]>();

  for (const entry of entries) {
    if (
      !Number.isSafeInteger(entry.chainId)
      || entry.chainId <= 0
      || !isUnifiedCacheTimestampFresh(entry.timestamp, policy.maxAgeMs, now)
    ) {
      deletions.add(entry.id);
      continue;
    }
    const records = recordsByChain.get(entry.chainId) ?? [];
    records.push(entry);
    recordsByChain.set(entry.chainId, records);
  }

  for (const records of recordsByChain.values()) {
    records.sort((left, right) => right.timestamp - left.timestamp || left.id.localeCompare(right.id));
    for (const record of records.slice(policy.maxRecordsPerChain)) deletions.add(record.id);
  }

  return [...deletions].sort();
}
