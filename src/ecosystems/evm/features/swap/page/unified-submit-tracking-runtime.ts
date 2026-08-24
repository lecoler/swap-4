import {
  readPendingUnifiedSubmissions,
  removePendingUnifiedSubmission,
} from '../../../domains/unified/core/submit-tracking';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import { trackPendingOnchainSubmissions } from './onchain-submit-tracking-runtime';
import type { UseOnchainSubmitTrackingInput } from './use-onchain-submit-tracking';

export async function trackPendingUnifiedSubmissions(
  input: UseOnchainSubmitTrackingInput & { wallet: WalletState },
): Promise<void> {
  return trackPendingOnchainSubmissions(input, {
    read: readPendingUnifiedSubmissions,
    remove: removePendingUnifiedSubmission,
  });
}
