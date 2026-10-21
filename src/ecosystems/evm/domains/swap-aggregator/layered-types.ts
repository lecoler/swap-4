import type { Address } from 'viem';
import type { Boundary, Pool, PoolSnapshot, QuoteLeg, SearchRequest } from './types';

export const CANDIDATE_STREAM_VERSION = 1;
export interface LayeredGroup { currencies: readonly Address[]; nodes: readonly { leg: bigint; next: readonly bigint[] }[]; roots: readonly bigint[] }
export interface CandidateGroup {
  id: string; revision: string; observedAt: number; expiresAt: number;
  legs: readonly QuoteLeg[]; group: LayeredGroup;
}
/** Cache lifetime stays on the backend; the client only consumes quote inputs. */
export type CandidateQuoteGroup = Pick<CandidateGroup, 'id' | 'revision' | 'legs' | 'group'>;
export interface CandidateStreamRequest {
  version: 1; requestId: string; chainId: number; tokenIn: Address; tokenOut: Address;
  amount: string; exactOutput: boolean; maxHops: number; context: SearchRequest['context'];
  account?: Address; first: Boundary; last: Boundary; knownPools: readonly Pool[];
  tokenDecimals: Record<string, number>;
  /** Opt-in so already published clients continue accepting the v3 event stream. */
  history?: boolean;
  /** The client can decode and validate the deployed Metric adapter. */
  metric?: boolean;
  children: readonly { token: Address; factory: Address; parents: readonly Address[]; router?: Address }[];
}
interface Envelope { version: 1; requestId: string; sequence: number }
export type CandidateStreamEvent = Envelope & (
  { type: 'candidates'; groups: CandidateQuoteGroup[]; pools: Pool[]; poolStates?: { snapshot: PoolSnapshot; observedAt: number }[] }
  | { type: 'end'; complete: boolean }
);
export interface LayeredCandidates {
  kind: 'layered'; tokenIn: Address; tokenOut: Address; wrappedNative: Address; maxHops: bigint;
  first: Boundary; last: Boundary; pools: readonly Pool[]; groups: readonly CandidateQuoteGroup[]; sourcesComplete: boolean;
}
/** Internal candidate transport, used only by explicit comparison tools. */
export interface CandidateServiceConfig { endpoint: string; quoter: Address; revision: string }
/** Public v3 service; an old candidate URL cannot activate this flow. */
export interface QuoteServiceConfig { quoteEndpoint: string; quoter: Address; revision: string }
export const legIdentity = (leg: QuoteLeg) => [leg.tokenIn, leg.tokenOut, leg.adapter, leg.protocol, leg.data, leg.context].join(':').toLowerCase();
export const stringifyCandidates = (value: unknown) => JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? { $uint: item.toString() } : item);
export const parseCandidates = (text: string): unknown => JSON.parse(text, (_key, item) => {
  if (item && typeof item === 'object' && Object.keys(item).length === 1 && typeof item.$uint === 'string' && /^(0|[1-9]\d{0,77})$/.test(item.$uint)) return BigInt(item.$uint);
  return item;
});
/** Unique legs and exact allowed continuations, not a Cartesian list of full routes. */
export function packCandidateGroups(groups: readonly CandidateQuoteGroup[]) {
  const legs: QuoteLeg[] = [], indices = new Map<string, bigint>();
  return { legs, groups: groups.map(({ legs: input, group }) => {
    const mapping = input.map((leg) => {
      const key = legIdentity(leg);let index = indices.get(key);
      if (index === undefined) { index = BigInt(legs.length);indices.set(key, index);legs.push(leg); } return index;
    });
    return { ...group, nodes: group.nodes.map((node) => ({ ...node, leg: mapping[Number(node.leg)] })) };
  }) };
}
