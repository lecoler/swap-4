import type { PendingOnchainSubmission } from '../../wallet/onchain-submit-tracking';
import {
  findPendingOnchainApproval,
  pendingOnchainSubmissionKey,
  readPendingOnchainSubmissions,
  removePendingOnchainSubmission,
  savePendingOnchainSubmission,
} from '../../wallet/onchain-submit-tracking';
import type { TxPayload } from '../../trading/types';

export type PendingRouteFiSubmission = PendingOnchainSubmission;

export function pendingRouteFiSubmissionKey(chainId: number, wallet: string): string {
  return pendingOnchainSubmissionKey('routefi', chainId, wallet);
}

export function readPendingRouteFiSubmissions(chainId: number, wallet: string, now = Date.now()) {
  return readPendingOnchainSubmissions('routefi', chainId, wallet, now);
}

export function savePendingRouteFiSubmission(entry: PendingRouteFiSubmission): void {
  savePendingOnchainSubmission('routefi', entry);
}

export function removePendingRouteFiSubmission(chainId: number, wallet: string, id: string): void {
  removePendingOnchainSubmission('routefi', chainId, wallet, id);
}

export function findPendingRouteFiApproval(chainId: number, wallet: string, approveTx: TxPayload) {
  return findPendingOnchainApproval('routefi', chainId, wallet, approveTx);
}
