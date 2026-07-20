import type { Hex } from 'viem';
import { logDevEvent } from '../../../../../shared/debug/dev-event-log';
import { createPublicReadEndpointClient } from '../../rpc/public-read-client';
import {
  getSelectedRpcEndpoints,
  type RuntimeRpcEndpoint,
} from '../../rpc/rpc-selector';
import {
  clearActiveRpcEndpointsForTests,
  isRpcEndpointCoolingDown,
  recordActiveRpcEndpointLatency,
} from '../../rpc/rpc-health-store';
import type { ReadMulticallClient } from '../../rpc/read-multicall';

type RouteFiRpcFailureKind = 'business' | 'incompatible' | 'transient';

interface RouteFiRpcCapabilityState {
  cooldownUntil: number;
  failureKind: Exclude<RouteFiRpcFailureKind, 'business'>;
}

interface PendingEndpointFailure {
  endpoint: RuntimeRpcEndpoint;
  error: unknown;
  kind: Exclude<RouteFiRpcFailureKind, 'business'>;
}

export interface RouteFiRpcEndpointValidationContext {
  endpoint: RuntimeRpcEndpoint;
  response: { data?: Hex };
  call: (input: { to: `0x${string}`; data: Hex }) => Promise<{ data?: Hex }>;
}

export type RouteFiRpcEndpointValidator = (
  context: RouteFiRpcEndpointValidationContext,
) => Promise<void> | void;

export interface RouteFiRpcFailoverOptions {
  validateResponse?: RouteFiRpcEndpointValidator;
  recordLatency?: boolean;
}

const ROUTEFI_INCOMPATIBLE_COOLDOWN_MS = 10 * 60_000;
const ROUTEFI_TRANSIENT_COOLDOWN_MS = 30_000;
const capabilityStates = new Map<string, RouteFiRpcCapabilityState>();
const clients = new Map<number, ReadMulticallClient>();

function now(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function capabilityKey(chainId: number, endpointId: string): string {
  return `${chainId}:${endpointId}`;
}

function readNestedValue(error: unknown, key: 'code' | 'data', depth = 0): unknown {
  if (!error || typeof error !== 'object' || depth > 8) return undefined;
  const value = error as { cause?: unknown; code?: unknown; data?: unknown };
  if (value[key] !== undefined) {
    if (key === 'data' && value.data && typeof value.data === 'object') {
      const nested = value.data as { data?: unknown };
      if (nested.data !== undefined) return nested.data;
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

export function classifyRouteFiRpcFailure(error: unknown): RouteFiRpcFailureKind {
  const text = collectErrorText(error);
  const data = readNestedValue(error, 'data');
  const code = readNestedValue(error, 'code');
  const hasNonEmptyRevertData = typeof data === 'string' && data.startsWith('0x') && data !== '0x';

  if (/execution reverted|gas required exceeds allowance|out of gas|gas cap|exceeds block gas limit/.test(text)) {
    return hasNonEmptyRevertData ? 'business' : 'incompatible';
  }
  if (
    /timeout|timed out|aborted|network|fetch failed|socket|connection|429|rate limit|too many requests|http 5\d\d|missing trie node|header not found|state unavailable|not supported|response too large/.test(text)
  ) {
    return 'transient';
  }
  if (code === 3 && !hasNonEmptyRevertData) return 'incompatible';
  if (code === 3) return 'business';
  if (typeof code === 'number' && code <= -32000) return 'transient';
  return 'transient';
}

function routeFiCapabilityCoolingDown(endpoint: RuntimeRpcEndpoint, timestamp: number): boolean {
  const state = capabilityStates.get(capabilityKey(endpoint.chainId, endpoint.id));
  if (!state) return false;
  if (state.cooldownUntil > timestamp) return true;
  capabilityStates.delete(capabilityKey(endpoint.chainId, endpoint.id));
  return false;
}

function availableEndpoints(chainId: number): RuntimeRpcEndpoint[] {
  const configured = getSelectedRpcEndpoints(chainId).filter((endpoint) => !endpoint.disabled && Boolean(endpoint.url));
  const generallyAvailable = configured.filter((endpoint) => !isRpcEndpointCoolingDown(chainId, endpoint.id));
  const candidates = generallyAvailable.length ? generallyAvailable : configured;
  const timestamp = Date.now();
  const routeFiAvailable = candidates.filter((endpoint) => !routeFiCapabilityCoolingDown(endpoint, timestamp));
  return routeFiAvailable.length ? routeFiAvailable : candidates;
}

function markCapabilityFailures(failures: readonly PendingEndpointFailure[]): void {
  const timestamp = Date.now();
  for (const failure of failures) {
    capabilityStates.set(capabilityKey(failure.endpoint.chainId, failure.endpoint.id), {
      cooldownUntil: timestamp + (failure.kind === 'incompatible'
        ? ROUTEFI_INCOMPATIBLE_COOLDOWN_MS
        : ROUTEFI_TRANSIENT_COOLDOWN_MS),
      failureKind: failure.kind,
    });
  }
}

function clearCapabilityFailure(endpoint: RuntimeRpcEndpoint): void {
  capabilityStates.delete(capabilityKey(endpoint.chainId, endpoint.id));
}

async function callRouteFiEndpoint(
  endpoint: RuntimeRpcEndpoint,
  input: { to: `0x${string}`; data: Hex },
): Promise<{ data?: Hex; latencyMs: number }> {
  const startedAt = now();
  const response = await createPublicReadEndpointClient(endpoint).call({
    to: input.to,
    data: input.data,
    batch: false,
  });
  if (!response.data || response.data === '0x') throw new Error('ROUTEFI_RPC_EMPTY_RESULT');
  return { data: response.data, latencyMs: Math.max(0, now() - startedAt) };
}

export async function callRouteFiRpcWithFailover(
  chainId: number,
  input: { to: `0x${string}`; data: Hex },
  options: RouteFiRpcFailoverOptions = {},
): Promise<{ data?: Hex }> {
  const endpoints = availableEndpoints(chainId);
  if (!endpoints.length) throw new Error(`No RPC endpoint is available for RouteFi on chain ${chainId}`);

  const failures: PendingEndpointFailure[] = [];
  for (const endpoint of endpoints) {
    try {
      const response = await callRouteFiEndpoint(endpoint, input);
      await options.validateResponse?.({
        endpoint,
        response,
        call: async (probeInput) => {
          const probeResponse = await callRouteFiEndpoint(endpoint, probeInput);
          return { data: probeResponse.data };
        },
      });
      clearCapabilityFailure(endpoint);
      if (options.recordLatency !== false) {
        recordActiveRpcEndpointLatency({
          chainId,
          endpointId: endpoint.id,
          latencyMs: response.latencyMs,
        });
      }
      if (failures.length) {
        markCapabilityFailures(failures);
        if (__DEV_EVENT_LOG__) {
          logDevEvent('quote', 'routefi:rpc-failover', () => ({
            chainId,
            failedEndpointIds: failures.map((failure) => failure.endpoint.id),
            selectedEndpointId: endpoint.id,
          }));
        }
      }
      return { data: response.data };
    } catch (error) {
      const kind = classifyRouteFiRpcFailure(error);
      if (kind === 'business') throw error;
      failures.push({ endpoint, error, kind });
    }
  }

  // 所有节点都出现同类异常时不写入 RouteFi 能力冷却，避免确定性的合约问题误伤全部节点。
  throw failures[0]?.error ?? new Error(`RouteFi RPC call failed on chain ${chainId}`);
}

export function createRouteFiQuoteRpcClient(chainId: number): ReadMulticallClient {
  const cached = clients.get(chainId);
  if (cached) return cached;
  const client: ReadMulticallClient = {
    call: (input) => callRouteFiRpcWithFailover(chainId, input),
  };
  clients.set(chainId, client);
  return client;
}

export function clearRouteFiQuoteRpcStateForTests(): void {
  capabilityStates.clear();
  clients.clear();
  clearActiveRpcEndpointsForTests();
}
