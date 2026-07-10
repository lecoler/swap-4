import { ZERO_ADDRESS } from '../../../config/chains';
import type { Address } from '../types';
import { getRouteFiOnchainConfig } from './config';
import { FeeMode } from './types';

export { FeeMode };

function normalizeAddress(address: string): Address {
  return address.toLowerCase() as Address;
}

function isNativeToken(address: string): boolean {
  return normalizeAddress(address) === ZERO_ADDRESS;
}

export function normalizeForBaseCheck(chainId: number, token: string): Address {
  const config = getRouteFiOnchainConfig(chainId);
  if (!config.enabled) return normalizeAddress(token);
  // CA 规则：BNB 用 ZERO_ADDRESS 传参，但判断 base token 时要视为 WBNB。
  return isNativeToken(token) ? config.tokens.WBNB.address : normalizeAddress(token);
}

export function isBaseToken(chainId: number, token: string): boolean {
  const config = getRouteFiOnchainConfig(chainId);
  if (!config.enabled) return false;
  const normalized = normalizeForBaseCheck(chainId, token);
  return [config.tokens.WBNB.address, config.tokens.USDT.address, config.tokens.USDC.address].some(
    (address) => normalizeAddress(address) === normalized,
  );
}

export function inferOnchainFeeMode(chainId: number, tokenIn: string, tokenOut: string): FeeMode {
  const inputIsBase = isBaseToken(chainId, tokenIn);
  const outputIsBase = isBaseToken(chainId, tokenOut);

  if (!inputIsBase && !outputIsBase) {
    throw new Error('TOKEN_TO_TOKEN_NOT_ALLOWED');
  }

  // 固定路线按币对方向推导；极速 Exact Input 的 feeMode=1 由 quote context 显式覆盖。
  return inputIsBase ? FeeMode.FROM_INPUT : FeeMode.FROM_OUTPUT;
}
