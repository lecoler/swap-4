import { decodeFunctionResult, encodeFunctionData, type Hex } from 'viem';
import { getChain } from '../../config/chains';
import { logDevEvent } from '../../../../shared/debug/dev-event-log';
import { createPublicReadClient } from './public-read-client';

export const MULTICALL3_READ_ABI = [
  {
    type: 'function',
    name: 'aggregate3',
    stateMutability: 'payable',
    inputs: [
      {
        name: 'calls',
        type: 'tuple[]',
        components: [
          { name: 'target', type: 'address' },
          { name: 'allowFailure', type: 'bool' },
          { name: 'callData', type: 'bytes' },
        ],
      },
    ],
    outputs: [
      {
        name: 'returnData',
        type: 'tuple[]',
        components: [
          { name: 'success', type: 'bool' },
          { name: 'returnData', type: 'bytes' },
        ],
      },
    ],
  },
] as const;

export interface ReadMulticallItem {
  target: `0x${string}`;
  allowFailure: boolean;
  callData: Hex;
}

export interface ReadMulticallResult {
  success: boolean;
  returnData: Hex;
}

export interface ReadMulticallClient {
  call(input: {
    to: `0x${string}`;
    data: Hex;
    account?: `0x${string}`;
    value?: bigint;
    gas?: bigint;
    batch?: boolean;
  }): Promise<{ data?: Hex }>;
}

export interface ReadMulticallLogContext {
  source?: string;
}

function extractRevertData(error: unknown): Hex | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const maybe = error as { data?: unknown; cause?: unknown };
  if (typeof maybe.data === 'string' && maybe.data.startsWith('0x')) return maybe.data as Hex;
  if (maybe.data && typeof maybe.data === 'object') {
    const nested = maybe.data as { data?: unknown };
    if (typeof nested.data === 'string' && nested.data.startsWith('0x')) return nested.data as Hex;
  }
  return extractRevertData(maybe.cause);
}

interface PendingReadCall {
  item: ReadMulticallItem;
  enqueuedAt: number;
  resolve: (result: ReadMulticallResult) => void;
  reject: (error: unknown) => void;
}

interface ReadQueue {
  calls: PendingReadCall[];
  client?: ReadMulticallClient;
  timer: ReturnType<typeof globalThis.setTimeout> | undefined;
}

const queues = new Map<number, ReadQueue>();
const READ_MULTICALL_BATCH_WINDOW_MS = 16;

function now(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

function byteLength(hex: Hex): number {
  return hex === '0x' ? 0 : Math.max(0, (hex.length - 2) / 2);
}

export async function readMulticall(input: {
  chainId: number;
  calls: readonly ReadMulticallItem[];
  client?: ReadMulticallClient;
  logContext?: ReadMulticallLogContext;
}): Promise<ReadMulticallResult[]> {
  if (!input.calls.length) return [];
  const multicall3 = getChain(input.chainId).multicall3Address;
  if (!multicall3) throw new Error(`Multicall3 is not configured for chain ${input.chainId}`);
  const startedAt = now();
  if (__DEV_EVENT_LOG__ && input.logContext) {
    logDevEvent('multicall', 'aggregate3:start', () => ({
      chainId: input.chainId,
      multicall3,
      source: input.logContext?.source,
      itemCount: input.calls.length,
      items: input.calls.map((call, index) => ({
        index,
        target: call.target,
        allowFailure: call.allowFailure,
        callDataBytes: byteLength(call.callData),
      })),
    }));
  }
  const data = encodeFunctionData({
    abi: MULTICALL3_READ_ABI,
    functionName: 'aggregate3',
    args: [input.calls.map((call) => ({
      target: call.target,
      // 始终让 aggregate3 返回每个只读子调用的 success/returnData；
      // 调用方仍按原始 allowFailure 在应用层决定是否拒绝，避免合约层抹掉真实 revert data。
      allowFailure: true,
      callData: call.callData,
    }))],
  });

  try {
    const response = await (input.client ?? createPublicReadClient(input.chainId)).call({ to: multicall3, data });
    const results = !response.data || response.data === '0x'
      ? []
      : decodeFunctionResult({
          abi: MULTICALL3_READ_ABI,
          functionName: 'aggregate3',
          data: response.data,
        }) as ReadMulticallResult[];
    if (__DEV_EVENT_LOG__ && input.logContext) {
      logDevEvent('multicall', 'aggregate3:end', () => ({
        chainId: input.chainId,
        multicall3,
        source: input.logContext?.source,
        itemCount: input.calls.length,
        successCount: results.filter((result) => result.success).length,
        failureCount: results.filter((result) => !result.success).length,
        durationMs: Math.round(now() - startedAt),
      }));
    }
    return results;
  } catch (error) {
    if (__DEV_EVENT_LOG__ && input.logContext) {
      logDevEvent('multicall', 'aggregate3:error', () => ({
        chainId: input.chainId,
        multicall3,
        source: input.logContext?.source,
        itemCount: input.calls.length,
        durationMs: Math.round(now() - startedAt),
        error: error instanceof Error ? error.message : String(error),
      }));
    }
    throw error;
  }
}

export async function readDirectCall(input: {
  chainId: number;
  call: ReadMulticallItem;
  client?: ReadMulticallClient;
  logContext?: ReadMulticallLogContext;
}): Promise<ReadMulticallResult> {
  const startedAt = now();
  try {
    const response = await (input.client ?? createPublicReadClient(input.chainId)).call({
      to: input.call.target,
      data: input.call.callData,
      // 该分支已经明确选择单项直连；否则 createPublicReadClient 的 viem
      // multicall batching 会再次把它包装成 single-item aggregate3。
      batch: false,
    });
    const result = { success: true, returnData: response.data ?? '0x' } as const;
    if (__DEV_EVENT_LOG__ && input.logContext) {
      logDevEvent('multicall', 'direct:end', () => ({
        chainId: input.chainId,
        source: input.logContext?.source,
        target: input.call.target,
        callDataBytes: byteLength(input.call.callData),
        durationMs: Math.round(now() - startedAt),
      }));
    }
    return result;
  } catch (error) {
    const returnData = extractRevertData(error);
    if (__DEV_EVENT_LOG__ && input.logContext) {
      logDevEvent('multicall', 'direct:error', () => ({
        chainId: input.chainId,
        source: input.logContext?.source,
        target: input.call.target,
        callDataBytes: byteLength(input.call.callData),
        durationMs: Math.round(now() - startedAt),
        error: error instanceof Error ? error.message : String(error),
      }));
    }
    if (returnData) return { success: false, returnData };
    throw error;
  }
}

export function queueReadMulticall(input: {
  chainId: number;
  target: `0x${string}`;
  callData: Hex;
  allowFailure?: boolean;
  client?: ReadMulticallClient;
}): Promise<ReadMulticallResult> {
  const queue = queues.get(input.chainId) ?? { calls: [], timer: undefined };
  queues.set(input.chainId, queue);
  if (!queue.client && input.client) queue.client = input.client;

  const promise = new Promise<ReadMulticallResult>((resolve, reject) => {
    const item = {
      target: input.target,
      allowFailure: input.allowFailure ?? false,
      callData: input.callData,
    };
    queue.calls.push({
      item,
      enqueuedAt: now(),
      resolve,
      reject,
    });
    if (__DEV_EVENT_LOG__) {
      logDevEvent('multicall', 'aggregate3:queue:item', () => ({
        chainId: input.chainId,
        target: item.target,
        allowFailure: item.allowFailure,
        callDataBytes: byteLength(item.callData),
        queuedCount: queue.calls.length,
      }));
    }
  });

  if (queue.timer === undefined) {
    // 留出一个极短批处理窗口，收集同一刷新周期内因 async 路径相差几毫秒入队的 quote / price。
    queue.timer = globalThis.setTimeout(() => {
      queue.timer = undefined;
      void flushReadQueue(input.chainId, queue);
    }, READ_MULTICALL_BATCH_WINDOW_MS);
  }

  return promise;
}

async function flushReadQueue(chainId: number, queue: ReadQueue): Promise<void> {
  const pending = queue.calls.splice(0, queue.calls.length);
  if (!pending.length) return;
  const startedAt = now();
  const multicall3 = getChain(chainId).multicall3Address;
  if (__DEV_EVENT_LOG__) {
    logDevEvent('multicall', 'aggregate3:start', () => ({
      chainId,
      multicall3,
      itemCount: pending.length,
      items: pending.map((call, index) => ({
        index,
        target: call.item.target,
        allowFailure: call.item.allowFailure,
        callDataBytes: byteLength(call.item.callData),
      })),
      queueDelayMs: Math.round(startedAt - Math.min(...pending.map((call) => call.enqueuedAt))),
    }));
  }
  try {
    const results = await readMulticall({
      chainId,
      calls: pending.map((call) => call.item),
      client: queue.client,
    });
    pending.forEach((call, index) => {
      const result = results[index];
      if (!result) {
        call.reject(new Error('Multicall3 returned fewer results than requested'));
        return;
      }
      if (!result.success && !call.item.allowFailure) {
        call.reject(new Error('Multicall3 item reverted'));
        return;
      }
      call.resolve(result);
    });
    if (__DEV_EVENT_LOG__) {
      logDevEvent('multicall', 'aggregate3:end', () => ({
        chainId,
        multicall3,
        itemCount: pending.length,
        successCount: results.filter((result) => result.success).length,
        failureCount: results.filter((result) => !result.success).length,
        durationMs: Math.round(now() - startedAt),
      }));
    }
  } catch (error) {
    if (__DEV_EVENT_LOG__) {
      logDevEvent('multicall', 'aggregate3:error', () => ({
        chainId,
        multicall3,
        itemCount: pending.length,
        durationMs: Math.round(now() - startedAt),
        error: error instanceof Error ? error.message : String(error),
      }));
    }
    pending.forEach((call) => call.reject(error));
  }
}

export function clearReadMulticallQueueForTests(): void {
  for (const queue of queues.values()) {
    if (queue.timer !== undefined) globalThis.clearTimeout(queue.timer);
  }
  queues.clear();
}
