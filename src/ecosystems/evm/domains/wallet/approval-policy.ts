import type { Address } from '../routefi/types';

export type Erc20ApprovalStrategy = 'direct' | 'reset-to-zero';

const ETHEREUM_MAINNET_CHAIN_ID = 1;
const ETHEREUM_USDT_ADDRESS = '0xdAC17F958D2ee523a2206206994597C13D831ec7';

function normalizeAddress(address: Address): string {
  return address.toLowerCase();
}

export function getErc20ApprovalStrategy(
  chainId: number,
  token: Address,
): Erc20ApprovalStrategy {
  return chainId === ETHEREUM_MAINNET_CHAIN_ID
    && normalizeAddress(token) === normalizeAddress(ETHEREUM_USDT_ADDRESS)
    ? 'reset-to-zero'
    : 'direct';
}

export function resolveErc20ApprovalAmounts(input: {
  chainId: number;
  token: Address;
  currentAllowance: bigint;
  requiredAmount: bigint;
  targetAmount: bigint;
  force?: boolean;
}): bigint[] {
  if (input.requiredAmount <= 0n || (!input.force && input.currentAllowance >= input.requiredAmount)) return [];
  if (
    input.currentAllowance > 0n
    && getErc20ApprovalStrategy(input.chainId, input.token) === 'reset-to-zero'
  ) {
    return [0n, input.targetAmount];
  }
  return [input.targetAmount];
}
