import { encodeFunctionResult, erc20Abi } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import type { ApprovalSpenderDescriptor } from '../../src/ecosystems/evm/domains/wallet/approval-spender-registry';
import { scanApprovalAllowances } from '../../src/ecosystems/evm/features/approval-management/approval-management-runtime';

const readMulticallMock = vi.hoisted(() => vi.fn());
const requestMock = vi.hoisted(() => vi.fn(async () => '0x01'));

vi.mock('../../src/ecosystems/evm/domains/rpc/read-multicall', () => ({
  readMulticall: readMulticallMock,
}));

vi.mock('../../src/ecosystems/evm/domains/rpc/public-read-client', () => ({
  createPublicReadClient: () => ({ request: requestMock }),
}));

const account = '0x1111111111111111111111111111111111111111' as const;
const spender: ApprovalSpenderDescriptor = {
  chainId: 56,
  address: '0x2222222222222222222222222222222222222222',
  trustLevel: 'musk-official',
  roles: [{ scope: 'swap', kind: 'routefi-swap-executor', label: 'RouteFi' }],
};
const tokens: Token[] = [
  {
    chainId: 56,
    address: '0x3333333333333333333333333333333333333333',
    symbol: 'ZERO',
    decimals: 18,
  },
  {
    chainId: 56,
    address: '0x4444444444444444444444444444444444444444',
    symbol: 'LIVE',
    decimals: 18,
  },
];

describe('approval management allowance scan', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    readMulticallMock.mockImplementation(async ({ calls }: { calls: Array<{ target: string }> }) => {
      if (calls.length > 1) throw new Error('payload too large');
      const allowance = calls[0].target.toLowerCase() === tokens[1].address.toLowerCase() ? 5n : 0n;
      return [{
        success: true,
        returnData: encodeFunctionResult({
          abi: erc20Abi,
          functionName: 'allowance',
          result: allowance,
        }),
      }];
    });
  });

  it('binary-splits aggregate failures and only returns nonzero allowances', async () => {
    const result = await scanApprovalAllowances({
      chainId: 56,
      account,
      tokens,
      spenders: [spender],
    });
    expect(readMulticallMock).toHaveBeenCalledTimes(3);
    expect(result.failedCount).toBe(0);
    expect(result.records).toHaveLength(1);
    expect(result.records[0]).toMatchObject({
      token: tokens[1],
      spender,
      allowance: 5n,
      source: 'builtin',
      risk: 'clear',
    });
  });
});
