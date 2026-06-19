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

export interface RouteFiOnchainRouteLeg {
  protocolType: number;
  venueKey: `0x${string}`;
  adapter: Address;
  tokenIn: Address;
  tokenOut: Address;
  pool: Address;
  fee: number;
  adapterData: `0x${string}`;
  poolHops: number;
}

export interface RouteFiOnchainRoute {
  legs: RouteFiOnchainRouteLeg[];
  poolHopCount: number;
  routeHash: `0x${string}`;
}

export interface RouteFiOnchainQuoteResult {
  ok: boolean;
  route: RouteFiOnchainRoute;
  amountIn: bigint;
  amountOut: bigint;
  amountOutMin: bigint;
  requiredAmountIn: bigint;
  maxAmountIn: bigint;
  feeAmount: bigint;
  feeToken: Address;
  candidateCount: bigint;
  failedCandidateCount: bigint;
  reason: `0x${string}`;
}

export interface RouteFiOnchainRawQuote {
  params: QuoteParams;
  quote: RouteFiOnchainQuoteResult;
  config: RouteFiOnchainEnabledConfig;
}
