import { SwapSubmitAction, type SwapSubmitActionProps } from '../../components/submit/SwapSubmitAction';
import { isAggregatorQuote, AGGREGATOR_SOURCE_ID } from '../../../../domains/swap-aggregator/types';
import { findPendingOnchainApproval, savePendingOnchainSubmission, removePendingOnchainSubmission } from '../../../../domains/wallet/onchain-submit-tracking';
import { resolveAggregatorContractError } from '../../../../domains/swap-aggregator/contract-error';
import { executionFailure } from '../failure';
import type { TradeExecutionContext } from '../execution';
import { t } from '../../../../../../shared/i18n';
import { PoolDirectoryError } from './pool-directory';
import { isUserRejectedError } from '../../../../../../shared/errors/onchain-error';
export { protection } from './protection';

export function TradeButton(props: SwapSubmitActionProps) { return <SwapSubmitAction {...props} />; }
export async function submit(context: TradeExecutionContext) {
  if (context.quote.sourceId !== AGGREGATOR_SOURCE_ID || !isAggregatorQuote(context.quote.raw)) throw new Error('AGGREGATOR_QUOTE_REQUIRED');
  return context.execute({ tracking: {
    namespace: 'swap-aggregator',
    findPendingApproval: (chain, wallet, tx) => findPendingOnchainApproval('swap-aggregator', chain, wallet, tx),
    save: (entry) => savePendingOnchainSubmission('swap-aggregator', entry),
    remove: (chain, wallet, id) => removePendingOnchainSubmission('swap-aggregator', chain, wallet, id),
  } });
}
export function describeError(error: unknown) {
  const generic = executionFailure(error);
  if (isUserRejectedError(error)) return generic;
  let cause: unknown = error;
  for (let i = 0; i < 8 && cause && typeof cause === 'object'; i++) {
    if (cause instanceof PoolDirectoryError) return { ...generic, message: t('Quote preview is unavailable. Please try again.'),
      recovery: 'quote' as const, diagnostic: { event: 'pool-directory', code: cause.code } };
    cause = (cause as { cause?: unknown }).cause;
  }
  const decoded = resolveAggregatorContractError(error);
  const message = error instanceof Error ? error.message : '';
  return { ...generic, message: decoded?.message ?? generic.message,
    recovery: message === 'AGGREGATOR_ALLOWANCE_NOT_READY' ? 'allowance' as const
      : ['AGGREGATOR_QUOTE_CONTEXT_CHANGED', 'AGGREGATOR_QUOTE_EXPIRED'].includes(message) || decoded?.code === 'INSUFFICIENT_OUTPUT' ? 'quote' as const : generic.recovery };
}
