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
type AbiCandidates = ContractFunctionReturnType<typeof CANDIDATE_DISCOVERY_ABI, 'view', 'findCandidates'>;
export interface InfinityKey { currency0: Address; currency1: Address; hooks: Address; poolManager: Address; fee: number; parameters: Hex }
export type InfinityTemplate = Pick<InfinityKey, 'hooks' | 'fee' | 'parameters'>;
export interface InfinitySource { protocol: 4 | 5; manager: Address; templates?: readonly InfinityTemplate[] }
export type Pool = AbiCandidates['pools'][number] & { infinityKey?: InfinityKey };
export type Candidates = Omit<AbiCandidates, 'pools'> & {
  pools: readonly Pool[];
  snapshots?: readonly PoolSnapshot[];
  /** Mode-selected currency skeletons, native represented by wrappedNative. Never encoded in calldata. */
  currencyPaths?: readonly (readonly Address[])[];
  /** Chain-owned common currencies for final route construction; never encoded in calldata. */
  commonTokens?: readonly Address[];
  sourcePruned?: boolean;
};
type AbiDiscoveryRequest = ContractFunctionArgs<typeof CANDIDATE_DISCOVERY_ABI, 'view', 'findCandidates'>[0];
export type DiscoveryRequest = Omit<AbiDiscoveryRequest, 'v3Sources'> & {
  v3Sources: readonly (AbiDiscoveryRequest['v3Sources'][number] & { poolDeployer?: Address; poolType?: 'algebra-v1' })[];
  infinitySources?: readonly InfinitySource[];
};
export type RoutesRequest = ContractFunctionArgs<typeof PATH_QUOTER_ABI, 'nonpayable', 'quoteRoutesExactInput'>[0];
export type RoutesResult = ContractFunctionReturnType<typeof PATH_QUOTER_ABI, 'nonpayable', 'quoteRoutesExactInput'>;
/** Local route assembly input, not a call to the retired on-chain enumerator. */
export interface SearchRequest {
  candidates: Candidates;
  bindings: readonly { adapter: Address; forwardHookData: Hex; reverseHookData: Hex; forwardContext: Hex; reverseContext: Hex }[];
  amount: bigint;
  largestPoolIds: readonly Hex[];
  depthFiltered: boolean;
  context: RoutesRequest['context'];
}
export type SearchResult = RoutesResult['result'];
export type BatchSearchResult = Omit<RoutesResult, 'feeConfigHash'> & { cursor: Hex };
export type QuoteLeg = RoutesRequest['routes'][number][number];
/** Immutable identities can be quoted directly; this does not claim measured liquidity. */
export type RouteGraph = Pick<Candidates, 'tokenIn' | 'tokenOut' | 'wrappedNative' | 'maxHops' | 'pools' | 'first' | 'last' | 'currencyPaths' | 'commonTokens'>;
export type KnownPoolRoutes = RouteGraph & { kind: 'known-pools' };
/** An already verified quote; never submit its plan to PathQuoter a second time. */
export type FastQuoteStage = RouteGraph & { kind: 'fast-quote'; result: SearchResult; quotedAt: number; serverQuote?: boolean };
export type CandidateStage = Candidates | KnownPoolRoutes | FastQuoteStage | import('./layered-types').LayeredCandidates;
export type RouteSearchRequest = Omit<SearchRequest, 'candidates'> & { candidates: RouteGraph; allowLeg?: (leg: QuoteLeg) => boolean };
export type SwapResult = ContractFunctionReturnType<typeof EXECUTOR_ABI, 'payable', 'swapExactInput'>;
export type FeeConfig = ContractFunctionReturnType<typeof EXECUTOR_ABI, 'view', 'getFeeConfig'>;
export type Boundary = Candidates['first'];

export interface AggregatorDeployment {
  chainId: number;
  revision: string;
  /** Compatibility verified against the generated frontend ABI during deployment. */
  abiRevision?: string;
  /** Actual factory/manager -> adapter. Required when a protocol has multiple venues. */
  sourceAdapters?: Readonly<Record<string, Address>>;
  /** Enabled only after a verified Metric adapter deployment; BSC first. */
  metric?: { factory: Address; adapter: Address };
  /** Verified protocol routers whose public asset differs from their V2 settlement currency. */
  routerMarkets?: readonly { adapter: Address; router: Address; factory: Address; label: string; buy: boolean; sell: boolean }[];
  adapterMetadata?: Readonly<Record<string, { label: string; protocolType: 2 | 3; fee?: number }>>;
  /** Set only from a verified deployment with readV2/V3/V4Snapshots. */
  poolSnapshots?: boolean;
  /** Enabled only after the candidate deployment verifies readSnapshotPage. */
  snapshotPages?: boolean;
  /** Verified candidate deployment can resolve requested identities and read snapshots together. */
  identitySnapshots?: boolean;
  infinitySnapshots?: boolean;
  contracts: {
    SwapExecutor: Address;
    CandidatePools: Address;
    FixedRouteQuoter: Address;
    PathQuoter: Address;
    LayeredPathQuoter?: Address;
    UniswapV2Adapter: Address;
    UniswapV3Adapter?: Address;
    UniswapV4Adapter?: Address;
    PancakeV2Adapter?: Address;
    FstSwapV2Adapter?: Address;
    PancakeV3Adapter?: Address;
    PotatoV2Adapter?: Address;
    DyorV2Adapter?: Address;
    AlgebraV1Adapter?: Address;
    InfinityCLAdapter?: Address;
    InfinityBinAdapter?: Address;
    PonsV2CurveAdapter?: Address;
    FlapCurveAdapter?: Address;
    FourMemeCurveAdapter?: Address;
    OpenFourCurveAdapter?: Address;
    CheeseCurveAdapter?: Address;
    GeniusCurveAdapter?: Address;
  };
}
export type RouteSelector = (request: RouteSearchRequest, candidates: Candidates, exactOutput: boolean) => {
  routes: QuoteLeg[][]; pruned: boolean;
};
export interface CandidateSelection {
  candidates: Candidates;
  largestPoolIds: readonly Hex[];
  depthFiltered: boolean;
}

export interface RawAggregatorQuote {
  /** Server owns discovery/search/probing; the browser only refreshes its fixed plan. */
  serverQuote?: boolean;
  kind: 'swap-aggregator-v1';
  deployment: AggregatorDeployment;
  context: QuoteRequestContext;
  quoteContext: SearchRequest['context'];
  quote: RouteQuote;
  createdAt: number;
  routeHash: Hex;
  request: SwapRequest;
  /** Official direct-debit protocols may require approval to their manager. */
  approvalSpender?: Address;
  evaluationComplete: boolean;
  prunedByK: boolean;
  liquidityFiltered: boolean;
  depthFiltered: boolean;
}
export function isAggregatorQuote(value: unknown): value is RawAggregatorQuote {
  return Boolean(value && typeof value === 'object' && 'kind' in value && value.kind === 'swap-aggregator-v1');
}
