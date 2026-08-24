import { isUnifiedV7RawQuote } from '../../../domains/unified/core/types';
import type { OnchainSubmitDependencies, SubmittedTradeSnapshot } from './swap-onchain-submit-runtime';
import { runOnchainSubmitRuntime } from './swap-onchain-submit-runtime';
import {
  findPendingUnifiedApproval,
  removePendingUnifiedSubmission,
  savePendingUnifiedSubmission,
} from '../../../domains/unified/core/submit-tracking';

export type { SubmittedTradeSnapshot };

export async function runUnifiedSubmitRuntime(
  dependencies: OnchainSubmitDependencies,
): Promise<void> {
  const quote = dependencies.initialRefreshed.quoteResult;
  if (quote.sourceId !== 'unified-v7' || !isUnifiedV7RawQuote(quote.raw)) {
    throw new Error('UNIFIED_SOURCE_CHANGED');
  }
  return runOnchainSubmitRuntime({
    ...dependencies,
    tracking: {
      namespace: 'unified',
      findPendingApproval: findPendingUnifiedApproval,
      save: savePendingUnifiedSubmission,
      remove: removePendingUnifiedSubmission,
    },
  });
}
