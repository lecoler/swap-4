import type { PendingOnchainSubmission } from '../../wallet/onchain-submit-tracking';
import {
  findPendingOnchainApproval,
  pendingOnchainSubmissionKey,
  readPendingOnchainSubmissions,
  removePendingOnchainSubmission,
  savePendingOnchainSubmission,
} from '../../wallet/onchain-submit-tracking';
import type { TxPayload } from '../../routefi/types';

export type PendingUnifiedSubmission = PendingOnchainSubmission;

export function pendingUnifiedSubmissionKey(chainId: number, wallet: string): string {
  return pendingOnchainSubmissionKey('unified', chainId, wallet);
}

export function readPendingUnifiedSubmissions(chainId: number, wallet: string, now = Date.now()) {
  return readPendingOnchainSubmissions('unified', chainId, wallet, now);
}

export function savePendingUnifiedSubmission(entry: PendingUnifiedSubmission): void {
  savePendingOnchainSubmission('unified', entry);
}

export function removePendingUnifiedSubmission(chainId: number, wallet: string, id: string): void {
  removePendingOnchainSubmission('unified', chainId, wallet, id);
}

export function findPendingUnifiedApproval(chainId: number, wallet: string, approveTx: TxPayload) {
  return findPendingOnchainApproval('unified', chainId, wallet, approveTx);
}
