import { t } from '../../../../../shared/i18n';
import { getEvmExecutionErrorCode, formatEvmExecutionError, type EvmExecutionErrorCode } from '../../wallet/execution-errors';
import { decodeRouteFiContractReason, formatRouteFiContractError } from './contract-error';

export type RouteFiOnchainErrorCode = EvmExecutionErrorCode;
export const decodeQuoteReason = decodeRouteFiContractReason;

const ROUTEFI_QUOTE_READ_ITEM_IDS = new Set([
  'routefi.quote',
  'routefi.routeDiscovery',
  'routefi.seedQuote',
]);

function isEmptyRouteFiQuoteReadRevert(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== 'object' || depth > 6) return false;
  const value = error as Record<string, unknown>;
  if (
    value.name === 'AggregateReadItemError'
    && typeof value.itemId === 'string'
    && ROUTEFI_QUOTE_READ_ITEM_IDS.has(value.itemId)
    && value.returnData === '0x'
  ) {
    return true;
  }
  return isEmptyRouteFiQuoteReadRevert(value.cause, depth + 1)
    || isEmptyRouteFiQuoteReadRevert(value.error, depth + 1);
}

export function getRouteFiOnchainErrorCode(error: unknown): RouteFiOnchainErrorCode | undefined {
  return getEvmExecutionErrorCode(error, decodeQuoteReason);
}

export function formatRouteFiOnchainError(error: unknown): string | undefined {
  const contractMessage = formatRouteFiContractError(error);
  if (contractMessage) return contractMessage;
  if (isEmptyRouteFiQuoteReadRevert(error)) return t('No available trading route for this pair.');
  return formatEvmExecutionError(error, getRouteFiOnchainErrorCode(error));
}
