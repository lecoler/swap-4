import type { RouteFiExecutionMode } from '../../../domains/routefi/onchain/final-quote';
import type { FeeMode, QuoteSide } from '../../../domains/routefi/types';

export type EditedSide = 'pay' | 'receive';

export function quoteSideFromEditedSide(side: EditedSide): QuoteSide {
  return side === 'pay' ? 'EXACT_INPUT' : 'EXACT_OUTPUT';
}

export function resolveRouteFiQuoteFeeMode(
  executionMode: RouteFiExecutionMode,
  quoteSide: QuoteSide,
): FeeMode {
  return executionMode === 'fast-swap' && quoteSide === 'EXACT_INPUT'
    ? 'FROM_OUTPUT'
    : 'FROM_INPUT';
}
