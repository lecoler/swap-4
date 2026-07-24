import { describe, expect, it } from 'vitest';
import {
  getErc20ApprovalStrategy,
  resolveErc20ApprovalAmounts,
} from '../../src/ecosystems/evm/domains/wallet/approval-policy';

const ethereumUsdt = '0xdAC17F958D2ee523a2206206994597C13D831ec7';
const arbitrumUsdt0 = '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9';

describe('ERC20 approval policy', () => {
  it('scopes reset-to-zero to Ethereum mainnet USDT by chain and full address', () => {
    expect(getErc20ApprovalStrategy(1, ethereumUsdt)).toBe('reset-to-zero');
    expect(getErc20ApprovalStrategy(8453, ethereumUsdt)).toBe('direct');
    expect(getErc20ApprovalStrategy(1, '0x1111111111111111111111111111111111111111')).toBe('direct');
    expect(getErc20ApprovalStrategy(42161, arbitrumUsdt0)).toBe('direct');
  });

  it('builds reset then target only for a nonzero insufficient Ethereum USDT allowance', () => {
    expect(resolveErc20ApprovalAmounts({
      chainId: 1,
      token: ethereumUsdt,
      currentAllowance: 1n,
      requiredAmount: 2n,
      targetAmount: 100n,
    })).toEqual([0n, 100n]);
    expect(resolveErc20ApprovalAmounts({
      chainId: 1,
      token: ethereumUsdt,
      currentAllowance: 0n,
      requiredAmount: 2n,
      targetAmount: 100n,
    })).toEqual([100n]);
    expect(resolveErc20ApprovalAmounts({
      chainId: 1,
      token: ethereumUsdt,
      currentAllowance: 2n,
      requiredAmount: 2n,
      targetAmount: 100n,
    })).toEqual([]);
  });

  it('keeps BSC, Base and Arbitrum approvals as one direct target transaction', () => {
    for (const [chainId, token] of [[56, ethereumUsdt], [8453, ethereumUsdt], [42161, arbitrumUsdt0]] as const) {
      expect(resolveErc20ApprovalAmounts({
        chainId,
        token,
        currentAllowance: 1n,
        requiredAmount: 2n,
        targetAmount: 100n,
      })).toEqual([100n]);
    }
  });
});
