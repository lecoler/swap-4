import type { Address } from '../types';

export enum FeeMode {
  FROM_INPUT = 0,
  FROM_OUTPUT = 1,
  FROM_OUTPUT_CONVERT = 2,
}

export interface RouteFiOnchainTokenConfig {
  symbol: string;
  address: Address;
  decimals: number;
  native?: boolean;
}

export interface RouteFiOnchainEnabledConfig {
  enabled: true;
  chainId: number;
  chainName: string;
  nativeCurrency: {
    name: string;
    symbol: string;
    decimals: number;
  };
  contracts: {
    quoteEngine: Address;
    swapExecutor: Address;
  };
  tokens: {
    BNB: RouteFiOnchainTokenConfig;
    WBNB: RouteFiOnchainTokenConfig;
    USDT: RouteFiOnchainTokenConfig;
    USDC: RouteFiOnchainTokenConfig;
  };
  baseTokenSymbols: readonly string[];
  defaultSlippageBps: number;
  defaultDeadlineSeconds: number;
}

export interface RouteFiOnchainDisabledConfig {
  enabled: false;
  chainId: number;
  chainName?: string;
  reason: string;
}

export type RouteFiOnchainConfig = RouteFiOnchainEnabledConfig | RouteFiOnchainDisabledConfig;

export interface QuoteParams {
  tokenIn: Address;
  tokenOut: Address;
  amountIn: bigint;
  amountOut: bigint;
  feeMode: FeeMode;
}

