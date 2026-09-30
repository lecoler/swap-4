import { logDevEvent } from '../../../../shared/debug/dev-event-log';
import { getChain } from '../../config/chains';
import { getRpcProbeIntervalMs } from '../../config/node';
import {
  applyRpcProbeSummaries,
  clearRpcHealthForTests,
  getRpcEndpointHealth,
  markRpcEndpointFailure,
  markRpcEndpointSuccess,
  markActiveRpcEndpoint,
  orderRpcEndpoints,
  type RpcFailureType,
} from './rpc-health-store';
import type { RpcEndpointConfig } from './rpc-config';
import { getConfiguredRpcEndpoints } from './rpc-config';

export interface RuntimeRpcEndpoint extends RpcEndpointConfig {
  disabled?: boolean;
}

export interface RpcProbeSample {
  ok: boolean;
  latencyMs: number;
  blockNumber?: bigint;
  observedAtMs?: number;
  error?: string;
  failureType?: RpcFailureType;
  retryAfterMs?: number;
}

export interface RpcProbeResult {
  endpoint: RuntimeRpcEndpoint;
  ok: boolean;
  successCount: number;
  samples: RpcProbeSample[];
  medianRttMs?: number;
  jitterMs?: number;
  latestBlockNumber?: bigint;
  latestBlockObservedAtMs?: number;
  headLag?: number;
  headLagTolerance?: number;
  error?: string;
}

interface ProbeOptions {
  sampleCount?: number;
  intervalMs?: number;
  timeoutMs?: number;
}

const PROBE_SAMPLE_COUNT = 4;
const PROBE_TIMEOUT_MS = 1_200;
const RPC_BLOCK_PROPAGATION_GRACE_MS = 300;
const MIN_HEAD_LAG_TOLERANCE = 1;
const MAX_HEAD_LAG_TOLERANCE = 5;
const selectionPromises = new Map<number, Promise<RuntimeRpcEndpoint[]>>();
const quickSelectionPromises = new Map<number, Promise<RuntimeRpcEndpoint[]>>();
const refreshSelectionPromises = new Map<number, Promise<RuntimeRpcEndpoint[]>>();
const selectedEndpoints = new Map<number, RuntimeRpcEndpoint[]>();
const batchUnsupportedEndpointIds = new Set<string>();
const recoveryTimers = new Map<string, ReturnType<typeof globalThis.setTimeout>>();

function serializeEndpoint(endpoint: RuntimeRpcEndpoint) {
  return {
    id: endpoint.id,
    chainId: endpoint.chainId,
    kind: endpoint.kind,
    source: endpoint.source,
    label: endpoint.label,
    disabled: endpoint.disabled,
    batchSupported: endpoint.batchSupported,
  };
}

function now(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

function wait(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => globalThis.setTimeout(resolve, ms));
}

function parseBlockNumber(value: unknown): bigint | undefined {
  if (typeof value !== 'string' || !/^0x[0-9a-f]+$/i.test(value)) return undefined;
  try {
    return BigInt(value);
  } catch {
    return undefined;
  }
}

function median(values: readonly number[]): number | undefined {
  if (!values.length) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2 : sorted[middle];
}

function summarizeProbe(endpoint: RuntimeRpcEndpoint, samples: RpcProbeSample[]): RpcProbeResult {
  const successful = samples.filter((sample) => sample.ok);
  const latencies = successful.map((sample) => sample.latencyMs);
  let latestBlockNumber: bigint | undefined;
  let latestBlockObservedAtMs: number | undefined;
  for (const sample of successful) {
    if (sample.blockNumber === undefined) continue;
    const isHigherBlock = latestBlockNumber === undefined || sample.blockNumber > latestBlockNumber;
    const isLaterObservation = sample.blockNumber === latestBlockNumber
      && (sample.observedAtMs ?? Number.NEGATIVE_INFINITY) > (latestBlockObservedAtMs ?? Number.NEGATIVE_INFINITY);
    if (isHigherBlock || isLaterObservation) {
      latestBlockNumber = sample.blockNumber;
      latestBlockObservedAtMs = sample.observedAtMs;
    }
  }
  return {
    endpoint,
    ok: successful.length > 0,
    successCount: successful.length,
    samples,
    medianRttMs: median(latencies),
    jitterMs: latencies.length ? Math.max(...latencies) - Math.min(...latencies) : undefined,
    latestBlockNumber,
    latestBlockObservedAtMs,
    error: successful.length ? undefined : samples[samples.length - 1]?.error,
  };
}

async function probeHttpSample(endpoint: RuntimeRpcEndpoint, timeoutMs: number, requestId: number): Promise<RpcProbeSample> {
  const startedAt = now();
  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(endpoint.url as string, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: requestId, method: 'eth_blockNumber', params: [] }),
      signal: controller.signal,
    });
    if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), {
      status: response.status, headers: response.headers,
    });
    const payload = await response.json() as { id?: unknown; result?: unknown; error?: unknown };
    if (payload.id !== requestId || payload.error !== undefined) throw new Error('Invalid eth_blockNumber response');
    const blockNumber = parseBlockNumber(payload.result);
    if (blockNumber === undefined) throw new Error('Invalid eth_blockNumber result');
    const observedAtMs = now();
    return { ok: true, latencyMs: observedAtMs - startedAt, blockNumber, observedAtMs };
  } catch (error) {
    const failureType = classifyFailure(error);
    return {
      ok: false, latencyMs: now() - startedAt,
      error: error instanceof Error ? error.message : String(error),
      failureType: failureType === 'response' ? undefined : failureType,
      retryAfterMs: failureType === 'rate-limit' ? retryAfterMs(error) : undefined,
    };
  } finally {
    globalThis.clearTimeout(timeout);
  }
}

async function probeHttp(endpoint: RuntimeRpcEndpoint, options: Required<ProbeOptions>): Promise<RpcProbeResult> {
  const samples: RpcProbeSample[] = [];
  for (let index = 0; index < options.sampleCount; index += 1) {
    const startedAt = now();
    samples.push(await probeHttpSample(endpoint, options.timeoutMs, index + 1));
    if (index < options.sampleCount - 1) await wait(Math.max(0, options.intervalMs - (now() - startedAt)));
  }
  return summarizeProbe(endpoint, samples);
}

async function probeWss(endpoint: RuntimeRpcEndpoint, options: Required<ProbeOptions>): Promise<RpcProbeResult> {
  if (typeof WebSocket === 'undefined') {
    return summarizeProbe(endpoint, [{ ok: false, latencyMs: 0, error: 'WebSocket unavailable' }]);
  }
  return await new Promise((resolve) => {
    const socket = new WebSocket(endpoint.url as string);
    let completed = false;
    let pending: { id: number; startedAt: number; resolve: (sample: RpcProbeSample) => void } | undefined;

    const cleanup = (): void => {
      if (connectionTimeout !== undefined) globalThis.clearTimeout(connectionTimeout);
      socket.onopen = null;
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
    };
    const finish = (samples: RpcProbeSample[]): void => {
      if (completed) return;
      completed = true;
      cleanup();
      if (socket.readyState === WebSocket.OPEN) socket.close(1000, 'probe complete');
      resolve(summarizeProbe(endpoint, samples));
    };
    const requestSample = (id: number): Promise<RpcProbeSample> => new Promise((sampleResolve) => {
      const startedAt = now();
      pending = { id, startedAt, resolve: sampleResolve };
      const timeout = globalThis.setTimeout(() => {
        if (pending?.id !== id) return;
        pending = undefined;
        sampleResolve({ ok: false, latencyMs: now() - startedAt, error: 'WebSocket request timeout' });
      }, options.timeoutMs);
      pending.resolve = (sample) => {
        globalThis.clearTimeout(timeout);
        sampleResolve(sample);
      };
      try {
        socket.send(JSON.stringify({ jsonrpc: '2.0', id, method: 'eth_blockNumber', params: [] }));
      } catch (error) {
        globalThis.clearTimeout(timeout);
        pending = undefined;
        sampleResolve({ ok: false, latencyMs: now() - startedAt, error: error instanceof Error ? error.message : String(error) });
      }
    });

    socket.onmessage = (event) => {
      try {
        const payload = JSON.parse(String(event.data)) as { id?: unknown; result?: unknown; error?: unknown };
        if (!pending || payload.id !== pending.id) return;
        const current = pending;
        pending = undefined;
        const blockNumber = payload.error === undefined ? parseBlockNumber(payload.result) : undefined;
        const observedAtMs = now();
        current.resolve(blockNumber === undefined
          ? { ok: false, latencyMs: observedAtMs - current.startedAt, error: 'Invalid eth_blockNumber response' }
          : { ok: true, latencyMs: observedAtMs - current.startedAt, blockNumber, observedAtMs });
      } catch (error) {
        if (!pending) return;
        const current = pending;
        pending = undefined;
        current.resolve({ ok: false, latencyMs: now() - current.startedAt, error: error instanceof Error ? error.message : String(error) });
      }
    };
    socket.onopen = () => {
      if (connectionTimeout !== undefined) globalThis.clearTimeout(connectionTimeout);
      void (async () => {
        const samples: RpcProbeSample[] = [];
        for (let index = 0; index < options.sampleCount; index += 1) {
          const startedAt = now();
          samples.push(await requestSample(index + 1));
          if (index < options.sampleCount - 1) await wait(Math.max(0, options.intervalMs - (now() - startedAt)));
        }
        finish(samples);
      })();
    };
    socket.onerror = () => finish([{ ok: false, latencyMs: 0, error: 'WebSocket probe failed' }]);
    socket.onclose = (event) => {
      if (!completed) finish([{ ok: false, latencyMs: 0, error: `WebSocket probe closed (code ${event.code})` }]);
    };
    const connectionTimeout = globalThis.setTimeout(() => finish([{ ok: false, latencyMs: 0, error: 'WebSocket connect timeout' }]), options.timeoutMs);
  });
}

export async function probeRpcEndpoint(endpoint: RuntimeRpcEndpoint, options: ProbeOptions = {}): Promise<RpcProbeResult> {
  const resolvedOptions: Required<ProbeOptions> = {
    sampleCount: options.sampleCount ?? PROBE_SAMPLE_COUNT,
    intervalMs: options.intervalMs ?? getRpcProbeIntervalMs(endpoint.chainId),
    timeoutMs: options.timeoutMs ?? PROBE_TIMEOUT_MS,
  };
  return endpoint.kind === 'wss' ? probeWss(endpoint, resolvedOptions) : probeHttp(endpoint, resolvedOptions);
}

export function calculateRpcHeadLagTolerance(
  results: readonly Pick<RpcProbeResult, 'latestBlockObservedAtMs'>[],
  expectedBlockTimeMs: number,
): number {
  const observations = results.flatMap((result) => (
    result.latestBlockObservedAtMs === undefined ? [] : [result.latestBlockObservedAtMs]
  ));
  const observationSkewMs = observations.length > 1 ? Math.max(...observations) - Math.min(...observations) : 0;
  const blockTimeMs = Math.max(1, expectedBlockTimeMs);
  const calculated = Math.ceil((observationSkewMs + RPC_BLOCK_PROPAGATION_GRACE_MS) / blockTimeMs);
  return Math.min(MAX_HEAD_LAG_TOLERANCE, Math.max(MIN_HEAD_LAG_TOLERANCE, calculated));
}

function applyHeadLag(chainId: number, results: RpcProbeResult[]): RpcProbeResult[] {
  const blocks = results.flatMap((result) => result.latestBlockNumber === undefined ? [] : [result.latestBlockNumber]);
  const highest = blocks.length ? blocks.reduce((current, block) => block > current ? block : current) : undefined;
  const headLagTolerance = calculateRpcHeadLagTolerance(results, getChain(chainId).expectedBlockTimeMs);
  return results.map((result) => ({
    ...result,
    headLag: highest === undefined || result.latestBlockNumber === undefined
      ? undefined
      : Number(highest - result.latestBlockNumber),
    headLagTolerance,
  }));
}

function syncHealth(chainId: number, results: RpcProbeResult[]): RuntimeRpcEndpoint[] {
  const withHeadLag = applyHeadLag(chainId, results);
  applyRpcProbeSummaries(chainId, withHeadLag.map((result) => ({
    endpointId: result.endpoint.id,
    successCount: result.successCount,
    medianRttMs: result.medianRttMs,
    jitterMs: result.jitterMs,
    latestBlockNumber: result.latestBlockNumber,
    headLag: result.headLag,
    headLagTolerance: result.headLagTolerance,
  })), false);
  return orderRpcEndpoints(withHeadLag.map((result) => result.endpoint));
}

function logRpcSelection(chainId: number, results: RpcProbeResult[], selected: RuntimeRpcEndpoint[], durationMs: number): void {
  if (!__DEV_EVENT_LOG__) return;
  logDevEvent('rpc-selection', 'probe:completed', () => ({
    chainId,
    durationMs: Math.round(durationMs),
    results: results.map((result) => ({
      endpoint: serializeEndpoint(result.endpoint),
      successCount: result.successCount,
      medianRttMs: result.medianRttMs === undefined ? undefined : Math.round(result.medianRttMs),
      jitterMs: result.jitterMs === undefined ? undefined : Math.round(result.jitterMs),
      latestBlockNumber: result.latestBlockNumber?.toString(),
      headLag: result.headLag,
      headLagTolerance: result.headLagTolerance,
      samples: result.samples.map((sample) => ({
        ok: sample.ok,
        latencyMs: Math.round(sample.latencyMs),
        blockNumber: sample.blockNumber?.toString(),
        error: sample.error,
      })),
    })),
    selected: selected.map(serializeEndpoint),
  }));
}

function runRpcSelection(
  input: { chainId: number },
  options: ProbeOptions & { candidateLimit?: number },
): Promise<RuntimeRpcEndpoint[]> {
  const startedAt = now();
  const allCandidates = orderRpcEndpoints(getConfiguredRpcEndpoints(input.chainId));
  const availableCandidates = allCandidates.filter(isRpcEndpointAvailable);
  const candidates = options.candidateLimit === undefined
    ? availableCandidates
    : availableCandidates.slice(0, options.candidateLimit);
  selectedEndpoints.set(input.chainId, allCandidates);
  const partialResults: RpcProbeResult[] = [];
  const tasks = candidates.map(async (endpoint) => {
    const probeStartedAt = Date.now();
    const result = await probeRpcEndpoint(endpoint, options);
    const health = getRpcEndpointHealth(endpoint.chainId, endpoint.id);
    // Availability is applied once per completed probe, never replayed with partial rankings.
    if (result.ok && (health?.lastFailureAt ?? 0) <= probeStartedAt) {
      clearRecovery(endpoint);
      markRpcEndpointSuccess(endpoint.chainId, endpoint.id);
    }
    if (!result.ok && (options.sampleCount ?? PROBE_SAMPLE_COUNT) > 1
      && health?.cooldownUntil === undefined && (health?.lastSuccessAt ?? 0) <= probeStartedAt) {
      const limited = result.samples.find((sample) => sample.failureType === 'rate-limit');
      scheduleRecovery(endpoint, markRpcEndpointFailure({ chainId: endpoint.chainId, endpointId: endpoint.id,
        type: limited ? 'rate-limit' : 'unavailable', retryAfterMs: limited?.retryAfterMs }));
    }
    partialResults.push(result);
    syncHealth(input.chainId, partialResults);
    selectedEndpoints.set(input.chainId, orderRpcEndpoints(allCandidates));
    return result;
  });
  const promise = Promise.all(tasks).then((results) => {
    const withHeadLag = applyHeadLag(input.chainId, results);
    syncHealth(input.chainId, withHeadLag);
    const selected = orderRpcEndpoints(allCandidates);
    selectedEndpoints.set(input.chainId, selected);
    logRpcSelection(input.chainId, withHeadLag, selected, now() - startedAt);
    return selected;
  });
  return promise;
}

export function startQuickRpcSelection(input: { chainId: number }): Promise<RuntimeRpcEndpoint[]> {
  const fullSelection = selectionPromises.get(input.chainId);
  if (fullSelection) return fullSelection;
  const existing = quickSelectionPromises.get(input.chainId);
  if (existing) return existing;
  const promise = runRpcSelection(input, {
    sampleCount: 1,
    intervalMs: 0,
    timeoutMs: 800,
    candidateLimit: 2,
  });
  quickSelectionPromises.set(input.chainId, promise);
  return promise;
}

export function startRpcSelection(input: { chainId: number }): Promise<RuntimeRpcEndpoint[]> {
  const existing = selectionPromises.get(input.chainId);
  if (existing) return existing;
  const quickSelection = quickSelectionPromises.get(input.chainId);
  const promise = Promise.resolve(quickSelection)
    .catch(() => undefined)
    .then(() => runRpcSelection(input, {}));
  selectionPromises.set(input.chainId, promise);
  return promise;
}

export function refreshRpcSelection(input: { chainId: number }): Promise<RuntimeRpcEndpoint[]> {
  const existing = refreshSelectionPromises.get(input.chainId);
  if (existing) return existing;
  quickSelectionPromises.delete(input.chainId);
  selectionPromises.delete(input.chainId);
  const quickSelection = startQuickRpcSelection(input);
  const promise = quickSelection
    .catch(() => undefined)
    .then(() => runRpcSelection(input, {}));
  selectionPromises.set(input.chainId, promise);
  refreshSelectionPromises.set(input.chainId, promise);
  const cleanup = () => {
    if (refreshSelectionPromises.get(input.chainId) === promise) {
      refreshSelectionPromises.delete(input.chainId);
    }
  };
  void promise.then(cleanup, cleanup);
  return promise;
}

function endpointWithBatchOverride(endpoint: RuntimeRpcEndpoint): RuntimeRpcEndpoint {
  return batchUnsupportedEndpointIds.has(endpoint.id) ? { ...endpoint, batchSupported: false } : endpoint;
}

export function getSelectedRpcEndpoints(chainId: number): RuntimeRpcEndpoint[] {
  const base = selectedEndpoints.get(chainId) ?? getConfiguredRpcEndpoints(chainId);
  return orderRpcEndpoints(base.map(endpointWithBatchOverride));
}

export function isRpcEndpointAvailable(endpoint: RuntimeRpcEndpoint): boolean {
  if (endpoint.disabled || !endpoint.url) return false;
  const cooldownUntil = getRpcEndpointHealth(endpoint.chainId, endpoint.id)?.cooldownUntil;
  if (cooldownUntil === undefined) return true;
  // 包括从 sessionStorage 恢复的冷却：业务读取只能唤醒一次探测，不能绕过冷却。
  scheduleRecovery(endpoint, cooldownUntil);
  return false;
}

export function getAvailableRpcEndpoints(chainId: number): RuntimeRpcEndpoint[] {
  return getSelectedRpcEndpoints(chainId).filter(isRpcEndpointAvailable);
}

export function createRpcUnavailableError(chainId: number): Error {
  return new Error(`RPC temporarily unavailable on chain ${chainId}; waiting for recovery.`);
}

export function getSelectedRpcBatchEndpoint(chainId: number): RuntimeRpcEndpoint | undefined {
  return getAvailableRpcEndpoints(chainId).find((endpoint) => (
    endpoint.kind === 'http'
    && endpoint.batchSupported === true
    && endpoint.url
  ));
}

export function markSelectedRpcBatchUnsupported(chainId: number): void {
  const endpoint = getSelectedRpcBatchEndpoint(chainId);
  if (endpoint) batchUnsupportedEndpointIds.add(endpoint.id);
}

function classifyFailure(error: unknown, depth = 0): RpcFailureType | 'response' | undefined {
  if (depth > 8) return undefined;
  if (!error || typeof error !== 'object') return 'network';
  const value = error as { name?: unknown; message?: unknown; status?: unknown; code?: unknown; cause?: unknown };
  if (value.name === 'TimeoutError') return 'timeout';
  if (value.name === 'AbortError') return undefined;
  if (value.status === 429 || value.code === 429 || value.code === -32005) return 'rate-limit';
  if (typeof value.status === 'number' && value.status >= 400) return 'network';
  // viem 会把 RpcRequestError 包装成 InvalidInputRpcError 等；不能把已识别的响应改判为网络失败。
  if (value.cause) return classifyFailure(value.cause, depth + 1);
  // Only explicit infrastructure failures are unhealthy; contract errors remain valid responses.
  if ((value.code === undefined || value.code === -32000 || value.code === -32603) && typeof value.message === 'string'
    && /^(?:rpc error:\s*)?(?:service unavailable|upstream unavailable|no healthy upstream|gateway timeout|upstream request timeout)[.!]?$/i.test(value.message.trim())) return 'unavailable';
  if (value.name === 'RpcRequestError' || typeof value.code === 'number') return 'response';
  if (typeof value.message === 'string' && /timeout|timed out/i.test(value.message)) return 'timeout';
  return 'network';
}

function retryAfterMs(error: unknown, depth = 0): number | undefined {
  if (!error || typeof error !== 'object' || depth > 8) return undefined;
  const value = error as { headers?: Headers; cause?: unknown };
  const header = value.headers?.get?.('retry-after');
  if (header != null) {
    const seconds = Number(header);
    if (Number.isFinite(seconds)) return Math.max(1_000, seconds * 1_000);
    const date = Date.parse(header);
    if (Number.isFinite(date)) return Math.max(1_000, date - Date.now());
  }
  return retryAfterMs(value.cause, depth + 1);
}

function recoveryKey(chainId: number, endpointId: string): string {
  return `${chainId}:${endpointId}`;
}

function scheduleRecovery(endpoint: RuntimeRpcEndpoint, cooldownUntil: number | undefined): void {
  if (cooldownUntil === undefined) return;
  const key = recoveryKey(endpoint.chainId, endpoint.id);
  if (recoveryTimers.has(key)) return;
  const timer = globalThis.setTimeout(() => {
    const currentCooldown = getRpcEndpointHealth(endpoint.chainId, endpoint.id)?.cooldownUntil;
    if (currentCooldown === undefined || currentCooldown > Date.now()) {
      recoveryTimers.delete(key);
      scheduleRecovery(endpoint, currentCooldown);
      return;
    }
    // 探测未完成时也保留记录，防止周期任务在此窗口重复发起探测。
    const finishRecovery = (result?: RpcProbeResult) => {
      if (recoveryTimers.get(key) !== timer) return;
      recoveryTimers.delete(key);
      if (getRpcEndpointHealth(endpoint.chainId, endpoint.id)?.cooldownUntil === undefined) return;
      if (result && result.successCount > 0) {
        markRpcEndpointSuccess(endpoint.chainId, endpoint.id);
      } else {
        scheduleRecovery(endpoint, markRpcEndpointFailure({
          chainId: endpoint.chainId, endpointId: endpoint.id,
          type: result?.samples[0]?.failureType ?? 'unavailable',
          retryAfterMs: result?.samples[0]?.retryAfterMs,
        }));
      }
    };
    void probeRpcEndpoint(endpoint, { sampleCount: 1, intervalMs: 0 }).then(finishRecovery, () => finishRecovery());
  }, Math.max(0, cooldownUntil - Date.now()));
  recoveryTimers.set(key, timer);
}

function clearRecovery(endpoint: RuntimeRpcEndpoint): void {
  const key = recoveryKey(endpoint.chainId, endpoint.id);
  const timer = recoveryTimers.get(key);
  if (timer !== undefined) globalThis.clearTimeout(timer);
  recoveryTimers.delete(key);
}

export function reportRpcEndpointError(endpoint: RuntimeRpcEndpoint, error: unknown): void {
  const type = classifyFailure(error);
  if (!type) return;
  if (type === 'response') {
    clearRecovery(endpoint);
    markRpcEndpointSuccess(endpoint.chainId, endpoint.id);
    return;
  }
  const currentCooldown = getRpcEndpointHealth(endpoint.chainId, endpoint.id)?.cooldownUntil;
  if (currentCooldown !== undefined) {
    // 已发出的并发请求可能迟到失败；不要重复计数或推迟既定恢复时间。
    const explicitRetryAfter = type === 'rate-limit' ? retryAfterMs(error) : undefined;
    if (explicitRetryAfter !== undefined && Date.now() + explicitRetryAfter > currentCooldown) {
      // 服务端显式要求更长的等待仍需遵守；定时器到期会读取更新后的截止时间。
      markRpcEndpointFailure({
        chainId: endpoint.chainId, endpointId: endpoint.id, type,
        retryAfterMs: explicitRetryAfter,
      });
    }
    scheduleRecovery(endpoint, currentCooldown);
    return;
  }
  const cooldownUntil = markRpcEndpointFailure({
    chainId: endpoint.chainId, endpointId: endpoint.id, type,
    retryAfterMs: type === 'rate-limit' ? retryAfterMs(error) : undefined,
  });
  scheduleRecovery(endpoint, cooldownUntil);
}

export function reportRpcEndpointSuccess(endpoint: RuntimeRpcEndpoint): void {
  clearRecovery(endpoint);
  markRpcEndpointSuccess(endpoint.chainId, endpoint.id);
  markActiveRpcEndpoint(endpoint.chainId, endpoint.id);
}

export function clearRpcSelectionForTests(): void {
  selectionPromises.clear();
  quickSelectionPromises.clear();
  refreshSelectionPromises.clear();
  selectedEndpoints.clear();
  batchUnsupportedEndpointIds.clear();
  for (const timer of recoveryTimers.values()) globalThis.clearTimeout(timer);
  recoveryTimers.clear();
  clearRpcHealthForTests();
}

export function setSelectedRpcEndpointsForTests(chainId: number, endpoints: RuntimeRpcEndpoint[]): void {
  selectedEndpoints.set(chainId, endpoints);
}
