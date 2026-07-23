import { isCommonTokenAddress } from '../../tokens/common-tokens';
import { getRouteFiOnchainConfig } from './config';
import { FeeMode } from './types';

export { FeeMode };

export function isRouteFiOnchainEnabled(chainId: number): boolean {
  return getRouteFiOnchainConfig(chainId).enabled;
}

export function isBaseToken(chainId: number, token: string): boolean {
  return isRouteFiOnchainEnabled(chainId) && isCommonTokenAddress(chainId, token);
}

export function inferOnchainFeeMode(chainId: number, tokenIn: string, tokenOut: string): FeeMode {
  const inputIsBase = isBaseToken(chainId, tokenIn);
  const outputIsBase = isBaseToken(chainId, tokenOut);

  if (!inputIsBase && !outputIsBase) {
    throw new Error('TOKEN_TO_TOKEN_NOT_ALLOWED');
  }

  // 固定路线按币对方向推导；调用方也可通过 quote context 显式指定 feeMode。
  return inputIsBase ? FeeMode.FROM_INPUT : FeeMode.FROM_OUTPUT;
}
