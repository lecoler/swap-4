import { describe, expect, it, vi } from 'vitest';
import { executeAggregateReadPlansSettled } from '../../src/ecosystems/evm/domains/rpc/aggregate-read-batch';
import type { AggregateReadPlan } from '../../src/ecosystems/evm/domains/rpc/aggregate-read-plan';

const emptyPlan: AggregateReadPlan = { items: [] };

describe('executeAggregateReadPlansSettled', () => {
  it('uses one batch client for independent aggregate plans', async () => {
    const batchClient = { call: vi.fn() };
    const execute = vi.fn(async ({ source }: { source: string; client?: unknown }) => ({ items: {}, values: { source } }));

    const results = await executeAggregateReadPlansSettled({
      chainId: 56,
      tasks: [
        { source: 'routefi:quote', plan: emptyPlan },
        { source: 'routefi:price', plan: emptyPlan },
      ],
    }, {
      createBatchClient: () => batchClient,
      execute,
    });

    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(execute).toHaveBeenCalledTimes(2);
    expect(execute.mock.calls.every(([input]) => input.client === batchClient)).toBe(true);
  });

  it('uses independent settled calls when no RPC batch client is available', async () => {
    const execute = vi.fn()
      .mockResolvedValueOnce({ items: {}, values: { quote: true } })
      .mockRejectedValueOnce(new Error('price failed'));

    const results = await executeAggregateReadPlansSettled({
      chainId: 56,
      tasks: [
        { source: 'routefi:quote', plan: emptyPlan },
        { source: 'routefi:price', plan: emptyPlan },
      ],
    }, {
      createBatchClient: () => undefined,
      execute,
    });

    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected']);
    expect(execute.mock.calls.every(([input]) => input.client === undefined)).toBe(true);
  });

  it('retries as independent calls and disables batching when the whole RPC batch fails', async () => {
    const batchClient = { call: vi.fn() };
    const execute = vi.fn()
      .mockRejectedValueOnce(new Error('batch rejected'))
      .mockRejectedValueOnce(new Error('batch rejected'))
      .mockResolvedValueOnce({ items: {}, values: { quote: true } })
      .mockResolvedValueOnce({ items: {}, values: { price: true } });
    const markBatchUnsupported = vi.fn();

    const results = await executeAggregateReadPlansSettled({
      chainId: 56,
      tasks: [
        { source: 'routefi:quote', plan: emptyPlan },
        { source: 'routefi:price', plan: emptyPlan },
      ],
    }, {
      createBatchClient: () => batchClient,
      execute,
      markBatchUnsupported,
    });

    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(markBatchUnsupported).toHaveBeenCalledWith(56);
    expect(execute).toHaveBeenCalledTimes(4);
  });
});
