import { encodeFunctionResult } from 'viem';
import { describe, expect, it, vi } from 'vitest';
import { executeAggregateReadPlan } from '../../src/ecosystems/evm/domains/rpc/aggregate-read-plan';

const aggregate3Abi = [
  {
    type: 'function',
    name: 'aggregate3',
    stateMutability: 'payable',
    inputs: [],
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

describe('executeAggregateReadPlan', () => {
  it('executes typed items with one direct readMulticall call', async () => {
    const read = vi.fn().mockResolvedValue([{ success: true, returnData: '0x1234' }]);

    const result = await executeAggregateReadPlan({
      chainId: 56,
      source: 'routefi:amount-refresh',
      read,
      plan: {
        items: [
          {
            id: 'quote',
            target: '0x1111111111111111111111111111111111111111',
            allowFailure: false,
            callData: '0xabcd',
            decode: (returnData) => returnData,
          },
        ],
      },
    });

    expect(read).toHaveBeenCalledOnce();
    expect(read).toHaveBeenCalledWith(expect.objectContaining({
      chainId: 56,
      logContext: { source: 'routefi:amount-refresh' },
      calls: [{ target: '0x1111111111111111111111111111111111111111', allowFailure: false, callData: '0xabcd' }],
    }));
    expect(result.values.quote).toBe('0x1234');
  });

  it('rejects duplicate ids before RPC', async () => {
    const read = vi.fn();

    await expect(executeAggregateReadPlan({
      chainId: 56,
      source: 'selection-orchestrator',
      read,
      plan: {
        items: [
          { id: 'same', target: '0x1111111111111111111111111111111111111111', allowFailure: false, callData: '0x', decode: () => 1 },
          { id: 'same', target: '0x2222222222222222222222222222222222222222', allowFailure: false, callData: '0x', decode: () => 2 },
        ],
      },
    })).rejects.toThrow('Duplicate aggregate read item id: same');
    expect(read).not.toHaveBeenCalled();
  });

  it('keeps allowFailure item failures in the result without rejecting the whole plan', async () => {
    const read = vi.fn().mockResolvedValue([{ success: false, returnData: '0x' }]);

    const result = await executeAggregateReadPlan({
      chainId: 56,
      source: 'selection-orchestrator',
      read,
      plan: {
        items: [
          {
            id: 'detect',
            target: '0x1111111111111111111111111111111111111111',
            allowFailure: true,
            callData: '0xabcd',
            decode: () => 'unused',
          },
        ],
      },
    });

    expect(result.items.detect.success).toBe(false);
    expect(result.values.detect).toBeUndefined();
  });

  it('can use the real readMulticall path', async () => {
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: aggregate3Abi,
        functionName: 'aggregate3',
        result: [{ success: true, returnData: '0xbeef' }],
      }),
    });

    const result = await executeAggregateReadPlan({
      chainId: 56,
      source: 'test',
      client: { call },
      plan: {
        items: [
          {
            id: 'raw',
            target: '0x1111111111111111111111111111111111111111',
            allowFailure: false,
            callData: '0xabcd',
            decode: (returnData) => returnData,
          },
        ],
      },
    });

    expect(call).toHaveBeenCalledOnce();
    expect(result.values.raw).toBe('0xbeef');
  });
});
