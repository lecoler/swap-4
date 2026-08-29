import { describe, expect, it } from 'vitest';
import type { ApprovalAllowanceRecord } from '../../src/ecosystems/evm/features/approval-management/approval-management-runtime';
import type { ExternalApprovalCandidate } from '../../src/ecosystems/evm/features/approval-management/goplus-approval-provider';
import {
  filterApprovalRecords,
  mergeApprovalRecords,
} from '../../src/ecosystems/evm/features/approval-management/approval-management-model';

const token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111' as const,
  symbol: 'ONE',
  decimals: 18,
};
const spenderAddress = '0x2222222222222222222222222222222222222222' as const;
const key = `56:${token.address}:${spenderAddress}`;

const builtin: ApprovalAllowanceRecord = {
  key,
  token,
  spender: {
    chainId: 56,
    address: spenderAddress,
    trustLevel: 'musk-official',
    roles: [{ scope: 'swap', kind: 'routefi-swap-executor', label: 'MuskSwap交易路由' }],
  },
  allowance: 5n,
  source: 'builtin',
  risk: 'clear',
};

const external: ExternalApprovalCandidate = {
  key,
  token,
  spender: {
    chainId: 56,
    address: spenderAddress,
    label: 'Third-party label',
    trustLevel: 'unknown',
    roles: [],
  },
  source: 'external',
  risk: 'risky',
};

describe('approval management model', () => {
  it('deduplicates records and keeps MuskSwap safety authoritative', () => {
    expect(mergeApprovalRecords([builtin], [external], new Map())).toEqual([
      expect.objectContaining({
        key,
        allowance: 5n,
        source: 'both',
        risk: 'clear',
        spender: builtin.spender,
      }),
    ]);
  });

  it('marks every builtin registry spender safe and never promotes an external clear result to safe', () => {
    const knownBuiltin = {
      ...builtin,
      spender: { ...builtin.spender, trustLevel: 'known-protocol' as const },
      risk: 'unknown' as const,
    };
    const clearExternal = { ...external, risk: 'clear' as const };

    expect(mergeApprovalRecords([knownBuiltin], [], new Map())[0]?.risk).toBe('clear');
    expect(mergeApprovalRecords([], [clearExternal], new Map([[key, {
      status: 'ready',
      allowance: 5n,
    }]]))[0]?.risk).toBe('unknown');
  });

  it('combines scope, search and risk filters without exposing source as a filter', () => {
    expect(filterApprovalRecords([builtin], {
      query: 'ONE',
      scope: 'swap',
      risk: 'clear',
    })).toEqual([builtin]);
    expect(filterApprovalRecords([builtin], {
      query: '',
      scope: 'liquidity',
      risk: 'all',
    })).toEqual([]);
  });
});
