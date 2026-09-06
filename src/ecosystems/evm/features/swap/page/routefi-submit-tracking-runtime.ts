import {
  readPendingRouteFiSubmissions,
  removePendingRouteFiSubmission,
} from '../../../domains/routefi/onchain/submit-tracking';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import { trackPendingOnchainSubmissions } from './onchain-submit-tracking-runtime';
import type { UseOnchainSubmitTrackingInput } from './use-onchain-submit-tracking';

export async function trackPendingRouteFiSubmissions(
  input: UseOnchainSubmitTrackingInput & { wallet: WalletState },
): Promise<void> {
  return trackPendingOnchainSubmissions(input, {
    read: readPendingRouteFiSubmissions,
    remove: removePendingRouteFiSubmission,
  });
}
