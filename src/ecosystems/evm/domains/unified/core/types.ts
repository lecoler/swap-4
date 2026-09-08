import type { Address } from '../../trading/types';
import type { RouteFiOnchainRoute, RouteFiOnchainRouteLeg } from '../../routefi/onchain/types';

export type UnifiedTradeMode = 'standard' | 'parent-child' | 'internal';
export type UnifiedQuoteSide = 'exactIn' | 'exactOut';

export interface UnifiedExecutionPlan {
  mainRoute: RouteFiOnchainRoute;
  feeRoute: RouteFiOnchainRoute;
  feeAnchor: Address;
  feeSettlement: Address;
  sourceFeeAmount: bigint;
  expectedUserAmountOut: bigint;
  userAmountOutMin: bigint;
  expectedSettledFee: bigint;
  feeAmountOutMin: bigint;
  behaviorFlags: bigint;
  planHash: `0x${string}`;
}

export interface UnifiedExactOutputPlan {
  executionPlan: UnifiedExecutionPlan;
  requiredAmountIn: bigint;
  maxAmountIn: bigint;
  planHash: `0x${string}`;
}

export interface UnifiedExactInputRequest {
  tokenIn: Address;
  tokenOut: Address;
  amountIn: bigint;
  slippageBps: number;
}

export interface UnifiedExactOutputRequest {
  tokenIn: Address;
  tokenOut: Address;
  amountOut: bigint;
  slippageBps: number;
}

export interface UnifiedChildRoutingHint {
  childToken: Address;
  router: Address;
  baseTokens: Address[];
}

export interface UnifiedV7RawQuote {
  kind: 'unified-single-plan-v7';
  profileRevision: string;
  abiAdapterRevision: string;
  mode: UnifiedTradeMode;
  quoteSide: UnifiedQuoteSide;
  deploymentLane: string;
  quoteFacade: Address;
  executor: Address;
  approvalSpender: Address;
  attemptGasLimit: bigint;
  request: UnifiedExactInputRequest | UnifiedExactOutputRequest;
  plan: UnifiedExecutionPlan | UnifiedExactOutputPlan;
  executionPlan: UnifiedExecutionPlan;
  route: RouteFiOnchainRoute;
  quotedAt: number;
  // Compatibility projection for existing details/readiness code. Never encode it with legacy ABI.
  params: {
    tokenIn: Address;
    tokenOut: Address;
    amountIn: bigint;
    amountOut: bigint;
    feeMode: 0 | 1 | 2;
  };
  quote: {
    ok: true;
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
  };
  config: {
    enabled: true;
    chainId: number;
    chainName: string;
    nativeCurrency: { name: string; symbol: string; decimals: number };
    contracts: { quoteEngine: Address; swapExecutor: Address };
    defaultSlippageBps: number;
    defaultDeadlineSeconds: number;
  };
}

export function isUnifiedV7RawQuote(value: unknown): value is UnifiedV7RawQuote {
  return Boolean(value && typeof value === 'object'
    && (value as { kind?: unknown }).kind === 'unified-single-plan-v7');
}

export function unifiedExecutionLegs(value: UnifiedV7RawQuote): readonly RouteFiOnchainRouteLeg[] {
  return value.executionPlan.mainRoute.legs;
}
