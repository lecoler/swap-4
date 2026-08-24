import type { EvmInternalMarketAggregatorProfile, InternalPoolKind } from '../../../../config/chain-registration';
import type { InternalPoolMatch } from '../internal-pool-types';
import type { Address } from '../../../routefi/types';

export type Hex = `0x${string}`;

export const BSC_INTERNAL_AGGREGATOR_PROVIDER = 'bsc-internal-aggregator-v1' as const;
export const BSC_INTERNAL_AGGREGATOR_FEE_MODE = 0 as const;

export interface BscInternalAggregatorQuoteParams {
  tokenIn: Address;
  tokenOut: Address;
  amountIn: bigint;
  amountOut: bigint;
  feeMode: typeof BSC_INTERNAL_AGGREGATOR_FEE_MODE;
}

export interface BscInternalAggregatorRouteLeg {
  protocolType: number;
  venueKey: Hex;
  adapter: Address;
  tokenIn: Address;
  tokenOut: Address;
  pool: Address;
  fee: number;
  adapterData: Hex;
  poolHops: number;
}

export interface BscInternalAggregatorRoute {
  legs: readonly BscInternalAggregatorRouteLeg[];
  poolHopCount: number;
  routeHash: Hex;
}

export interface BscInternalAggregatorQuoteResult {
  ok: boolean;
  route: BscInternalAggregatorRoute;
  amountIn: bigint;
  amountOut: bigint;
  /** 合约内部固定容差，仅解码用于诊断；不得作为用户最小接收。 */
  amountOutMin: bigint;
  requiredAmountIn: bigint;
  maxAmountIn: bigint;
  feeAmount: bigint;
  feeToken: Address;
  candidateCount: bigint;
  failedCandidateCount: bigint;
  reason: Hex;
}

export interface BscInternalAggregatorIntent {
  provider: typeof BSC_INTERNAL_AGGREGATOR_PROVIDER;
  chainId: 56;
  kind: InternalPoolKind;
  direction: 'buy' | 'sell';
  quoteSide: 'exactIn' | 'exactOut';
  selectedInputTokenAddress: Address;
  selectedOutputTokenAddress: Address;
  nativeIn: boolean;
  nativeOut: boolean;
  quoteParamTokenInAddress: Address;
  quoteParamTokenOutAddress: Address;
  routeInputTokenAddress: Address;
  routeOutputTokenAddress: Address;
  mainTokenAddress: Address;
  actualRaisedTokenAddress: Address;
  settlementRouteTokenAddress: Address;
  venueKey: Hex;
  adapterAddress: Address;
  adapterData: Hex;
  adapterDataHash: Hex;
  quoteEngineAddress: Address;
  swapExecutorAddress: Address;
  approvalSpenderAddress: Address;
  capabilityRevision: string;
  configVersion: string;
}

export interface BscInternalAggregatorRawQuote {
  executionProvider: typeof BSC_INTERNAL_AGGREGATOR_PROVIDER;
  kind: InternalPoolKind;
  match: InternalPoolMatch;
  intent: BscInternalAggregatorIntent;
  selectedInputToken: Address;
  selectedOutputToken: Address;
  nativeIn: boolean;
  nativeOut: boolean;
  quoteParamTokenIn: Address;
  quoteParamTokenOut: Address;
  routeInputToken: Address;
  routeOutputToken: Address;
  mainToken: Address;
  actualRaisedToken: Address;
  settlementRouteToken: Address;
  params: BscInternalAggregatorQuoteParams;
  route: BscInternalAggregatorRoute;
  quote: BscInternalAggregatorQuoteResult;
  effectiveSlippageBps: number;
  previewAmountOutMin: bigint;
  quoteEngine: Address;
  swapExecutor: Address;
  approvalSpender: Address;
  adapter: Address;
  venueKey: Hex;
  adapterDataHash: Hex;
  capabilityRevision: string;
  configVersion: string;
  routeCacheIdentity: string;
  executionIdentityBase: string;
  executableIdentity: string;
  recipient?: Address;
  quotedAt: number;
}

export type BscInternalAggregatorProfile = EvmInternalMarketAggregatorProfile<56>;

export function isBscInternalAggregatorRawQuote(value: unknown): value is BscInternalAggregatorRawQuote {
  return Boolean(
    value
    && typeof value === 'object'
    && (value as { executionProvider?: unknown }).executionProvider === BSC_INTERNAL_AGGREGATOR_PROVIDER,
  );
}
