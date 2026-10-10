import type { Address, Hex } from 'viem';
import type { Pool } from '../../../../../domains/swap-aggregator/types';
import type { SubgraphSource } from './subgraph/types';
import type { GoPlusData } from '../../../../../domains/token-security/goplus-source';

export type SourceId = 'dexscreener' | 'geckoterminal' | 'subgraph' | 'transit' | 'rhpools' | 'goplus';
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
  tokenDecimals?: Record<string, number>;
  networks: Partial<Record<SourceId, string>>;
  managers: Address[]; lightMs: number; cacheMs: number; timeoutMs: number;
}
export interface DepthObservation {
  source: SourceId; metric: 'usd' | 'reserve0' | 'reserve1' | 'liquidity'; value: string;
  fetchedAt: number; updatedAt?: number;
}
export interface SourcePool {
  id: Hex; protocol?: 0 | 1 | 2; manager?: Address;
  token0?: Address; token1?: Address; key?: Pool['key']; fee?: number;
  queriedTokens: Address[]; observations: DepthObservation[]; sources: SourceId[];
}
export interface SourceState {
  source: SourceId; status: 'pending' | 'ready' | 'skipped' | 'error'; pages: number; pools: number;
  coverage: 'complete' | 'partial' | 'unknown'; error?: string;
}
export interface PoolSourceEvent {
  error?: string;
  type: Stage; chainId: number; requestKey: string; collectionId: number;
  status: 'ready' | 'empty' | 'error'; dispatchReason: 'connected' | 'deadline' | 'settled';
  pools: SourcePool[]; unresolved: SourcePool[]; candidateVersion: string;
  settled: boolean; coverage: 'complete' | 'partial' | 'unknown'; sources: SourceState[];
}
export interface PoolSourceService {
  subscribe(request: PoolSourceSubscription, listener: (event: PoolSourceEvent) => void): () => void;
}
export type WorkerInput = { kind: 'subscribe'; id: number; request: PoolSourceSubscription; profile: SourceProfile }
  | { kind: 'cancel'; id: number }
  | { kind: 'goplus-result'; id: number; result?: GoPlusData; error?: string };
export type WorkerOutput = { kind: 'ready' } | { kind: 'result'; id: number; event: PoolSourceEvent }
  | { kind: 'goplus-read'; id: number; chainId: number; token: string; maxAgeMs: number }
  | { kind: 'goplus-cancel'; id: number };
