import { beforeEach, describe, expect, it } from 'vitest';
import {
  pendingRouteFiSubmissionKey,
  findPendingRouteFiApproval,
  readPendingRouteFiSubmissions,
  removePendingRouteFiSubmission,
  savePendingRouteFiSubmission,
  type PendingRouteFiSubmission,
} from '../../src/ecosystems/evm/domains/routefi/onchain/submit-tracking';
import {
  pendingUnifiedSubmissionKey,
  readPendingUnifiedSubmissions,
  savePendingUnifiedSubmission,
} from '../../src/ecosystems/evm/domains/unified/core/submit-tracking';

const wallet = '0x1111111111111111111111111111111111111111' as const;

function batchEntry(
  index = 1,
  createdAt = Date.now(),
): Extract<PendingRouteFiSubmission, { kind: 'batch' }> {
  return {
    kind: 'batch',
    id: `routefi_batch_${index}`,
    chainId: 56,
    wallet,
    batchId: `batch_${index}`,
    record: {
      id: `routefi_batch_${index}`,
      chainId: 56,
      wallet,
      status: 'submitted',
      type: 'batch',
      batchId: `batch_${index}`,
      tokenInSymbol: 'BNB',
      tokenOutSymbol: 'USDT',
      amountIn: '1',
      amountOut: '300',
      routeLabel: 'Uniswap V3',
      createdAt,
    },
    createdAt,
  };
}

describe('RouteFi pending submission tracking', () => {
  beforeEach(() => localStorage.clear());

  it('persists pending entries by chain and normalized wallet', () => {
    const entry = batchEntry();
    savePendingRouteFiSubmission(entry);

    expect(pendingRouteFiSubmissionKey(56, wallet.toUpperCase())).toBe(
      'w.routefiSubmission.v1:56:0x1111111111111111111111111111111111111111',
    );
    expect(readPendingRouteFiSubmissions(56, wallet)).toEqual([entry]);
    expect(readPendingRouteFiSubmissions(1, wallet)).toEqual([]);
    expect(readPendingRouteFiSubmissions(56, '0x2222222222222222222222222222222222222222')).toEqual([]);
  });

  it('keeps Unified pending submissions isolated from the legacy RouteFi key', () => {
    const entry = { ...batchEntry(), id: 'unified_batch_1', record: { ...batchEntry().record, id: 'unified_batch_1' } };
    savePendingUnifiedSubmission(entry);

    expect(pendingUnifiedSubmissionKey(56, wallet)).toBe(
      'w.unifiedSubmission.v1:56:0x1111111111111111111111111111111111111111',
    );
    expect(readPendingUnifiedSubmissions(56, wallet)).toEqual([entry]);
    expect(readPendingRouteFiSubmissions(56, wallet)).toEqual([]);
  });

  it('stores approval context and the submitted history snapshot', () => {
    const entry: PendingRouteFiSubmission = {
      kind: 'approval',
      id: 'routefi_approve_1',
      chainId: 56,
      wallet,
      txHash: `0x${'a'.repeat(64)}`,
      approveTx: { to: wallet, data: '0x1234', gas: '60000', gasPrice: '5000000000' },
      context: {
        quoteKey: 'quote_1',
        tokenInAddress: wallet,
        tokenOutAddress: '0x2222222222222222222222222222222222222222',
      },
      record: {
        id: 'routefi_approve_1',
        chainId: 56,
        wallet,
        status: 'submitted',
        type: 'approve',
        tokenInSymbol: 'USDT',
        createdAt: Date.now(),
      },
      createdAt: Date.now(),
    };

    savePendingRouteFiSubmission(entry);
    expect(readPendingRouteFiSubmissions(56, wallet)).toEqual([entry]);
    expect(findPendingRouteFiApproval(56, wallet, entry.approveTx)).toEqual(entry);
    expect(findPendingRouteFiApproval(56, wallet, { ...entry.approveTx, data: '0xabcd' })).toBeUndefined();
  });

  it('upserts, removes, and limits pending entries to 20', () => {
    const now = Date.now();
    for (let index = 0; index < 25; index += 1) {
      savePendingRouteFiSubmission(batchEntry(index, now + index));
    }
    savePendingRouteFiSubmission({ ...batchEntry(24, now + 100), batchId: 'updated' });

    const stored = readPendingRouteFiSubmissions(56, wallet);
    expect(stored).toHaveLength(20);
    expect(stored[0]).toMatchObject({ id: 'routefi_batch_24', batchId: 'updated' });

    removePendingRouteFiSubmission(56, wallet, 'routefi_batch_24');
    expect(readPendingRouteFiSubmissions(56, wallet).some((entry) => entry.id === 'routefi_batch_24')).toBe(false);
  });

  it('prunes expired entries without changing their history snapshot', () => {
    const expired = batchEntry(1, Date.now() - 24 * 60 * 60 * 1000 - 1);
    savePendingRouteFiSubmission(expired);

    expect(readPendingRouteFiSubmissions(56, wallet)).toEqual([]);
    expect(localStorage.getItem(pendingRouteFiSubmissionKey(56, wallet))).toBe('[]');
    expect(expired.record.status).toBe('submitted');
  });

  it('ignores malformed or cross-boundary persisted entries', () => {
    const key = pendingRouteFiSubmissionKey(56, wallet);
    localStorage.setItem(key, '{broken');
    expect(readPendingRouteFiSubmissions(56, wallet)).toEqual([]);

    const valid = batchEntry();
    localStorage.setItem(key, JSON.stringify([
      valid,
      { ...batchEntry(2), chainId: 1 },
      { ...batchEntry(3), wallet: '0x2222222222222222222222222222222222222222' },
      { no: 'shape' },
    ]));
    expect(readPendingRouteFiSubmissions(56, wallet)).toEqual([valid]);
  });
});
