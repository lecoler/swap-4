import type { Address, Hex } from 'viem';
import type { Pool, InfinityKey } from '../../../../../domains/swap-aggregator/types';
import type { SubgraphSource } from './subgraph/types';
import type { GoPlusData } from '../../../../../domains/token-security/goplus-source';
import type { HoneypotPairsData } from '../../../../../domains/token-security/honeypot-pairs-source';

export type SourceId = 'dexscreener' | 'geckoterminal' | 'subgraph' | 'transit' | 'pancake' | 'quote3' | 'rhpools' | 'goplus' | 'honeypot' | 'uniswap' | 'metric' | 'dexpaprika';
export type Stage = 'light' | 'full';
export interface MarketDiscoveryContext {
  input: Address; output: Address; fixedHops: number;
  blocked: Address[]; fundraising: Address[];
}
export interface PoolSourceRequest {
  chainId: number; tokenIn: Address; tokenOut: Address;
  marketContext?: MarketDiscoveryContext;
  /** Already known metadata only; source discovery never requests decimals by RPC. */
  tokenDecimals?: Record<string, number>;
}
export type PoolSourceSubscription = PoolSourceRequest & {
  type: Stage;
  /** Rearm light after a failed quote; wait for changed, usable metadata. */
  afterVersion?: string;
};
export interface SourceProfile {
  chainId: number; revision: string; common: Address[]; hot: Address[]; wrappedNative: Address;
  subgraphs?: readonly SubgraphSource[];
  transit?: { endpoint: string; sampleAmounts?: Record<string, string> };
  pancake?: { endpoint: string };
  quote3?: { endpoint: string; sampleAmounts?: Record<string, string> };
  tokenDecimals?: Record<string, number>;
  networks: Partial<Record<SourceId, string>>;
  managers: Address[]; lightMs: number; cacheMs: number; timeoutMs: number;
  infinitySources?: readonly { protocol: 4 | 5; manager: Address }[];
}
export interface DepthObservation {
  source: SourceId; metric: 'usd' | 'reserve0' | 'reserve1' | 'liquidity' | 'sqrtPriceX96' | 'tick' | 'lpFee' | 'protocolFee'; value: string;
  fetchedAt: number; updatedAt?: number;
}
export interface SourcePool {
  id: Hex; protocol?: 0 | 1 | 2 | 3 | 4 | 5; manager?: Address;
  infinityKey?: InfinityKey;
  token0?: Address; token1?: Address; key?: Pool['key']; fee?: number;
  queriedTokens: Address[]; observations: DepthObservation[]; sources: SourceId[];
}
export interface SourceState {
  source: SourceId; status: 'pending' | 'ready' | 'skipped' | 'error'; pages: number; pools: number;
  coverage: 'complete' | 'partial' | 'unknown'; error?: string;
  pairs?: number;
}
/** Currency adjacency only; does not assert that any particular pool exists. */
export interface SourcePair { token0: Address; token1: Address }
export interface PoolSourceEvent {
  error?: string;
  type: Stage; chainId: number; requestKey: string; collectionId: number;
  status: 'ready' | 'empty' | 'error'; dispatchReason: 'connected' | 'deadline' | 'settled';
  pools: SourcePool[]; unresolved: SourcePool[]; candidateVersion: string;
  pairs?: SourcePair[];
  settled: boolean; coverage: 'complete' | 'partial' | 'unknown'; sources: SourceState[];
}
export interface PoolSourceService {
  subscribe(request: PoolSourceSubscription, listener: (event: PoolSourceEvent) => void): () => void;
}
export interface TokenSourceData { goplus: GoPlusData; honeypot: HoneypotPairsData }
export type WorkerInput = { kind: 'subscribe'; id: number; request: PoolSourceSubscription; profile: SourceProfile }
  | { kind: 'cancel'; id: number }
  | { kind: 'token-result'; id: number; result?: TokenSourceData[keyof TokenSourceData]; error?: string };
export type WorkerOutput = { kind: 'ready' } | { kind: 'result'; id: number; event: PoolSourceEvent }
  | { kind: 'token-read'; source: keyof TokenSourceData; id: number; chainId: number; token: string; maxAgeMs: number }
  | { kind: 'token-cancel'; id: number };
