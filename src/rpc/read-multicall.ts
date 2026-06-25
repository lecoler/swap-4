import { decodeFunctionResult, encodeFunctionData, type Hex } from 'viem';
import { getChain } from '../config/chains';
import { createPublicReadClient } from './public-read-client';

const MULTICALL3_READ_ABI = [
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

interface ReadMulticallClient {
  call(input: { to: `0x${string}`; data: Hex }): Promise<{ data?: Hex }>;
}

interface PendingReadCall {
  item: ReadMulticallItem;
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

export async function readMulticall(input: {
  chainId: number;
  calls: readonly ReadMulticallItem[];
  client?: ReadMulticallClient;
}): Promise<ReadMulticallResult[]> {
  if (!input.calls.length) return [];
  const multicall3 = getChain(input.chainId).multicall3Address;
  if (!multicall3) throw new Error(`Multicall3 is not configured for chain ${input.chainId}`);
  const data = encodeFunctionData({
    abi: MULTICALL3_READ_ABI,
    functionName: 'aggregate3',
    args: [input.calls.map((call) => ({
      target: call.target,
      allowFailure: call.allowFailure,
      callData: call.callData,
    }))],
  });

  const response = await (input.client ?? createPublicReadClient(input.chainId)).call({ to: multicall3, data });
  if (!response.data || response.data === '0x') return [];
  return decodeFunctionResult({
    abi: MULTICALL3_READ_ABI,
    functionName: 'aggregate3',
    data: response.data,
  }) as ReadMulticallResult[];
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
    queue.calls.push({
      item: {
        target: input.target,
        allowFailure: input.allowFailure ?? false,
        callData: input.callData,
      },
      resolve,
      reject,
    });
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
  } catch (error) {
    pending.forEach((call) => call.reject(error));
  }
}

export function clearReadMulticallQueueForTests(): void {
  for (const queue of queues.values()) {
    if (queue.timer !== undefined) globalThis.clearTimeout(queue.timer);
  }
  queues.clear();
}
