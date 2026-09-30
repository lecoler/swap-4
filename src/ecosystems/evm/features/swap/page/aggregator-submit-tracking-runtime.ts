import { readPendingOnchainSubmissions, removePendingOnchainSubmission } from '../../../domains/wallet/onchain-submit-tracking';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import { trackPendingOnchainSubmissions } from './onchain-submit-tracking-runtime';
import type { UseOnchainSubmitTrackingInput } from './use-onchain-submit-tracking';

export function trackPendingAggregatorSubmissions(input: UseOnchainSubmitTrackingInput & { wallet: WalletState }) {
  return trackPendingOnchainSubmissions(input, {
    read: (chain, account) => readPendingOnchainSubmissions('swap-aggregator', chain, account),
    remove: (chain, account, id) => removePendingOnchainSubmission('swap-aggregator', chain, account, id),
  });
}
