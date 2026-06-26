import { ZERO_ADDRESS } from '../../../config/chains';
import type { RouteFiOnchainConfig, RouteFiOnchainDisabledConfig } from './types';

const DEFAULT_DISABLED_REASON = 'RouteFi Onchain CA is not enabled on this chain';

export const ROUTEFI_ONCHAIN_CONFIG: Record<number, RouteFiOnchainConfig> = {
  56: {
    enabled: true,
    chainId: 56,
    chainName: 'BNB Smart Chain',
    nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
    contracts: {
      quoteEngine: '0x37c056B6AE981294607A275340e5e14ecc3dB319',
      swapExecutor: '0xF1a6Ed9199BeD4332ABCe3dF59Bef0e0979B6f12',
    },
    tokens: {
      // 用户选择 BNB 时，CA 合约参数使用 ZERO_ADDRESS；base 判断时再映射为 WBNB。
      BNB: { symbol: 'BNB', address: ZERO_ADDRESS, decimals: 18, native: true },
      WBNB: { symbol: 'WBNB', address: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', decimals: 18 },
      USDT: { symbol: 'USDT', address: '0x55d398326f99059ff775485246999027b3197955', decimals: 18 },
      USDC: { symbol: 'USDC', address: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d', decimals: 18 },
    },
    baseTokenSymbols: ['BNB', 'WBNB', 'USDT', 'USDC'],
    defaultSlippageBps: 100,
    defaultDeadlineSeconds: 300,
  },
  1: {
    enabled: false,
    chainId: 1,
    chainName: 'Ethereum',
    reason: DEFAULT_DISABLED_REASON,
  },
  8453: {
    enabled: false,
    chainId: 8453,
    chainName: 'Base',
    reason: DEFAULT_DISABLED_REASON,
  },
  196: {
    enabled: false,
    chainId: 196,
    chainName: 'XLayer',
    reason: DEFAULT_DISABLED_REASON,
  },
};

export function getRouteFiOnchainConfig(chainId: number): RouteFiOnchainConfig {
  return ROUTEFI_ONCHAIN_CONFIG[chainId] ?? createDisabledConfig(chainId);
}

function createDisabledConfig(chainId: number): RouteFiOnchainDisabledConfig {
  return {
    enabled: false,
    chainId,
    reason: DEFAULT_DISABLED_REASON,
  };
}

