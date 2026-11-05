import { decodeAbiParameters, parseAbi, parseAbiParameters, parseUnits, type Address } from 'viem';
import { createContractErrorDecoder } from '../trading/contract-error';
import type { QuoteRequestContext } from '../quotes/quote-source';
import type { AggregatorDeployment, ExecutionPlan, QuoteLeg, RawAggregatorQuote } from './types';
import type { CandidateQuoteGroup } from './layered-types';
import { getChain } from '../../config/chains';
import { ZERO_ADDRESS } from '../../config/chain-addresses';
import { getCommonTokens } from '../tokens/common-tokens';
import { getCachedTokenMetadata } from '../tokens/token-metadata-cache';
import { aggregatorRoutePresentation } from './route-details';
import { formatTokenSymbol } from '../../../../shared/format/token-symbol';

export const FAILED_LEG_ABI = parseAbi([
  'error LegExecutionFailed(address adapter,address pool,address tokenIn,address tokenOut,bytes reason)',
  'error SwapLegFailed(address adapter,bytes32 hopId,address tokenIn,address tokenOut,bytes reason)',
]);
export const FAILED_LEG_TTL_MS = 60_000;
const PAIR = parseAbiParameters('address');
interface FailedLeg { adapter: Address; pool: Address; tokenIn: Address; tokenOut: Address }
export interface FailedLegScope {
  deployment: AggregatorDeployment; account?: Address; recipient: Address; amount: bigint; exactOutput: boolean;
  tokenIn: Address; tokenOut: Address;
}
const entries = new Map<string, Map<string, number>>();
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const identity = (leg: FailedLeg) => [leg.adapter, leg.pool, leg.tokenIn, leg.tokenOut].join(':').toLowerCase();
const scopeKey = (scope: FailedLegScope) => JSON.stringify([
  scope.deployment.chainId, scope.deployment.revision, scope.account?.toLowerCase() ?? '',
  scope.recipient.toLowerCase(), scope.tokenIn.toLowerCase(), scope.tokenOut.toLowerCase(), scope.amount.toString(), scope.exactOutput,
]);

export function failedLegScope(raw: RawAggregatorQuote): FailedLegScope {
  return { deployment: raw.deployment, account: raw.context.account, recipient: raw.request.recipient,
    tokenIn: raw.request.tokenIn, tokenOut: raw.request.tokenOut,
    amount: raw.request.amount, exactOutput: raw.context.quoteSide === 'exactOut' };
}
export function failedLegContextScope(context: QuoteRequestContext, deployment: AggregatorDeployment): FailedLegScope {
  const eo = context.quoteSide === 'exactOut';
  return { deployment, account: context.account, recipient: context.recipient ?? context.account ?? deployment.contracts.PathQuoter,
    tokenIn: context.inputToken.address, tokenOut: context.outputToken.address, exactOutput: eo,
    amount: parseUnits((eo ? context.receiveAmount : context.payAmount) || '0', eo ? context.outputToken.decimals : context.inputToken.decimals) };
}

/** Mode-only recovery signal. It requests another quote, never a transaction retry. */
export class FailedLegRecoveryError extends Error {
  readonly path: string;
  constructor(raw: RawAggregatorQuote, readonly cause?: unknown) {
    super('AGGREGATOR_FAILED_LEG');
    const chain = getChain(raw.deployment.chainId);
    const tokens = [raw.context.inputToken, raw.context.outputToken, ...getCommonTokens(chain.id)];
    const path = aggregatorRoutePresentation({ ...raw.quote, plan: raw.request.plan }, raw.deployment, raw.routeHash,
      chain.wrappedNative!.address).path;
    this.path = path.map((address) => {
      const lower = address.toLowerCase();
      const symbol = tokens.find((token) => token.address.toLowerCase() === lower)?.symbol
        ?? (lower === ZERO_ADDRESS ? chain.nativeCurrency.symbol
          : lower === chain.wrappedNative?.address.toLowerCase() ? chain.wrappedNative.symbol
            : getCachedTokenMetadata(chain.id, address)?.symbol);
      return symbol ? formatTokenSymbol(symbol) : `${address.slice(0, 6)}…${address.slice(-4)}`;
    }).join('→');
  }
}

/** The completed candidate search found no route after excluding the failed pool. */
export class FailedLegNoRouteError extends Error {
  constructor() { super('AGGREGATOR_FAILED_LEG_NO_ROUTE'); }
}

function active(scope: FailedLegScope) {
  if (!entries.size) return;
  const key = scopeKey(scope), value = entries.get(key);
  if (value) {
    for (const [leg, expires] of value) if (expires <= Date.now()) value.delete(leg);
    if (!value.size) entries.delete(key);
  }
  return value;
}
export function failedLegRevision(scope: FailedLegScope): string {
  return [...active(scope) ?? []].map(([leg, expires]) => `${leg}:${expires}`).sort().join('|');
}
function v2Adapter(adapter: Address, deployment: AggregatorDeployment) {
  const c = deployment.contracts;
  return [c.UniswapV2Adapter, c.PancakeV2Adapter, c.FstSwapV2Adapter, c.PotatoV2Adapter, c.DyorV2Adapter]
    .some((address) => address && same(address, adapter));
}
function hop(adapter: Address, tokenIn: Address, tokenOut: Address, data: string): FailedLeg | undefined {
  // V2Hop is exactly one ABI address. Never interpret V3/V4 or arbitrary adapter payloads as a pair.
  if (!/^0x0{24}[0-9a-f]{40}$/i.test(data)) return;
  return { adapter, tokenIn, tokenOut, pool: decodeAbiParameters(PAIR, data as `0x${string}`)[0] };
}
export function isBlockedLeg(leg: QuoteLeg, scope: FailedLegScope): boolean {
  const blocked = active(scope);
  if (!blocked?.size) return false;
  if (leg.protocol !== 0 || !v2Adapter(leg.adapter, scope.deployment)) return false;
  const value = hop(leg.adapter, leg.tokenIn, leg.tokenOut, leg.data);
  return !!value && blocked.has(identity(value));
}
export function hasBlockedPlan(plan: ExecutionPlan, scope: FailedLegScope): boolean {
  const blocked = active(scope);
  if (!blocked?.size) return false;
  return plan.segments.some(({ segment: { adapter, params } }) => v2Adapter(adapter, scope.deployment)
    && params.hopData.some((data, i) => {
      const value = hop(adapter, params.tokens[i], params.tokens[i + 1], data);
      return !!value && blocked.has(identity(value));
    }));
}

/** Only the mode's user-triggered execution precheck may call this; never background quote/tax probes. */
export function recordFailedLeg(error: unknown, raw: RawAggregatorQuote): boolean {
  let args: readonly unknown[] | undefined;
  createContractErrorDecoder({ abi: FAILED_LEG_ABI, messages: {}, codes: {}, resolveDecoded: (name, values) => {
    if (name !== 'LegExecutionFailed') return;
    args = values; return { code: name, message: name };
  } }).resolve(error);
  if (!args || !raw.context.account) return false;
  const [adapter, pool, tokenIn, tokenOut, reason] = args as readonly [Address, Address, Address, Address, string];
  if (reason === '0x' || !v2Adapter(adapter, raw.deployment)) return false;
  const id = identity({ adapter, pool, tokenIn, tokenOut });
  const matches = raw.request.plan.segments.some(({ segment }) => same(segment.adapter, adapter)
    && segment.params.hopData.some((data, i) => {
      const value = hop(adapter, segment.params.tokens[i], segment.params.tokens[i + 1], data);
      return value && identity(value) === id;
    }));
  if (!matches) return false;
  const scope = failedLegScope(raw), key = scopeKey(scope), value = active(scope) ?? new Map<string, number>();
  value.set(id, Date.now() + FAILED_LEG_TTL_MS);
  entries.delete(key); entries.set(key, value);
  while (entries.size > 48) entries.delete(entries.keys().next().value!);
  return true;
}

/** Prune a directed leg and paths dependent on it, preserving every surviving DAG branch. */
export function excludeFailedLegs(groups: readonly CandidateQuoteGroup[], scope: FailedLegScope): readonly CandidateQuoteGroup[] {
  if (!active(scope)?.size) return groups;
  return groups.flatMap((candidate) => {
    const { nodes, roots } = candidate.group;
    const viable = new Set<number>();
    // Candidate groups use forward node indices, checked by the stream parser.
    for (let i = nodes.length - 1; i >= 0; i--) {
      const node = nodes[i];
      if (!isBlockedLeg(candidate.legs[Number(node.leg)], scope)
        && (!node.next.length || node.next.some((n) => viable.has(Number(n))))) viable.add(i);
    }
    const reachable = new Set<number>();
    const visit = (index: number) => {
      if (!viable.has(index) || reachable.has(index)) return;
      reachable.add(index); for (const next of nodes[index].next) visit(Number(next));
    };
    for (const root of roots) visit(Number(root));
    if (!reachable.size) return [];
    const indices = [...reachable].sort((a, b) => a - b), remap = new Map(indices.map((n, i) => [n, BigInt(i)]));
    const legs = [...new Set(indices.map((i) => nodes[i].leg))], legMap = new Map(legs.map((leg, i) => [leg, BigInt(i)]));
    return [{ ...candidate, legs: legs.map((leg) => candidate.legs[Number(leg)]), group: { ...candidate.group,
      roots: roots.filter((n) => reachable.has(Number(n))).map((n) => remap.get(Number(n))!),
      nodes: indices.map((i) => ({ leg: legMap.get(nodes[i].leg)!, next: nodes[i].next.filter((n) => reachable.has(Number(n))).map((n) => remap.get(Number(n))!) })),
    } }];
  });
}

export function clearFailedLegsForTests() { entries.clear(); }
