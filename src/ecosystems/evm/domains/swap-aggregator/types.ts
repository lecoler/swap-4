import type { Address, ContractFunctionArgs, ContractFunctionReturnType, Hex } from 'viem';
import type { QuoteRequestContext } from '../quotes/quote-source';
import type { EXECUTOR_ABI } from './abi/SwapExecutor';
import type { CANDIDATE_DISCOVERY_ABI } from './abi/CandidateDiscovery';
import type { PATH_QUOTER_ABI } from './abi/PathQuoter';
import type { FIXED_QUOTER_ABI } from './abi/FixedRouteQuoter';

export const AGGREGATOR_SOURCE_ID = 'external:swap-aggregator' as const;
export type SwapRequest = ContractFunctionArgs<typeof EXECUTOR_ABI, 'payable', 'swapExactInput'>[0];
export type ExecutionPlan = SwapRequest['plan'];
export type RouteQuote = ContractFunctionReturnType<typeof FIXED_QUOTER_ABI, 'nonpayable', 'requoteFixedExactInput'>;
export interface PoolSnapshot {
  depth: bigint; state: number; reserve0: bigint; reserve1: bigint;
  sqrtPriceX96: bigint; tick: number; lpFee: number; protocolFee: number;
}
export type Candidates = ContractFunctionReturnType<typeof CANDIDATE_DISCOVERY_ABI, 'view', 'findCandidates'> & {
  snapshots?: readonly PoolSnapshot[];
  /** Mode-selected currency skeletons, native represented by wrappedNative. Never encoded in calldata. */
  currencyPaths?: readonly (readonly Address[])[];
  sourcePruned?: boolean;
};
export type DiscoveryRequest = ContractFunctionArgs<typeof CANDIDATE_DISCOVERY_ABI, 'view', 'findCandidates'>[0];
export type SearchRequest = ContractFunctionArgs<typeof PATH_QUOTER_ABI, 'nonpayable', 'quoteBestExactInput'>[0];
export type SearchResult = ContractFunctionReturnType<typeof PATH_QUOTER_ABI, 'nonpayable', 'quoteBestExactInput'>;
export type BatchSearchResult = ContractFunctionReturnType<typeof PATH_QUOTER_ABI, 'nonpayable', 'quoteBestExactInputBatch'>;
export type RoutesRequest = ContractFunctionArgs<typeof PATH_QUOTER_ABI, 'nonpayable', 'quoteRoutesExactInput'>[0];
export type RoutesResult = ContractFunctionReturnType<typeof PATH_QUOTER_ABI, 'nonpayable', 'quoteRoutesExactInput'>;
export type QuoteLeg = RoutesRequest['routes'][number][number];
/** Immutable identities can be quoted directly; this does not claim measured liquidity. */
export type RouteGraph = Pick<Candidates, 'tokenIn' | 'tokenOut' | 'wrappedNative' | 'maxHops' | 'pools' | 'first' | 'last' | 'currencyPaths'>;
export type KnownPoolRoutes = RouteGraph & { kind: 'known-pools' };
export type CandidateStage = Candidates | KnownPoolRoutes;
export type RouteSearchRequest = Omit<SearchRequest, 'candidates'> & { candidates: RouteGraph };
export type SwapResult = ContractFunctionReturnType<typeof EXECUTOR_ABI, 'payable', 'swapExactInput'>;
export type FeeConfig = ContractFunctionReturnType<typeof EXECUTOR_ABI, 'view', 'getFeeConfig'>;
export type Pool = Candidates['pools'][number];
export type Boundary = Candidates['first'];

export interface AggregatorDeployment {
  chainId: number;
  revision: string;
  /** Set only from a verified deployment with readV2/V3/V4Snapshots. */
  poolSnapshots?: boolean;
  /** Enabled only after the candidate deployment verifies readSnapshotPage. */
  snapshotPages?: boolean;
  /** Verified candidate deployment can resolve requested identities and read snapshots together. */
  identitySnapshots?: boolean;
  contracts: {
    SwapExecutor: Address;
    CandidatePools: Address;
    FixedRouteQuoter: Address;
    PathQuoter: Address;
    UniswapV2Adapter: Address;
    UniswapV3Adapter: Address;
    UniswapV4Adapter: Address;
    PonsV2CurveAdapter?: Address;
    FlapCurveAdapter?: Address;
  };
}
export type RouteSelector = (request: SearchRequest, candidates: Candidates, exactOutput: boolean) => {
  routes: QuoteLeg[][]; pruned: boolean;
};
export interface CandidateSelection {
  candidates: Candidates;
  largestPoolIds: readonly Hex[];
  depthFiltered: boolean;
}

export interface RawAggregatorQuote {
  kind: 'swap-aggregator-v1';
  deployment: AggregatorDeployment;
  context: QuoteRequestContext;
  quoteContext: SearchRequest['context'];
  quote: RouteQuote;
  createdAt: number;
  routeHash: Hex;
  request: SwapRequest;
  evaluationComplete: boolean;
  prunedByK: boolean;
  liquidityFiltered: boolean;
  depthFiltered: boolean;
}
export function isAggregatorQuote(value: unknown): value is RawAggregatorQuote {
  return Boolean(value && typeof value === 'object' && 'kind' in value && value.kind === 'swap-aggregator-v1');
}
