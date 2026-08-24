import {
  readPendingRouteFiSubmissions,
  removePendingRouteFiSubmission,
} from '../../../domains/routefi/onchain/submit-tracking';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import { trackPendingOnchainSubmissions } from './onchain-submit-tracking-runtime';
import type { UseRouteFiSubmitTrackingInput } from './use-routefi-submit-tracking';

export async function trackPendingRouteFiSubmissions(
  input: UseRouteFiSubmitTrackingInput & { wallet: WalletState },
): Promise<void> {
  return trackPendingOnchainSubmissions(input, {
    read: readPendingRouteFiSubmissions,
    remove: removePendingRouteFiSubmission,
  });
}
