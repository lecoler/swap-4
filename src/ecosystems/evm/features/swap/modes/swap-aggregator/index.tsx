import { SwapSubmitAction, type SwapSubmitActionProps } from '../../components/submit/SwapSubmitAction';
import { isAggregatorQuote, AGGREGATOR_SOURCE_ID } from '../../../../domains/swap-aggregator/types';
import { findPendingOnchainApproval, savePendingOnchainSubmission, removePendingOnchainSubmission } from '../../../../domains/wallet/onchain-submit-tracking';
import { resolveAggregatorContractError } from '../../../../domains/swap-aggregator/contract-error';
import { executionFailure } from '../failure';
import type { TradeExecutionContext } from '../execution';
import { t } from '../../../../../../shared/i18n';
import { PoolDirectoryError } from './pool-directory';
import { isUserRejectedError } from '../../../../../../shared/errors/onchain-error';
import { OnchainSubmitPrecheckError } from '../../../../domains/wallet/onchain-submit-precheck';
import { FailedLegNoRouteError, FailedLegRecoveryError, recordFailedLeg } from '../../../../domains/swap-aggregator/failed-legs';
import { assertAdapterConfig, QuoteConfigError } from '../../../../domains/swap-aggregator/adapter-config';
import { quoteConfigMessage } from './quote-config-message';
export { protection } from './protection';

export function TradeButton(props: SwapSubmitActionProps) { return <SwapSubmitAction {...props} />; }
export async function submit(context: TradeExecutionContext) {
  if (context.quote.sourceId !== AGGREGATOR_SOURCE_ID || !isAggregatorQuote(context.quote.raw)) throw new Error('AGGREGATOR_QUOTE_REQUIRED');
  assertAdapterConfig(context.quote.raw.deployment.chainId);
  try {
    return await context.execute({ tracking: {
      namespace: 'swap-aggregator',
      findPendingApproval: (chain, wallet, tx) => findPendingOnchainApproval('swap-aggregator', chain, wallet, tx),
      save: (entry) => savePendingOnchainSubmission('swap-aggregator', entry),
      remove: (chain, wallet, id) => removePendingOnchainSubmission('swap-aggregator', chain, wallet, id),
    } });
  } catch (error) {
    if (!context.quote.raw.serverQuote && error instanceof OnchainSubmitPrecheckError && error.stage === 'estimate-gas'
      && error.transaction?.to.toLowerCase() === context.quote.raw.deployment.contracts.SwapExecutor.toLowerCase()
      && !isUserRejectedError(error) && recordFailedLeg(error, context.quote.raw)) throw new FailedLegRecoveryError(context.quote.raw, error);
    throw error;
  }
}
export function describeError(error: unknown) {
  const generic = executionFailure(error);
  if (isUserRejectedError(error)) return generic;
  if (error instanceof FailedLegRecoveryError) return { ...generic, preflightFailed: false, recovery: 'quote' as const,
    message: t('The {{path}} route cannot be traded and has been temporarily excluded. Looking for another available route. Please wait for and review the new quote before submitting again.', { path: error.path }) };
  let cause: unknown = error;
  for (let i = 0; i < 8 && cause && typeof cause === 'object'; i++) {
    if (cause instanceof QuoteConfigError) return { ...generic, recovery: 'none' as const, message: quoteConfigMessage(cause) };
    if (cause instanceof FailedLegNoRouteError) return { ...generic, recovery: 'none' as const,
      message: t('The untradeable route has been temporarily excluded, but no other available route was found. Please try again later or change the amount.') };
    if (cause instanceof Error && cause.message === 'AGGREGATOR_FAILED_LEG_QUOTE_INCOMPLETE') return { ...generic, recovery: 'none' as const,
      message: t('Quote preview is unavailable. Please try again.') };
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
