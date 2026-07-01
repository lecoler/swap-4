import type { QuoteSide } from '../../../domains/routefi/types';

export type EditedSide = 'pay' | 'receive';

export function quoteSideFromEditedSide(side: EditedSide): QuoteSide {
  return side === 'pay' ? 'EXACT_INPUT' : 'EXACT_OUTPUT';
}
