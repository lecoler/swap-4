import { t } from '../../../../../../shared/i18n';
import { ZERO_ADDRESS } from '../../../../config/chains';
import type { QuoteRequestContext } from '../../quote-source';

function sameAddress(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase();
}

export function isBscInternalAggregatorRequestSupersededError(error: unknown): boolean {
  return error instanceof Error
    && error.message === 'BSC_INTERNAL_AGGREGATOR_REQUEST_SUPERSEDED';
}

export function isBscInternalAggregatorFallbackError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /NO_ROUTE|NO_SETTLEMENT_ROUTE|UNSUPPORTED|RPC|TIMEOUT|NETWORK|FETCH|429|RATE.?LIMIT|CONNECTION|TEMPORAR(?:Y|ILY)|UNAVAILABLE/i
    .test(message);
}

/**
 * 聚合失败只能在当前可见边界币本来就能走官方直连时回退。
 * 其他 common token 必须保留币对并明确报无路线，不能静默换币。
 */
export function canFallbackBscInternalAggregatorToOfficial(input: {
  error: unknown;
  context: QuoteRequestContext;
}): boolean {
  const intent = input.context.internalAggregatorIntent;
  if (!intent || !isBscInternalAggregatorFallbackError(input.error)) return false;
  const selectedBoundaryTokenAddress = intent.direction === 'buy'
    ? intent.selectedInputTokenAddress
    : intent.selectedOutputTokenAddress;
  if (sameAddress(selectedBoundaryTokenAddress, intent.actualRaisedTokenAddress)) return true;
  if (!sameAddress(selectedBoundaryTokenAddress, ZERO_ADDRESS)) return false;
  if (sameAddress(intent.actualRaisedTokenAddress, ZERO_ADDRESS)) return true;
  return input.context.internalIntent?.executionRoute === 'native-direct'
    || input.context.internalIntent?.executionRoute === 'fourmeme-native-bridge'
    || input.context.internalIntent?.executionRoute === 'flap-native-bridge';
}

export function friendlyBscInternalAggregatorError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/NO_ROUTE|NO_SETTLEMENT_ROUTE/.test(message)) {
    return t('No internal-market aggregation route is available for this token pair.');
  }
  if (/OPENFOUR_PROOF_REQUIRED/.test(message)) {
    return t('This OpenFour pool requires proof data and cannot use aggregation yet.');
  }
  if (/CONFIG_CHANGED|CAPABILITY_CHANGED|IDENTITY_CHANGED|ROUTE_|INTERNAL_LEG/.test(message)) {
    return t('The internal-market aggregation configuration changed. Refresh and try again.');
  }
  if (/RPC|TIMEOUT|NETWORK|429/i.test(message)) {
    return t('The RPC node is temporarily unavailable. Switching nodes and retrying.');
  }
  return t('The internal-market aggregation quote is unavailable. Switch to another pair and try again.');
}
