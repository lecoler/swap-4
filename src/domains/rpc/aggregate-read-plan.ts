import type { Hex } from 'viem';
import { readMulticall, type ReadMulticallClient, type ReadMulticallResult } from './read-multicall';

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
  const rawResults = await read({
    chainId: input.chainId,
    client: input.client,
    logContext: { source: input.source },
    calls: input.plan.items.map((item) => ({
      target: item.target,
      callData: item.callData,
      allowFailure: item.allowFailure,
    })),
  });

  const items: Record<string, AggregateReadItemResult> = {};
  const values: Record<string, unknown> = {};

  input.plan.items.forEach((item, index) => {
    const raw = rawResults[index];
    if (!raw) throw new Error(`Multicall3 returned fewer results than requested for item ${item.id}`);
    if (!raw.success) {
      if (!item.allowFailure) throw new Error(`Multicall3 item reverted: ${item.id}`);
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
