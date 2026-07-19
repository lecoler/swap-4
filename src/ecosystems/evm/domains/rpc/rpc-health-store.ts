import { RPC_NODE_CONFIG_REVISION } from '../../config/node';
import type { RpcEndpointConfig } from './rpc-config';

export type RpcFailureType = 'rate-limit' | 'timeout' | 'network' | 'unavailable';

export interface RpcHealthProbeSummary {
  endpointId: string;
  successCount: number;
  medianRttMs?: number;
  jitterMs?: number;
  latestBlockNumber?: bigint;
  headLag?: number;
  headLagTolerance?: number;
}

export interface RpcEndpointHealth {
  endpointId: string;
  rank?: number;
  successCount?: number;
  medianRttMs?: number;
  jitterMs?: number;
  latestBlockNumber?: bigint;
  headLag?: number;
  headLagTolerance?: number;
  consecutiveFailures: number;
  cooldownUntil?: number;
  lastSuccessAt?: number;
  lastFailureAt?: number;
  lastFailureType?: RpcFailureType;
}

export interface RpcEndpointRuntimeLatency {
  medianRttMs: number;
  observedAt: number;
  sampleCount: number;
}

interface RpcEndpointRuntimeLatencyState extends RpcEndpointRuntimeLatency {
  samples: number[];
}

interface StoredRpcEndpointHealth extends Omit<RpcEndpointHealth, 'latestBlockNumber'> {
  latestBlockNumber?: string;
}

interface StoredRpcHealthSnapshot {
  schemaVersion: number;
  configRevision: string;
  endpoints: StoredRpcEndpointHealth[];
}

const STORAGE_PREFIX = 'w.rpc-health.v1';
const RPC_HEALTH_SNAPSHOT_SCHEMA_VERSION = 3;
const states = new Map<number, Map<string, RpcEndpointHealth>>();
const runtimeLatencyStates = new Map<number, Map<string, RpcEndpointRuntimeLatencyState>>();
const activeEndpointIds = new Map<number, string>();
const listeners = new Map<number, Set<() => void>>();
let healthRevision = 0;
const RUNTIME_LATENCY_SAMPLE_LIMIT = 5;

function notify(chainId: number): void {
  for (const listener of listeners.get(chainId) ?? []) listener();
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2) return sorted[middle] ?? 0;
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

function storageKey(chainId: number): string {
  return `${STORAGE_PREFIX}.${chainId}`;
}

function getSessionStorage(): Storage | undefined {
  try {
    return typeof sessionStorage === 'undefined' ? undefined : sessionStorage;
  } catch {
    return undefined;
  }
}

function parseStoredEndpoint(value: StoredRpcEndpointHealth): RpcEndpointHealth | undefined {
  if (!value || typeof value.endpointId !== 'string') return undefined;
  let latestBlockNumber: bigint | undefined;
  if (value.latestBlockNumber !== undefined) {
    try {
      latestBlockNumber = BigInt(value.latestBlockNumber);
    } catch {
      return undefined;
    }
  }
  return { ...value, latestBlockNumber };
}

function loadChainState(chainId: number): Map<string, RpcEndpointHealth> {
  const existing = states.get(chainId);
  if (existing) return existing;
  const next = new Map<string, RpcEndpointHealth>();
  const storage = getSessionStorage();
  if (storage) {
    try {
      const raw = storage.getItem(storageKey(chainId));
      const snapshot = raw ? JSON.parse(raw) as StoredRpcHealthSnapshot : undefined;
      if (
        snapshot?.schemaVersion === RPC_HEALTH_SNAPSHOT_SCHEMA_VERSION
        && snapshot.configRevision === RPC_NODE_CONFIG_REVISION
        && Array.isArray(snapshot.endpoints)
      ) {
        for (const stored of snapshot.endpoints) {
          const parsed = parseStoredEndpoint(stored);
          if (parsed) next.set(parsed.endpointId, parsed);
        }
      } else if (raw) {
        storage.removeItem(storageKey(chainId));
      }
    } catch {
      storage.removeItem(storageKey(chainId));
    }
  }
  states.set(chainId, next);
  return next;
}

function persist(chainId: number): void {
  const storage = getSessionStorage();
  if (!storage) return;
  const endpoints = [...loadChainState(chainId).values()].map((state): StoredRpcEndpointHealth => ({
    ...state,
    latestBlockNumber: state.latestBlockNumber?.toString(),
  }));
  const snapshot: StoredRpcHealthSnapshot = {
    schemaVersion: RPC_HEALTH_SNAPSHOT_SCHEMA_VERSION,
    configRevision: RPC_NODE_CONFIG_REVISION,
    endpoints,
  };
  try {
    storage.setItem(storageKey(chainId), JSON.stringify(snapshot));
  } catch {
    // sessionStorage 不可写时仅保留内存状态，不影响公共 RPC 读取。
  }
}

function mutate(chainId: number, endpointId: string, update: (state: RpcEndpointHealth) => void): RpcEndpointHealth {
  const chainState = loadChainState(chainId);
  const state = chainState.get(endpointId) ?? { endpointId, consecutiveFailures: 0 };
  update(state);
  chainState.set(endpointId, state);
  healthRevision += 1;
  persist(chainId);
  notify(chainId);
  return state;
}

function freshnessRank(summary: RpcHealthProbeSummary): number {
  if (summary.headLag === undefined) return 2;
  return summary.headLag <= (summary.headLagTolerance ?? 0) ? 0 : 1;
}

export function applyRpcProbeSummaries(chainId: number, summaries: readonly RpcHealthProbeSummary[]): void {
  const ranked = [...summaries].sort((a, b) => {
    if (a.successCount !== b.successCount) return b.successCount - a.successCount;
    const aFreshnessRank = freshnessRank(a);
    const bFreshnessRank = freshnessRank(b);
    if (aFreshnessRank !== bFreshnessRank) return aFreshnessRank - bFreshnessRank;
    if (aFreshnessRank === 1 && (a.headLag ?? Number.MAX_SAFE_INTEGER) !== (b.headLag ?? Number.MAX_SAFE_INTEGER)) {
      return (a.headLag ?? Number.MAX_SAFE_INTEGER) - (b.headLag ?? Number.MAX_SAFE_INTEGER);
    }
    if ((a.medianRttMs ?? Number.POSITIVE_INFINITY) !== (b.medianRttMs ?? Number.POSITIVE_INFINITY)) {
      return (a.medianRttMs ?? Number.POSITIVE_INFINITY) - (b.medianRttMs ?? Number.POSITIVE_INFINITY);
    }
    return (a.jitterMs ?? Number.POSITIVE_INFINITY) - (b.jitterMs ?? Number.POSITIVE_INFINITY);
  });
  const rankById = new Map(ranked.map((summary, index) => [summary.endpointId, index]));
  for (const summary of summaries) {
    mutate(chainId, summary.endpointId, (state) => {
      state.rank = rankById.get(summary.endpointId);
      state.successCount = summary.successCount;
      state.medianRttMs = summary.medianRttMs;
      state.jitterMs = summary.jitterMs;
      state.latestBlockNumber = summary.latestBlockNumber;
      state.headLag = summary.headLag;
      state.headLagTolerance = summary.headLagTolerance;
      if (summary.successCount > 0) {
        state.lastSuccessAt = Date.now();
        state.consecutiveFailures = 0;
        state.cooldownUntil = undefined;
        state.lastFailureType = undefined;
      }
    });
  }
}

export function markRpcEndpointSuccess(chainId: number, endpointId: string): void {
  mutate(chainId, endpointId, (state) => {
    state.lastSuccessAt = Date.now();
    state.consecutiveFailures = 0;
    state.cooldownUntil = undefined;
    state.lastFailureType = undefined;
  });
}

export function markRpcEndpointFailure(input: {
  chainId: number;
  endpointId: string;
  type: RpcFailureType;
  retryAfterMs?: number;
}): number | undefined {
  const timestamp = Date.now();
  const state = mutate(input.chainId, input.endpointId, (current) => {
    current.consecutiveFailures += 1;
    current.lastFailureAt = timestamp;
    current.lastFailureType = input.type;
    if (input.type === 'rate-limit') {
      const fallbackCooldown = Math.min(60_000, 15_000 * (2 ** Math.min(2, current.consecutiveFailures - 1)));
      current.cooldownUntil = timestamp + Math.max(1_000, input.retryAfterMs ?? fallbackCooldown);
    } else if (input.type === 'unavailable' || current.consecutiveFailures >= 2) {
      current.cooldownUntil = timestamp + 15_000;
    }
  });
  return state.cooldownUntil;
}

export function orderRpcEndpoints<T extends RpcEndpointConfig>(endpoints: readonly T[]): T[] {
  if (!endpoints.length) return [];
  const chainId = endpoints[0]?.chainId;
  if (chainId === undefined) return [...endpoints];
  const chainState = loadChainState(chainId);
  const now = Date.now();
  return endpoints
    .map((endpoint, configuredIndex) => ({ endpoint, configuredIndex, state: chainState.get(endpoint.id) }))
    .sort((a, b) => {
      const aCooling = (a.state?.cooldownUntil ?? 0) > now;
      const bCooling = (b.state?.cooldownUntil ?? 0) > now;
      if (aCooling !== bCooling) return aCooling ? 1 : -1;
      if ((a.state?.rank ?? Number.MAX_SAFE_INTEGER) !== (b.state?.rank ?? Number.MAX_SAFE_INTEGER)) {
        return (a.state?.rank ?? Number.MAX_SAFE_INTEGER) - (b.state?.rank ?? Number.MAX_SAFE_INTEGER);
      }
      return a.configuredIndex - b.configuredIndex;
    })
    .map(({ endpoint }) => endpoint);
}

export function isRpcEndpointCoolingDown(chainId: number, endpointId: string): boolean {
  return (loadChainState(chainId).get(endpointId)?.cooldownUntil ?? 0) > Date.now();
}

export function getRpcHealthRevision(): number {
  return healthRevision;
}

export function getRpcEndpointHealth(chainId: number, endpointId: string): Readonly<RpcEndpointHealth> | undefined {
  const state = loadChainState(chainId).get(endpointId);
  return state ? { ...state } : undefined;
}

export function getActiveRpcEndpointId(chainId: number): string | undefined {
  return activeEndpointIds.get(chainId);
}

export function getRpcEndpointRuntimeLatency(
  chainId: number,
  endpointId: string,
): Readonly<RpcEndpointRuntimeLatency> | undefined {
  const state = runtimeLatencyStates.get(chainId)?.get(endpointId);
  if (!state) return undefined;
  return {
    medianRttMs: state.medianRttMs,
    observedAt: state.observedAt,
    sampleCount: state.sampleCount,
  };
}

export function recordActiveRpcEndpointLatency(input: {
  chainId: number;
  endpointId: string;
  latencyMs: number;
  observedAt?: number;
}): void {
  if (!Number.isFinite(input.latencyMs) || input.latencyMs < 0) {
    markActiveRpcEndpoint(input.chainId, input.endpointId);
    return;
  }
  const chainState = runtimeLatencyStates.get(input.chainId) ?? new Map<string, RpcEndpointRuntimeLatencyState>();
  const previous = chainState.get(input.endpointId);
  const samples = [...(previous?.samples ?? []), input.latencyMs].slice(-RUNTIME_LATENCY_SAMPLE_LIMIT);
  chainState.set(input.endpointId, {
    samples,
    medianRttMs: median(samples),
    observedAt: input.observedAt ?? Date.now(),
    sampleCount: samples.length,
  });
  runtimeLatencyStates.set(input.chainId, chainState);
  activeEndpointIds.set(input.chainId, input.endpointId);
  healthRevision += 1;
  notify(input.chainId);
}

export function markActiveRpcEndpoint(chainId: number, endpointId: string): void {
  if (activeEndpointIds.get(chainId) === endpointId) return;
  activeEndpointIds.set(chainId, endpointId);
  notify(chainId);
}

export function clearActiveRpcEndpointsForTests(): void {
  activeEndpointIds.clear();
}

export function subscribeRpcHealth(chainId: number, listener: () => void): () => void {
  const chainListeners = listeners.get(chainId) ?? new Set<() => void>();
  chainListeners.add(listener);
  listeners.set(chainId, chainListeners);
  return () => {
    chainListeners.delete(listener);
    if (!chainListeners.size) listeners.delete(chainId);
  };
}

export function clearRpcHealthForTests(): void {
  states.clear();
  runtimeLatencyStates.clear();
  activeEndpointIds.clear();
  listeners.clear();
  healthRevision = 0;
}
