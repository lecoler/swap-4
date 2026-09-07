import type { Address } from '../../domains/trading/types';
import {
  APPROVAL_CACHE_SCHEMA_VERSION,
  buildApprovalCacheKey,
  readApprovalCache,
  writeApprovalCache,
} from './approval-cache';
import {
  GoPlusApprovalClient,
  isGoPlusApprovalDiscoverySupported,
  type GoPlusApprovalSnapshotData,
} from './goplus-approval-provider';

export interface ExternalApprovalLoadResult {
  data: GoPlusApprovalSnapshotData;
  fromCache: boolean;
  warning: boolean;
}

export async function loadExternalApprovalDiscovery(input: {
  chainId: number;
  account: Address;
  signal?: AbortSignal;
  force?: boolean;
  client?: GoPlusApprovalClient;
  onStaleCache?: (data: GoPlusApprovalSnapshotData) => void;
}): Promise<ExternalApprovalLoadResult | undefined> {
  if (!isGoPlusApprovalDiscoverySupported(input.chainId)) return undefined;
  const cached = await readApprovalCache(input.chainId, input.account);
  if (cached?.freshness === 'fresh' && !input.force) {
    return {
      data: cached.snapshot,
      fromCache: true,
      warning: cached.snapshot.status === 'partial',
    };
  }
  if (cached?.freshness === 'stale') input.onStaleCache?.(cached.snapshot);

  try {
    const data = await (input.client ?? new GoPlusApprovalClient()).getTokenApprovals(
      input.chainId,
      input.account,
      input.signal,
    );
    await writeApprovalCache({
      ...data,
      key: buildApprovalCacheKey(input.chainId, input.account),
      chainId: input.chainId,
      account: input.account,
      fetchedAt: Date.now(),
      schemaVersion: APPROVAL_CACHE_SCHEMA_VERSION,
    });
    return { data, fromCache: false, warning: data.status === 'partial' };
  } catch (error) {
    if (input.signal?.aborted) throw error;
    if (!cached) throw error;
    return { data: cached.snapshot, fromCache: true, warning: true };
  }
}
