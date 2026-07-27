import { describe, expect, it } from 'vitest';
import {
  findPendingSwapApprovalStep,
  readPendingSwapApprovalSubmissions,
  removePendingSwapApprovalSubmission,
  savePendingSwapApprovalSubmission,
  type PendingSwapApprovalSubmission,
} from '../../src/ecosystems/evm/domains/wallet/swap-approval-submissions';

const account = '0x1111111111111111111111111111111111111111' as const;
const token = '0x2222222222222222222222222222222222222222' as const;
const spender = '0x3333333333333333333333333333333333333333' as const;
const baseNow = Date.now();

function createStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    values,
  };
}

function entry(index: number, overrides: Partial<PendingSwapApprovalSubmission> = {}): PendingSwapApprovalSubmission {
  return {
    schemaVersion: 1,
    stepKind: 'approve',
    chainId: 56,
    account,
    token,
    spender,
    approvalMode: 'exact',
    requiredAmount: '100',
    targetAmount: '100',
    txHash: `0x${index.toString(16).padStart(64, '0')}`,
    tx: { to: token, data: '0x1234' },
    allowanceContextKey: 'allowance-context',
    approvalDecisionKey: `decision-${index}`,
    tradeContextKey: `trade-${index}`,
    createdAt: baseNow + index,
    ...overrides,
  };
}

describe('swap approval submissions', () => {
  it('deduplicates hashes, caps records and isolates chain/account storage', () => {
    const storage = createStorage();
    for (let index = 0; index < 25; index += 1) {
      savePendingSwapApprovalSubmission(entry(index), storage);
    }
    savePendingSwapApprovalSubmission(entry(24, { targetAmount: '200' }), storage);

    const records = readPendingSwapApprovalSubmissions(56, account, storage, baseNow + 100);
    expect(records).toHaveLength(20);
    expect(records[0]).toMatchObject({ txHash: entry(24).txHash, targetAmount: '200' });
    expect(readPendingSwapApprovalSubmissions(
      1,
      account,
      storage,
      baseNow + 100,
    )).toEqual([]);
  });

  it('expires records after 24 hours and ignores corrupt payloads', () => {
    const storage = createStorage();
    savePendingSwapApprovalSubmission(entry(1, { createdAt: baseNow }), storage);
    expect(readPendingSwapApprovalSubmissions(
      56,
      account,
      storage,
      baseNow + 24 * 60 * 60 * 1_000 + 1,
    )).toEqual([]);

    const [key] = storage.values.keys();
    storage.setItem(key!, '{broken');
    expect(readPendingSwapApprovalSubmissions(56, account, storage)).toEqual([]);
  });

  it('finds and removes only the matching context step', () => {
    const storage = createStorage();
    const reset = entry(1, { stepKind: 'reset' });
    const approve = entry(2);
    savePendingSwapApprovalSubmission(reset, storage);
    savePendingSwapApprovalSubmission(approve, storage);

    expect(findPendingSwapApprovalStep(
      56,
      account,
      'allowance-context',
      'reset',
      storage,
    )?.txHash).toBe(reset.txHash);
    removePendingSwapApprovalSubmission(56, account, reset.txHash, storage);
    expect(readPendingSwapApprovalSubmissions(56, account, storage, baseNow + 100))
      .toEqual([approve]);
  });
});
