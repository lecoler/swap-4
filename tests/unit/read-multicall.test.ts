import { decodeFunctionData, encodeFunctionResult } from 'viem';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearReadMulticallQueueForTests,
  queueReadMulticall,
  readDirectCall,
  readMulticall,
} from '../../src/ecosystems/evm/domains/rpc/read-multicall';

const aggregate3Abi = [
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

describe('readMulticall', () => {
  beforeEach(() => {
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
  });

  afterEach(() => {
    clearReadMulticallQueueForTests();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('calls Multicall3 aggregate3 and decodes item results', async () => {
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: aggregate3Abi,
        functionName: 'aggregate3',
        result: [{ success: true, returnData: '0x1234' }],
      }),
    });

    const result = await readMulticall({
      chainId: 56,
      calls: [{ target: '0x1111111111111111111111111111111111111111', allowFailure: false, callData: '0xabcd' }],
      client: { call },
    });

    expect(call).toHaveBeenCalledWith(expect.objectContaining({
      to: '0xcA11bde05977b3631167028862bE2a173976CA11',
    }));
    expect(result).toEqual([{ success: true, returnData: '0x1234' }]);
  });

  it('always allows contract-level item failures so revert data is returned to the caller', async () => {
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: aggregate3Abi,
        functionName: 'aggregate3',
        result: [{ success: false, returnData: '0x08c379a0' }],
      }),
    });

    const result = await readMulticall({
      chainId: 56,
      calls: [{ target: '0x1111111111111111111111111111111111111111', allowFailure: false, callData: '0xabcd' }],
      client: { call },
    });

    const request = call.mock.calls[0]?.[0];
    const decoded = decodeFunctionData({ abi: aggregate3Abi, data: request.data });
    expect(decoded.args?.[0]?.[0]?.allowFailure).toBe(true);
    expect(result).toEqual([{ success: false, returnData: '0x08c379a0' }]);
  });

  it('logs explicit aggregate3 reads with source context', async () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: aggregate3Abi,
        functionName: 'aggregate3',
        result: [{ success: true, returnData: '0x1234' }],
      }),
    });

    await readMulticall({
      chainId: 56,
      calls: [{ target: '0x1111111111111111111111111111111111111111', allowFailure: false, callData: '0xabcd' }],
      client: { call },
      logContext: { source: 'routefi:amount-refresh' },
    });

    expect(debug).toHaveBeenCalledWith(
      '[w-debug:multicall]',
      'aggregate3:start',
      expect.objectContaining({ chainId: 56, source: 'routefi:amount-refresh', itemCount: 1 }),
    );
    expect(debug).toHaveBeenCalledWith(
      '[w-debug:multicall]',
      'aggregate3:end',
      expect.objectContaining({ chainId: 56, source: 'routefi:amount-refresh', itemCount: 1, successCount: 1 }),
    );
  });

  it('calls the target directly for a single read and keeps revert data', async () => {
    const successCall = vi.fn().mockResolvedValue({ data: '0x1234' });

    await expect(readDirectCall({
      chainId: 56,
      call: { target: '0x1111111111111111111111111111111111111111', allowFailure: false, callData: '0xabcd' },
      client: { call: successCall },
    })).resolves.toEqual({ success: true, returnData: '0x1234' });
    expect(successCall).toHaveBeenCalledWith({
      to: '0x1111111111111111111111111111111111111111',
      data: '0xabcd',
      batch: false,
    });

    const revertedCall = vi.fn().mockRejectedValue({ cause: { data: '0x08c379a0' } });
    await expect(readDirectCall({
      chainId: 56,
      call: { target: '0x1111111111111111111111111111111111111111', allowFailure: true, callData: '0xabcd' },
      client: { call: revertedCall },
    })).resolves.toEqual({ success: false, returnData: '0x08c379a0' });
  });

  it('batches queued calls into one aggregate3 flush', async () => {
    vi.useFakeTimers();
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: aggregate3Abi,
        functionName: 'aggregate3',
        result: [
          { success: true, returnData: '0xaaaa' },
          { success: true, returnData: '0xbbbb' },
        ],
      }),
    });
    const first = queueReadMulticall({
      chainId: 56,
      target: '0x1111111111111111111111111111111111111111',
      callData: '0xaaaa',
      client: { call },
    });
    const second = queueReadMulticall({
      chainId: 56,
      target: '0x2222222222222222222222222222222222222222',
      callData: '0xbbbb',
      client: { call },
    });

    await vi.runOnlyPendingTimersAsync();
    await expect(Promise.all([first, second])).resolves.toEqual([
      { success: true, returnData: '0xaaaa' },
      { success: true, returnData: '0xbbbb' },
    ]);
    expect(call).toHaveBeenCalledOnce();
  });

  it('logs queued aggregate3 flushes when multicall scope is enabled', async () => {
    localStorage.setItem('w.debugScopes', 'multicall');
    vi.useFakeTimers();
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: aggregate3Abi,
        functionName: 'aggregate3',
        result: [{ success: true, returnData: '0xaaaa' }],
      }),
    });

    const result = queueReadMulticall({
      chainId: 56,
      target: '0x1111111111111111111111111111111111111111',
      callData: '0xaaaa',
      client: { call },
    });
    await vi.runOnlyPendingTimersAsync();
    await expect(result).resolves.toEqual({ success: true, returnData: '0xaaaa' });

    expect(debug).toHaveBeenCalledWith(
      '[w-debug:multicall]',
      'aggregate3:start',
      expect.objectContaining({
        chainId: 56,
        itemCount: 1,
        items: expect.arrayContaining([
          expect.objectContaining({
            target: '0x1111111111111111111111111111111111111111',
            callDataBytes: 2,
          }),
        ]),
      }),
    );
    expect(debug).toHaveBeenCalledWith(
      '[w-debug:multicall]',
      'aggregate3:end',
      expect.objectContaining({ chainId: 56, itemCount: 1, successCount: 1 }),
    );
  });

  it('keeps a short batching window for calls queued by near-simultaneous async paths', async () => {
    vi.useFakeTimers();
    const call = vi.fn().mockResolvedValue({
      data: encodeFunctionResult({
        abi: aggregate3Abi,
        functionName: 'aggregate3',
        result: [
          { success: true, returnData: '0xaaaa' },
          { success: true, returnData: '0xbbbb' },
        ],
      }),
    });
    const first = queueReadMulticall({
      chainId: 56,
      target: '0x1111111111111111111111111111111111111111',
      callData: '0xaaaa',
      client: { call },
    });
    let second!: Promise<unknown>;
    globalThis.setTimeout(() => {
      second = queueReadMulticall({
        chainId: 56,
        target: '0x2222222222222222222222222222222222222222',
        callData: '0xbbbb',
        client: { call },
      });
    }, 0);

    await vi.advanceTimersByTimeAsync(0);
    expect(call).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(16);

    await expect(Promise.all([first, second])).resolves.toEqual([
      { success: true, returnData: '0xaaaa' },
      { success: true, returnData: '0xbbbb' },
    ]);
    expect(call).toHaveBeenCalledOnce();
  });
});
