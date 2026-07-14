import { decodeErrorResult, type Hex } from 'viem';
import { readDirectCall, readMulticall, type ReadMulticallClient } from './read-multicall';

const STANDARD_REVERT_ABI = [
  {
    type: 'error',
    name: 'Error',
    inputs: [{ name: 'message', type: 'string' }],
  },
  {
    type: 'error',
    name: 'Panic',
    inputs: [{ name: 'code', type: 'uint256' }],
  },
] as const;

export interface AggregateReadItem<T> {
  id: string;
  target: `0x${string}`;
  callData: Hex;
  allowFailure: boolean;
  decode: (returnData: Hex) => T;
}

export interface AggregateReadPlan {
  items: AggregateReadItem<unknown>[];
}

export interface AggregateReadItemResult<T = unknown> {
  success: boolean;
  returnData: Hex;
  value?: T;
  error?: unknown;
}

export interface AggregateReadResult {
  items: Record<string, AggregateReadItemResult>;
  values: Record<string, unknown>;
}

type ReadMulticallFn = typeof readMulticall;

function describeRevertData(returnData: Hex): string | undefined {
  if (returnData === '0x') return undefined;
  try {
    const decoded = decodeErrorResult({ abi: STANDARD_REVERT_ABI, data: returnData });
    if (decoded.errorName === 'Error') return String(decoded.args?.[0] ?? 'execution reverted');
    if (decoded.errorName === 'Panic') {
      const code = decoded.args?.[0];
      return `panic ${typeof code === 'bigint' ? `0x${code.toString(16)}` : String(code)}`;
    }
  } catch {
    // 自定义 error 无法由通用 ABI 解码，原始 returnData 仍保留在 AggregateReadItemError 上。
  }
  return undefined;
}

export class AggregateReadItemError extends Error {
  readonly itemId: string;
  readonly target: `0x${string}`;
  readonly returnData: Hex;

  constructor(input: { itemId: string; target: `0x${string}`; returnData: Hex }) {
    const reason = describeRevertData(input.returnData);
    super(`Multicall3 item reverted: ${input.itemId}${reason ? `: ${reason}` : ''}`);
    this.name = 'AggregateReadItemError';
    this.itemId = input.itemId;
    this.target = input.target;
    this.returnData = input.returnData;
  }
}

function assertUniqueIds(items: readonly AggregateReadItem<unknown>[]): void {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) throw new Error(`Duplicate aggregate read item id: ${item.id}`);
    seen.add(item.id);
  }
}

export async function executeAggregateReadPlan(input: {
  chainId: number;
  plan: AggregateReadPlan;
  source: string;
  client?: ReadMulticallClient;
  read?: ReadMulticallFn;
}): Promise<AggregateReadResult> {
  assertUniqueIds(input.plan.items);
  if (!input.plan.items.length) return { items: {}, values: {} };

  const read = input.read ?? readMulticall;
  const calls = input.plan.items.map((item) => ({
    target: item.target,
    callData: item.callData,
    allowFailure: item.allowFailure,
  }));
  // 单 item 直接 eth_call，避免无收益的 aggregate3 编解码与额外 EVM 调用层；
  // 两个独立 plan 仍可由 HTTP transport 合成 JSON-RPC Batch。
  const rawResults = !input.read && calls.length === 1
    ? [await readDirectCall({
        chainId: input.chainId,
        client: input.client,
        logContext: { source: input.source },
        call: calls[0],
      })]
    : await read({
        chainId: input.chainId,
        client: input.client,
        logContext: { source: input.source },
        calls,
      });

  const items: Record<string, AggregateReadItemResult> = {};
  const values: Record<string, unknown> = {};

  input.plan.items.forEach((item, index) => {
    const raw = rawResults[index];
    if (!raw) throw new Error(`Multicall3 returned fewer results than requested for item ${item.id}`);
    if (!raw.success) {
      if (!item.allowFailure) {
        throw new AggregateReadItemError({
          itemId: item.id,
          target: item.target,
          returnData: raw.returnData,
        });
      }
      items[item.id] = { success: false, returnData: raw.returnData };
      return;
    }
    try {
      const value = item.decode(raw.returnData);
      items[item.id] = { success: true, returnData: raw.returnData, value };
      values[item.id] = value;
    } catch (error) {
      if (!item.allowFailure) throw error;
      items[item.id] = { success: false, returnData: raw.returnData, error };
    }
  });

  return { items, values };
}
