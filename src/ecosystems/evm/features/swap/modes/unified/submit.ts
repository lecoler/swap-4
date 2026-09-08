import { isUnifiedV7RawQuote } from '../../../../domains/unified/core/types';
import { findPendingUnifiedApproval, removePendingUnifiedSubmission, savePendingUnifiedSubmission } from '../../../../domains/unified/core/submit-tracking';
import type { TradeExecutionContext } from '../execution';

export async function runUnifiedSubmitRuntime(context: TradeExecutionContext): Promise<void> {
  if (context.quote.sourceId !== 'unified-v7' || !isUnifiedV7RawQuote(context.quote.raw)) {
    throw new Error('UNIFIED_SOURCE_CHANGED');
  }
  return context.execute({
    tracking: {
      namespace: 'unified',
      findPendingApproval: findPendingUnifiedApproval,
      save: savePendingUnifiedSubmission,
      remove: removePendingUnifiedSubmission,
    },
  });
}
