import type { Hex } from 'viem';
import { createPublicReadEndpointClient } from '../../rpc/public-read-client';
import {
  getSelectedRpcEndpoints,
  type RuntimeRpcEndpoint,
} from '../../rpc/rpc-selector';
import {
  isRpcEndpointCoolingDown,
  recordActiveRpcEndpointLatency,
} from '../../rpc/rpc-health-store';
import type { ReadMulticallClient } from '../../rpc/read-multicall';

type UnifiedRpcFailureKind = 'business' | 'incompatible' | 'transient';

interface UnifiedRpcCapabilityState {
  cooldownUntil: number;
  failureKind: Exclude<UnifiedRpcFailureKind, 'business'>;
}

interface PendingEndpointFailure {
  endpoint: RuntimeRpcEndpoint;
  error: unknown;
  kind: Exclude<UnifiedRpcFailureKind, 'business'>;
}

const UNIFIED_INCOMPATIBLE_COOLDOWN_MS = 10 * 60_000;
const UNIFIED_TRANSIENT_COOLDOWN_MS = 30_000;
const capabilityStates = new Map<string, UnifiedRpcCapabilityState>();
const clients = new Map<number, ReadMulticallClient>();

function readNestedValue(error: unknown, key: 'code' | 'data', depth = 0): unknown {
  if (!error || typeof error !== 'object' || depth > 8) return undefined;
  const value = error as { cause?: unknown; code?: unknown; data?: unknown };
  if (value[key] !== undefined) {
    if (key === 'data' && value.data && typeof value.data === 'object') {
      const nested = readNestedValue(value.data, key, depth + 1);
      if (nested !== undefined) return nested;
    }
    return value[key];
  }
  return readNestedValue(value.cause, key, depth + 1);
}

function collectErrorText(error: unknown, depth = 0): string {
  if (typeof error === 'string') return error;
  if (!error || typeof error !== 'object' || depth > 8) return '';
  const value = error as {
    cause?: unknown;
    details?: unknown;
    message?: unknown;
    name?: unknown;
    shortMessage?: unknown;
  };
  return [value.name, value.message, value.shortMessage, value.details, collectErrorText(value.cause, depth + 1)]
    .filter((item): item is string => typeof item === 'string')
    .join(' ')
    .toLowerCase();
}

function classifyUnifiedRpcFailure(error: unknown): UnifiedRpcFailureKind {
  const text = collectErrorText(error);
  const code = readNestedValue(error, 'code');
  const data = readNestedValue(error, 'data');
  const hasRevertData = typeof data === 'string' && data.startsWith('0x') && data !== '0x';
  if (/execution reverted|gas required exceeds allowance|out of gas|gas cap|exceeds block gas limit/.test(text)) {
    return hasRevertData ? 'business' : 'incompatible';
  }
  if (code === 3 && hasRevertData) return 'business';
  if (code === 3) return 'incompatible';
  return 'transient';
}

function capabilityKey(chainId: number, endpointId: string): string {
  return `${chainId}:${endpointId}`;
}

function capabilityCoolingDown(endpoint: RuntimeRpcEndpoint, timestamp: number): boolean {
  const key = capabilityKey(endpoint.chainId, endpoint.id);
  const state = capabilityStates.get(key);
  if (!state) return false;
  if (state.cooldownUntil > timestamp) return true;
  capabilityStates.delete(key);
  return false;
}

function availableEndpoints(chainId: number): RuntimeRpcEndpoint[] {
  const configured = getSelectedRpcEndpoints(chainId).filter((endpoint) => !endpoint.disabled && Boolean(endpoint.url));
  const generallyAvailable = configured.filter((endpoint) => !isRpcEndpointCoolingDown(chainId, endpoint.id));
  const candidates = generallyAvailable.length ? generallyAvailable : configured;
  const timestamp = Date.now();
  const available = candidates.filter((endpoint) => !capabilityCoolingDown(endpoint, timestamp));
  return available.length ? available : candidates;
}

function markCapabilityFailures(failures: readonly PendingEndpointFailure[]): void {
  const timestamp = Date.now();
  for (const failure of failures) {
    capabilityStates.set(capabilityKey(failure.endpoint.chainId, failure.endpoint.id), {
      cooldownUntil: timestamp + (failure.kind === 'incompatible'
        ? UNIFIED_INCOMPATIBLE_COOLDOWN_MS
        : UNIFIED_TRANSIENT_COOLDOWN_MS),
      failureKind: failure.kind,
    });
  }
}

async function callUnifiedEndpoint(
  endpoint: RuntimeRpcEndpoint,
  input: {
    to: `0x${string}`;
    data: Hex;
    account?: `0x${string}`;
    value?: bigint;
    gas?: bigint;
  },
): Promise<{ data: Hex; latencyMs: number }> {
  const startedAt = typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
  const response = await createPublicReadEndpointClient(endpoint).call({
    ...input,
    batch: false,
  });
  if (!response.data || response.data === '0x') throw new Error('UNIFIED_RPC_EMPTY_RESULT');
  const finishedAt = typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
  return { data: response.data, latencyMs: Math.max(0, finishedAt - startedAt) };
}

export async function callUnifiedRpcWithFailover(
  chainId: number,
  input: {
    to: `0x${string}`;
    data: Hex;
    account?: `0x${string}`;
    value?: bigint;
    gas?: bigint;
  },
): Promise<{ data?: Hex }> {
  const endpoints = availableEndpoints(chainId);
  if (!endpoints.length) throw new Error(`No RPC endpoint is available for Unified on chain ${chainId}`);
  const failures: PendingEndpointFailure[] = [];
  for (const endpoint of endpoints) {
    try {
      const response = await callUnifiedEndpoint(endpoint, input);
      capabilityStates.delete(capabilityKey(endpoint.chainId, endpoint.id));
      recordActiveRpcEndpointLatency({
        chainId,
        endpointId: endpoint.id,
        latencyMs: response.latencyMs,
      });
      if (failures.length) markCapabilityFailures(failures);
      return { data: response.data };
    } catch (error) {
      const kind = classifyUnifiedRpcFailure(error);
      if (kind === 'business') throw error;
      failures.push({ endpoint, error, kind });
    }
  }
  throw failures[0]?.error ?? new Error(`Unified RPC call failed on chain ${chainId}`);
}

export function createUnifiedQuoteRpcClient(chainId: number): ReadMulticallClient {
  const cached = clients.get(chainId);
  if (cached) return cached;
  const client: ReadMulticallClient = {
    call: (input) => callUnifiedRpcWithFailover(chainId, input),
  };
  clients.set(chainId, client);
  return client;
}

export function clearUnifiedRpcStateForTests(): void {
  capabilityStates.clear();
  clients.clear();
}
