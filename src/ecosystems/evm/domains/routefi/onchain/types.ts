import type { Address } from '../../trading/types';

export enum FeeMode {
  FROM_INPUT = 0,
  FROM_OUTPUT = 1,
  FROM_OUTPUT_CONVERT = 2,
}

export interface RouteFiOnchainEnabledConfig {
  accountSimulation?: 'exact-input-net-output';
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
  defaultSlippageBps: number;
  defaultDeadlineSeconds: number;
  venueMetadata?: Readonly<
    Record<
      string,
      {
        readonly label: string;
        readonly iconSrc?: string;
      }
    >
  >;
  unknownVenueLabel?: string;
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

export interface RouteFiExactOutputCompatibility {
  mode: 'tax-compensated-exact-input';
  requestedAmountOut: bigint;
  grossAmountOut: bigint;
  taxBps: number;
  marketSlippageBps: number;
}

export interface RouteFiOnchainRawQuote {
  params: QuoteParams;
  quote: RouteFiOnchainQuoteResult;
  config: RouteFiOnchainEnabledConfig;
  exactOutputCompatibility?: RouteFiExactOutputCompatibility;
}
