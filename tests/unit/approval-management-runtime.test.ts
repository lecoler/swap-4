import { encodeFunctionResult, erc20Abi } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import type { ApprovalSpenderDescriptor } from '../../src/ecosystems/evm/domains/wallet/approval-spender-registry';
import {
  clearApprovalSpenderValidationCacheForTests,
  scanApprovalAllowances,
  validateApprovalSpenders,
} from '../../src/ecosystems/evm/features/approval-management/approval-management-runtime';

const readMulticallMock = vi.hoisted(() => vi.fn());
const requestMock = vi.hoisted(() => vi.fn(async () => '0x01'));
const balanceSnapshotMock = vi.hoisted(() => vi.fn((_account: string, _tokens: Token[]) => ({
  balances: {},
  states: {},
})));

vi.mock('../../src/ecosystems/evm/domains/rpc/read-multicall', () => ({
  readMulticall: readMulticallMock,
}));

vi.mock('../../src/ecosystems/evm/domains/rpc/public-read-client', () => ({
  createPublicReadClient: () => ({ request: requestMock }),
}));

vi.mock('../../src/ecosystems/evm/domains/wallet/token-balances', () => ({
  getTokenBalanceSnapshot: balanceSnapshotMock,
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
    clearApprovalSpenderValidationCacheForTests();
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
    balanceSnapshotMock.mockReturnValue({
      balances: {
        [`56:${tokens[0].address.toLowerCase()}`]: { raw: 1n, formatted: '1' },
        [`56:${tokens[1].address.toLowerCase()}`]: { raw: 2n, formatted: '2' },
      },
      states: {},
    });
    const result = await scanApprovalAllowances({
      chainId: 56,
      account,
      tokens,
      spenders: [spender],
    });
    expect(readMulticallMock).toHaveBeenCalledTimes(3);
    expect(readMulticallMock.mock.calls[0][0].calls.map((call: { target: string }) => call.target))
      .toEqual([tokens[1].address, tokens[0].address]);
    expect(balanceSnapshotMock).toHaveBeenCalledWith(account, tokens);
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

  it('only checks builtin allowances for tokens with a cached positive balance', async () => {
    const unknownToken: Token = {
      chainId: 56,
      address: '0x5555555555555555555555555555555555555555',
      symbol: 'UNKNOWN',
      decimals: 18,
    };
    balanceSnapshotMock.mockReturnValue({
      balances: {
        [`56:${tokens[0].address.toLowerCase()}`]: { raw: 0n, formatted: '0' },
        [`56:${tokens[1].address.toLowerCase()}`]: { raw: 2n, formatted: '2' },
      },
      states: {
        [`56:${tokens[0].address.toLowerCase()}`]: 'fresh',
        [`56:${tokens[1].address.toLowerCase()}`]: 'stale',
        [`56:${unknownToken.address.toLowerCase()}`]: 'missing',
      },
    });

    const result = await scanApprovalAllowances({
      chainId: 56,
      account,
      tokens: [...tokens, unknownToken],
      spenders: [spender],
    });

    expect(readMulticallMock).toHaveBeenCalledOnce();
    expect(readMulticallMock.mock.calls[0][0].calls.map((call: { target: string }) => call.target))
      .toEqual([tokens[1].address]);
    expect(result.totalCount).toBe(1);
    expect(result.records.map((record) => record.token.symbol)).toEqual(['LIVE']);
  });

  it('does not validate spenders or read allowances when no token has a positive balance', async () => {
    balanceSnapshotMock.mockReturnValue({
      balances: {
        [`56:${tokens[0].address.toLowerCase()}`]: { raw: 0n, formatted: '0' },
      },
      states: {
        [`56:${tokens[0].address.toLowerCase()}`]: 'fresh',
        [`56:${tokens[1].address.toLowerCase()}`]: 'missing',
      },
    });

    const result = await scanApprovalAllowances({
      chainId: 56,
      account,
      tokens,
      spenders: [spender],
    });

    expect(requestMock).not.toHaveBeenCalled();
    expect(readMulticallMock).not.toHaveBeenCalled();
    expect(result).toEqual({
      records: [],
      failedCount: 0,
      totalCount: 0,
      invalidSpenderCount: 0,
      spenderValidationFailedCount: 0,
    });
  });

  it('publishes cumulative results after each allowance batch', async () => {
    const manyTokens: Token[] = Array.from({ length: 101 }, (_, index) => ({
      chainId: 56,
      address: `0x${(index + 1).toString(16).padStart(40, '0')}` as `0x${string}`,
      symbol: `TOKEN${index}`,
      decimals: 18,
    }));
    readMulticallMock.mockImplementation(async ({ calls }: { calls: Array<{ target: string }> }) => (
      calls.map(() => ({
        success: true,
        returnData: encodeFunctionResult({
          abi: erc20Abi,
          functionName: 'allowance',
          result: 1n,
        }),
      }))
    ));
    balanceSnapshotMock.mockImplementation((_account: string, inputTokens: Token[]) => ({
      balances: Object.fromEntries(inputTokens.map((token) => [
        `56:${token.address.toLowerCase()}`,
        { raw: 1n, formatted: '1' },
      ])),
      states: {},
    }));
    const onPartialResult = vi.fn();

    const result = await scanApprovalAllowances({
      chainId: 56,
      account,
      tokens: manyTokens,
      spenders: [spender],
      onPartialResult,
    });

    expect(onPartialResult).toHaveBeenCalledTimes(2);
    expect(onPartialResult.mock.calls.map(([partial]) => partial.records.length)).toEqual([100, 101]);
    expect(result.records).toHaveLength(101);
  });

  it('validates spender bytecode sequentially instead of sending an RPC burst', async () => {
    vi.useFakeTimers();
    let activeRequests = 0;
    let peakRequests = 0;
    requestMock.mockImplementation(async () => {
      activeRequests += 1;
      peakRequests = Math.max(peakRequests, activeRequests);
      await Promise.resolve();
      activeRequests -= 1;
      return '0x01';
    });
    const secondSpender: ApprovalSpenderDescriptor = {
      ...spender,
      address: '0x5555555555555555555555555555555555555555',
    };

    const pending = validateApprovalSpenders({ chainId: 56, spenders: [spender, secondSpender] });
    await vi.runAllTimersAsync();
    await expect(pending).resolves.toMatchObject({ valid: [spender, secondSpender] });
    expect(peakRequests).toBe(1);
    vi.useRealTimers();
  });
});
