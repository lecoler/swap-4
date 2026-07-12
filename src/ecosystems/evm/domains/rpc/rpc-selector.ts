import { logDevEvent } from '../../../../shared/debug/dev-event-log';
import type { RpcEndpointConfig } from './rpc-config';
import { getConfiguredRpcEndpoints } from './rpc-config';

export interface RuntimeRpcEndpoint extends RpcEndpointConfig {
  disabled?: boolean;
  batchSupported?: boolean;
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
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json() as unknown;
      if (!Array.isArray(payload)) throw new Error('JSON-RPC batch response is not an array');
      const entries = payload as Array<{ id: number; result?: unknown; error?: unknown }>;
      const chainId = parseChainId(entries.find((item) => item.id === 1)?.result);
      if (chainId !== expectedChainId) throw new Error(`chain mismatch ${chainId ?? 'unknown'}`);
      return {
        endpoint: { ...endpoint, batchSupported: true },
        ok: true,
        latencyMs: now() - startedAt,
        blockNumber: parseBlockNumber(entries.find((item) => item.id === 2)?.result),
      };
    } catch (batchError) {
      const response = await fetch(endpoint.url as string, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json() as { result?: unknown };
      const chainId = parseChainId(payload.result);
      if (chainId !== expectedChainId) throw new Error(`chain mismatch ${chainId ?? 'unknown'}`);
      return {
        endpoint: { ...endpoint, batchSupported: false },
        ok: true,
        latencyMs: now() - startedAt,
        error: batchError instanceof Error ? batchError.message : String(batchError),
      };
    }
  } catch (error) {
    return {
      endpoint: { ...endpoint, batchSupported: false },
      ok: false,
      latencyMs: now() - startedAt,
      error: error instanceof Error ? error.message : String(error),
    };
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
    return await new Promise<RpcProbeResult>((resolve, reject) => {
      const socket = new WebSocket(endpoint.url as string);
      let completed = false;
      let closeRequested = false;
      let responseLatencyMs: number | undefined;
      let timeout: ReturnType<typeof globalThis.setTimeout> | undefined;

      const cleanup = () => {
        if (timeout !== undefined) globalThis.clearTimeout(timeout);
        socket.onopen = null;
        socket.onmessage = null;
        socket.onerror = null;
        socket.onclose = null;
      };
      const resolveOnce = () => {
        if (completed || responseLatencyMs === undefined) return;
        completed = true;
        cleanup();
        resolve({
          endpoint: { ...endpoint, batchSupported: false },
          ok: true,
          latencyMs: responseLatencyMs,
        });
      };
      const rejectOnce = (error: unknown) => {
        if (completed) return;
        completed = true;
        cleanup();
        reject(error);
      };
      const requestClose = (reason: string) => {
        if (closeRequested || socket.readyState > WebSocket.OPEN) return;
        closeRequested = true;
        socket.close(1000, reason);
      };

      socket.onopen = () => {
        try {
          socket.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }));
        } catch (error) {
          requestClose('probe failed');
          rejectOnce(error);
        }
      };
      socket.onerror = () => {
        requestClose('probe failed');
        rejectOnce(new Error('WebSocket probe failed'));
      };
      socket.onmessage = (event) => {
        try {
          const payload = JSON.parse(String(event.data)) as { id: number; result?: unknown };
          const chainId = parseChainId(payload.result);
          if (chainId !== expectedChainId) throw new Error(`chain mismatch ${chainId ?? 'unknown'}`);
          responseLatencyMs = now() - startedAt;
          requestClose('probe complete');
        } catch (error) {
          requestClose('probe failed');
          rejectOnce(error);
        }
      };
      socket.onclose = (event) => {
        if (responseLatencyMs !== undefined && event.wasClean && event.code === 1000) {
          resolveOnce();
          return;
        }
        const reason = event.reason ? `: ${event.reason}` : '';
        rejectOnce(new Error(`WebSocket probe closed (code ${event.code})${reason}`));
      };
      timeout = globalThis.setTimeout(() => {
        requestClose('probe timeout');
        rejectOnce(new Error('WebSocket probe timeout'));
      }, PROBE_TIMEOUT_MS);
    });
  } catch (error) {
    return { endpoint, ok: false, latencyMs: now() - startedAt, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function probeRpcEndpoint(endpoint: RuntimeRpcEndpoint, expectedChainId: number): Promise<RpcProbeResult> {
  if (endpoint.kind === 'wss') return probeWss(endpoint, expectedChainId);
  return probeHttp(endpoint, expectedChainId);
}

function buildCandidates(chainId: number): RuntimeRpcEndpoint[] {
  return getConfiguredRpcEndpoints(chainId);
}

export function startRpcSelection(input: {
  chainId: number;
}): Promise<RuntimeRpcEndpoint[]> {
  const existing = selectionPromises.get(input.chainId);
  if (existing) return existing;

  const startedAt = now();
  const candidates = buildCandidates(input.chainId);
  const promise = Promise.race([
    Promise.all(candidates.map((endpoint) => probeRpcEndpoint(endpoint, input.chainId))),
    timeoutPromise<RpcProbeResult[]>(GLOBAL_SELECTION_TIMEOUT_MS, 'RPC selection timeout'),
  ])
    .then((results) => {
      const successful = results
        .filter((result) => result.ok)
        .sort((a, b) => a.latencyMs - b.latencyMs)
        .map((result) => result.endpoint);
      const fallbackEndpoints = candidates;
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
      const fallbackEndpoints = candidates;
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

export function getSelectedRpcBatchEndpoint(chainId: number): RuntimeRpcEndpoint | undefined {
  const [primary] = getSelectedRpcEndpoints(chainId).filter((endpoint) => !endpoint.disabled);
  return primary?.kind === 'http' && primary.batchSupported === true && primary.url ? primary : undefined;
}

export function markSelectedRpcBatchUnsupported(chainId: number): void {
  const endpoints = selectedEndpoints.get(chainId);
  if (!endpoints?.length) return;
  const [primary, ...rest] = endpoints;
  selectedEndpoints.set(chainId, [{ ...primary, batchSupported: false }, ...rest]);
}

export function clearRpcSelectionForTests(): void {
  selectionPromises.clear();
  selectedEndpoints.clear();
}
