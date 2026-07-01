import { encodeFunctionResult } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readErc20Allowance } from '../../src/ecosystems/evm/domains/wallet/allowance';

const queueReadMulticallMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/ecosystems/evm/domains/rpc/read-multicall', () => ({
  queueReadMulticall: queueReadMulticallMock,
}));

const allowanceAbi = [
  {
    type: 'function',
    name: 'allowance',
    stateMutability: 'view',
    inputs: [
      { name: 'owner', type: 'address' },
      { name: 'spender', type: 'address' },
    ],
    outputs: [{ name: '', type: 'uint256' }],
  },
] as const;

describe('readErc20Allowance', () => {
  beforeEach(() => {
    queueReadMulticallMock.mockReset();
  });

  it('reads allowance through the Multicall3 queue by default', async () => {
    queueReadMulticallMock.mockResolvedValue({
      success: true,
      returnData: encodeFunctionResult({
        abi: allowanceAbi,
        functionName: 'allowance',
        result: 123n,
      }),
    });

    await expect(readErc20Allowance({
      chainId: 56,
      token: '0x2222222222222222222222222222222222222222',
      owner: '0x1111111111111111111111111111111111111111',
      spender: '0x3333333333333333333333333333333333333333',
    })).resolves.toBe(123n);
    expect(queueReadMulticallMock).toHaveBeenCalledWith(
      expect.objectContaining({
        chainId: 56,
        target: '0x2222222222222222222222222222222222222222',
        allowFailure: true,
      }),
    );
  });

  it('throws when the allowance item fails', async () => {
    queueReadMulticallMock.mockResolvedValue({ success: false, returnData: '0x' });

    await expect(readErc20Allowance({
      chainId: 56,
      token: '0x2222222222222222222222222222222222222222',
      owner: '0x1111111111111111111111111111111111111111',
      spender: '0x3333333333333333333333333333333333333333',
    })).rejects.toThrow('ALLOWANCE_READ_FAILED');
  });
});
