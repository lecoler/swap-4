import { logDevEvent } from '../../shared/debug/dev-event-log';
import type { RpcEndpointConfig } from './rpc-config';
import { getConfiguredRpcEndpoints } from './rpc-config';

interface Eip1193ReadProvider {
  request(input: { method: string; params?: unknown[] }): Promise<unknown>;
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, listener: (...args: unknown[]) => void) => void;
}

export interface RuntimeRpcEndpoint extends RpcEndpointConfig {
  provider?: Eip1193ReadProvider;
  disabled?: boolean;
}

export interface RpcProbeResult {
  endpoint: RuntimeRpcEndpoint;
  ok: boolean;
  latencyMs: number;
  blockNumber?: bigint;
  error?: string;
}

const PROBE_TIMEOUT_MS = 1_200;
const GLOBAL_SELECTION_TIMEOUT_MS = 1_500;
const selectionPromises = new Map<number, Promise<RuntimeRpcEndpoint[]>>();
const selectedEndpoints = new Map<number, RuntimeRpcEndpoint[]>();
const invalidationAttachedProviders = new WeakSet<Eip1193ReadProvider>();

function serializeEndpoint(endpoint: RuntimeRpcEndpoint) {
  return {
    id: endpoint.id,
    chainId: endpoint.chainId,
    kind: endpoint.kind,
    source: endpoint.source,
    label: endpoint.label,
    url: endpoint.url,
    disabled: endpoint.disabled,
  };
}

function logRpcSelection(input: {
  chainId: number;
  candidates: RuntimeRpcEndpoint[];
  results: RpcProbeResult[];
  selected: RuntimeRpcEndpoint[];
  durationMs: number;
}): void {
  if (__DEV_EVENT_LOG__) {
    logDevEvent('rpc-selection', 'probe:completed', () => ({
      chainId: input.chainId,
      durationMs: Math.round(input.durationMs),
      candidateCount: input.candidates.length,
      candidates: input.candidates.map(serializeEndpoint),
      results: input.results.map((result) => ({
        endpoint: serializeEndpoint(result.endpoint),
        ok: result.ok,
        latencyMs: Math.round(result.latencyMs),
        blockNumber: result.blockNumber?.toString(),
        error: result.error,
      })),
      selected: input.selected.map(serializeEndpoint),
    }));
  }
}

function logRpcSelectionFallback(input: {
  chainId: number;
  candidates: RuntimeRpcEndpoint[];
  selected: RuntimeRpcEndpoint[];
  durationMs: number;
  error: unknown;
}): void {
  if (__DEV_EVENT_LOG__) {
    logDevEvent('rpc-selection', 'probe:fallback', () => ({
      chainId: input.chainId,
      durationMs: Math.round(input.durationMs),
      candidateCount: input.candidates.length,
      candidates: input.candidates.map(serializeEndpoint),
      error: input.error instanceof Error ? input.error.message : String(input.error),
      selected: input.selected.map(serializeEndpoint),
    }));
  }
}

function now(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

function parseChainId(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined;
  return Number.parseInt(value, 16);
}

function parseBlockNumber(value: unknown): bigint | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    return BigInt(value);
  } catch {
    return undefined;
  }
}

function timeoutPromise<T>(ms: number, message: string): Promise<T> {
  return new Promise((_, reject) => {
    globalThis.setTimeout(() => reject(new Error(message)), ms);
  });
}

async function probeHttp(endpoint: RuntimeRpcEndpoint, expectedChainId: number): Promise<RpcProbeResult> {
  const startedAt = now();
  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const response = await fetch(endpoint.url as string, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify([
        { jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] },
        { jsonrpc: '2.0', id: 2, method: 'eth_blockNumber', params: [] },
      ]),
      signal: controller.signal,
    });
    const payload = await response.json() as Array<{ id: number; result?: unknown; error?: unknown }>;
    const chainId = parseChainId(payload.find((item) => item.id === 1)?.result);
    if (chainId !== expectedChainId) throw new Error(`chain mismatch ${chainId ?? 'unknown'}`);
    return {
      endpoint,
      ok: true,
      latencyMs: now() - startedAt,
      blockNumber: parseBlockNumber(payload.find((item) => item.id === 2)?.result),
    };
  } catch (error) {
    return { endpoint, ok: false, latencyMs: now() - startedAt, error: error instanceof Error ? error.message : String(error) };
  } finally {
    globalThis.clearTimeout(timeout);
  }
}

async function probeWss(endpoint: RuntimeRpcEndpoint, expectedChainId: number): Promise<RpcProbeResult> {
  const startedAt = now();
  if (typeof WebSocket === 'undefined') {
    return { endpoint, ok: false, latencyMs: 0, error: 'WebSocket unavailable' };
  }
  try {
    const result = await Promise.race([
      new Promise<RpcProbeResult>((resolve, reject) => {
        const socket = new WebSocket(endpoint.url as string);
        const cleanup = () => {
          socket.onopen = null;
          socket.onmessage = null;
          socket.onerror = null;
        };
        socket.onopen = () => {
          socket.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }));
        };
        socket.onerror = () => {
          cleanup();
          reject(new Error('WebSocket probe failed'));
        };
        socket.onmessage = (event) => {
          try {
            const payload = JSON.parse(String(event.data)) as { id: number; result?: unknown };
            const chainId = parseChainId(payload.result);
            if (chainId !== expectedChainId) throw new Error(`chain mismatch ${chainId ?? 'unknown'}`);
            const latencyMs = now() - startedAt;
            cleanup();
            socket.close();
            resolve({ endpoint, ok: true, latencyMs });
          } catch (error) {
            cleanup();
            socket.close();
            reject(error);
          }
        };
      }),
      timeoutPromise<RpcProbeResult>(PROBE_TIMEOUT_MS, 'WebSocket probe timeout'),
    ]);
    return result;
  } catch (error) {
    return { endpoint, ok: false, latencyMs: now() - startedAt, error: error instanceof Error ? error.message : String(error) };
  }
}

async function probeInjected(endpoint: RuntimeRpcEndpoint, expectedChainId: number): Promise<RpcProbeResult> {
  const startedAt = now();
  try {
    const chainId = parseChainId(await endpoint.provider?.request({ method: 'eth_chainId' }));
    if (chainId !== expectedChainId) throw new Error(`chain mismatch ${chainId ?? 'unknown'}`);
    const block = await endpoint.provider?.request({ method: 'eth_blockNumber' });
    return { endpoint, ok: true, latencyMs: now() - startedAt, blockNumber: parseBlockNumber(block) };
  } catch (error) {
    return { endpoint, ok: false, latencyMs: now() - startedAt, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function probeRpcEndpoint(endpoint: RuntimeRpcEndpoint, expectedChainId: number): Promise<RpcProbeResult> {
  if (endpoint.kind === 'injected') return probeInjected(endpoint, expectedChainId);
  if (endpoint.kind === 'wss') return probeWss(endpoint, expectedChainId);
  return probeHttp(endpoint, expectedChainId);
}

function buildCandidates(chainId: number, injectedProvider?: Eip1193ReadProvider): RuntimeRpcEndpoint[] {
  const configured: RuntimeRpcEndpoint[] = getConfiguredRpcEndpoints(chainId);
  if (!injectedProvider) return configured;
  return [
    {
      id: `injected:${chainId}`,
      chainId,
      kind: 'injected',
      source: 'injected',
      label: 'Injected Wallet',
      provider: injectedProvider,
    },
    ...configured,
  ];
}

function attachInjectedInvalidation(endpoints: RuntimeRpcEndpoint[]): void {
  endpoints.forEach((endpoint) => {
    if (endpoint.kind !== 'injected' || !endpoint.provider?.on || invalidationAttachedProviders.has(endpoint.provider)) return;
    const disableEndpoint = () => {
      endpoint.disabled = true;
    };
    endpoint.provider.on('chainChanged', disableEndpoint);
    endpoint.provider.on('disconnect', disableEndpoint);
    invalidationAttachedProviders.add(endpoint.provider);
  });
}

export function startRpcSelection(input: {
  chainId: number;
  injectedProvider?: Eip1193ReadProvider;
}): Promise<RuntimeRpcEndpoint[]> {
  const existing = selectionPromises.get(input.chainId);
  if (existing) return existing;

  const startedAt = now();
  const candidates = buildCandidates(input.chainId, input.injectedProvider);
  const promise = Promise.race([
    Promise.all(candidates.map((endpoint) => probeRpcEndpoint(endpoint, input.chainId))),
    timeoutPromise<RpcProbeResult[]>(GLOBAL_SELECTION_TIMEOUT_MS, 'RPC selection timeout'),
  ])
    .then((results) => {
      const successful = results
        .filter((result) => result.ok)
        .sort((a, b) => a.latencyMs - b.latencyMs)
        .map((result) => result.endpoint);
      const fallbackEndpoints = candidates.filter((endpoint) => endpoint.kind !== 'injected');
      const nextEndpoints = successful.length ? successful : fallbackEndpoints;
      logRpcSelection({
        chainId: input.chainId,
        candidates,
        results,
        selected: nextEndpoints,
        durationMs: now() - startedAt,
      });
      return nextEndpoints;
    })
    .catch((error) => {
      const fallbackEndpoints = candidates.filter((endpoint) => endpoint.kind !== 'injected');
      logRpcSelectionFallback({
        chainId: input.chainId,
        candidates,
        selected: fallbackEndpoints,
        durationMs: now() - startedAt,
        error,
      });
      return fallbackEndpoints;
    })
    .then((nextEndpoints) => {
      attachInjectedInvalidation(nextEndpoints);
      selectedEndpoints.set(input.chainId, nextEndpoints);
      // 只在启动阶段测速一次；后续 viem fallback 负责故障切换，不做持续 ranking。
      return nextEndpoints;
    });

  selectionPromises.set(input.chainId, promise);
  return promise;
}

export function getSelectedRpcEndpoints(chainId: number): RuntimeRpcEndpoint[] {
  return selectedEndpoints.get(chainId) ?? getConfiguredRpcEndpoints(chainId);
}

export function clearRpcSelectionForTests(): void {
  selectionPromises.clear();
  selectedEndpoints.clear();
}
