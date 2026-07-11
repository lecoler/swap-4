import { FeeMode as OnchainFeeMode, inferOnchainFeeMode } from '../../../domains/routefi/onchain/fee-mode';
import type { FeeMode, QuoteSide } from '../../../domains/routefi/types';

export type EditedSide = 'pay' | 'receive';

export function quoteSideFromEditedSide(side: EditedSide): QuoteSide {
  return side === 'pay' ? 'EXACT_INPUT' : 'EXACT_OUTPUT';
}

export function inferRouteFiQuoteFeeMode(chainId: number, tokenIn: string, tokenOut: string): FeeMode {
  const feeMode = inferOnchainFeeMode(chainId, tokenIn, tokenOut);
  if (feeMode === OnchainFeeMode.FROM_OUTPUT) return 'FROM_OUTPUT';
  if (feeMode === OnchainFeeMode.FROM_OUTPUT_CONVERT) return 'FROM_OUTPUT_CONVERT';
  return 'FROM_INPUT';
}
