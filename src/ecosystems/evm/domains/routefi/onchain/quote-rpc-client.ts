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
import {
  classifyRouteFiRpcFailure,
  type RouteFiRpcFailureKind,
} from './rpc-error-policy';

export { classifyRouteFiRpcFailure } from './rpc-error-policy';

interface RouteFiRpcCapabilityState {
  cooldownUntil: number;
  failureKind: Exclude<RouteFiRpcFailureKind, 'business'>;
}

interface PendingEndpointFailure {
  endpoint: RuntimeRpcEndpoint;
  error: unknown;
  kind: Exclude<RouteFiRpcFailureKind, 'business'>;
}

export interface RouteFiRpcFailoverOptions {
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
  input: {
    to: `0x${string}`;
    data: Hex;
    account?: `0x${string}`;
    value?: bigint;
    gas?: bigint;
  },
): Promise<{ data?: Hex; latencyMs: number }> {
  const startedAt = now();
  const response = await createPublicReadEndpointClient(endpoint).call({
    to: input.to,
    data: input.data,
    account: input.account,
    value: input.value,
    gas: input.gas,
    batch: false,
  });
  if (!response.data || response.data === '0x') throw new Error('ROUTEFI_RPC_EMPTY_RESULT');
  return { data: response.data, latencyMs: Math.max(0, now() - startedAt) };
}

export async function callRouteFiRpcWithFailover(
  chainId: number,
  input: {
    to: `0x${string}`;
    data: Hex;
    account?: `0x${string}`;
    value?: bigint;
    gas?: bigint;
  },
  options: RouteFiRpcFailoverOptions = {},
): Promise<{ data?: Hex }> {
  const endpoints = availableEndpoints(chainId);
  if (!endpoints.length) throw new Error(`No RPC endpoint is available for RouteFi on chain ${chainId}`);

  const failures: PendingEndpointFailure[] = [];
  for (const endpoint of endpoints) {
    try {
      const response = await callRouteFiEndpoint(endpoint, input);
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
