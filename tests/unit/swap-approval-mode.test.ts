import { describe, expect, it } from 'vitest';
import { MAX_UINT256_APPROVAL } from '../../src/ecosystems/evm/domains/wallet/approval';
import {
  preciseApprovalUpperBound,
  normalizeSwapApprovalMode,
  readSwapApprovalMode,
  resolveSwapApprovalPlan,
  writeSwapApprovalMode,
} from '../../src/ecosystems/evm/domains/wallet/swap-approval-mode';

const token = '0x1111111111111111111111111111111111111111' as const;
const ethereumUsdt = '0xdAC17F958D2ee523a2206206994597C13D831ec7' as const;

describe('swap approval mode', () => {
  it('defaults invalid or missing preferences to unlimited and preserves either explicit choice', () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    };
    expect(readSwapApprovalMode(storage)).toBe('unlimited');
    writeSwapApprovalMode('exact', storage);
    expect(readSwapApprovalMode(storage)).toBe('exact');
    writeSwapApprovalMode('unlimited', storage);
    expect(readSwapApprovalMode(storage)).toBe('unlimited');
    values.set('w.userPreferences.v2', JSON.stringify({
      schemaVersion: 2,
      appearance: {},
      navigation: {},
      swap: { approvalMode: 'invalid' },
      ui: {},
      chainSettings: {},
      walletHints: {},
    }));
    expect(readSwapApprovalMode(storage)).toBe('unlimited');
    expect(normalizeSwapApprovalMode(undefined)).toBe('unlimited');
    expect(normalizeSwapApprovalMode('exact')).toBe('exact');
    expect(normalizeSwapApprovalMode('unlimited')).toBe('unlimited');
  });

  it('uses a saturated one-way 10% upper bound', () => {
    expect(preciseApprovalUpperBound(101n)).toBe(111n);
    expect(preciseApprovalUpperBound(MAX_UINT256_APPROVAL)).toBe(MAX_UINT256_APPROVAL);
  });

  it('accepts only the exact range and overwrites excessive allowance', () => {
    expect(resolveSwapApprovalPlan({
      chainId: 56,
      token,
      currentAllowance: 99n,
      requiredAmount: 100n,
      mode: 'exact',
    })).toMatchObject({ kind: 'approve', targetAmount: 100n, reason: 'insufficient' });
    expect(resolveSwapApprovalPlan({
      chainId: 56,
      token,
      currentAllowance: 110n,
      requiredAmount: 100n,
      mode: 'exact',
    }).kind).toBe('none');
    expect(resolveSwapApprovalPlan({
      chainId: 56,
      token,
      currentAllowance: MAX_UINT256_APPROVAL - 1n,
      requiredAmount: 100n,
      mode: 'exact',
    })).toMatchObject({
      kind: 'approve',
      targetAmount: 100n,
      reason: 'exceeds-precision-range',
    });
  });

  it('only requests unlimited approval when current allowance is insufficient', () => {
    expect(resolveSwapApprovalPlan({
      chainId: 56,
      token,
      currentAllowance: 99n,
      requiredAmount: 100n,
      mode: 'unlimited',
    })).toMatchObject({ kind: 'approve', targetAmount: MAX_UINT256_APPROVAL });
    expect(resolveSwapApprovalPlan({
      chainId: 56,
      token,
      currentAllowance: 100n,
      requiredAmount: 100n,
      mode: 'unlimited',
    }).kind).toBe('none');
  });

  it('adds a reset transaction for Ethereum USDT when changing nonzero allowance', () => {
    expect(resolveSwapApprovalPlan({
      chainId: 1,
      token: ethereumUsdt,
      currentAllowance: MAX_UINT256_APPROVAL,
      requiredAmount: 100n,
      mode: 'exact',
    })).toMatchObject({
      kind: 'approve',
      strategy: 'reset-to-zero',
      status: 'action-required',
      steps: [
        { kind: 'reset', amount: 0n },
        { kind: 'approve', amount: 100n },
      ],
      approvalAmounts: [0n, 100n],
    });
  });

  it('retains a satisfied semantic plan for stable UI derivation', () => {
    expect(resolveSwapApprovalPlan({
      chainId: 1,
      token: ethereumUsdt,
      currentAllowance: 100n,
      requiredAmount: 100n,
      mode: 'exact',
    })).toMatchObject({
      kind: 'none',
      strategy: 'reset-to-zero',
      status: 'satisfied',
      currentAllowance: 100n,
      steps: [],
    });
  });
});
