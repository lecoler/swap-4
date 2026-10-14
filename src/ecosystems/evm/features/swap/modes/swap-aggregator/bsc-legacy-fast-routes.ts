import { decodeAbiParameters, decodeFunctionResult, encodeFunctionData, keccak256, parseAbiParameters, type Abi, type Address, type Hex } from 'viem';
import { ZERO_ADDRESS } from '../../../../config/chain-addresses';
import { getSwapRefreshIntervalMs } from '../../../../config/quote-lifetime';
import { BSC_UNIFIED_V7_PROFILE } from '../../../../domains/unified/chains/bsc/profile';
import type { UnifiedChildRoutingHint, UnifiedExecutionPlan, UnifiedExactOutputPlan } from '../../../../domains/unified/core/types';
import type { RouteFiOnchainRoute, RouteFiOnchainRouteLeg } from '../../../../domains/routefi/onchain/types';
import { bindCandidatePools, type AggregatorClient, type QuotePreparation } from '../../../../domains/swap-aggregator/client';
import { V2_ADAPTER_ABI as ADAPTER_ABI } from '../../../../domains/swap-aggregator/abi/UniswapV2Adapter';
import { EMPTY_BOUNDARY } from '../../../../domains/swap-aggregator/candidate-request';
import { BSC_AGGREGATOR_PROFILE } from '../../../../domains/swap-aggregator/config/bsc';
import { candidatePoolKey, computeInfinityPoolId, computeV4PoolId } from '../../../../domains/swap-aggregator/pool-address';
import type { Boundary, DiscoveryRequest, KnownPoolRoutes, Pool } from '../../../../domains/swap-aggregator/types';
import { createRouteEdges, matchesBoundary } from '../../../../domains/swap-aggregator/route-enumeration';
import { checkAborted } from './pool-sources/compat';
import { resolvePoolIdentity } from './pool-identity';
import { infinityCandidate } from './infinity-pool-identity';

export const BSC_LEGACY_FAST_ROUTE_REVISION = `${BSC_UNIFIED_V7_PROFILE.profileRevision}:pool-identities-v1`;
// These tuple layouts match the old BSC registry interfaces, not the new keys.
const UNI_POOL = parseAbiParameters('(bytes32 poolId,bytes32 venueKey,address poolManager,address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks,bytes hookData,bytes32 hookDataHash,bool quoteEnabled,bool swapEnabled,uint8 hookStatus,bytes extraData),bool');
const INFINITY_POOL = parseAbiParameters('(bytes32 poolId,bytes32 venueKey,address poolManager,address currency0,address currency1,address hooks,uint24 fee,int24 tickSpacing,bytes32 parameters,bytes hookData,bytes32 hookDataHash,bool quoteEnabled,bool swapEnabled,uint8 hookStatus,bytes extraData),bool');
const lower = (value: Address) => value.toLowerCase() as Address;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const normalize = (token: Address, request: DiscoveryRequest) => lower(same(token, ZERO_ADDRESS) ? request.wrappedNative : token);
type Boundaries = { first?: Boundary; last?: Boundary };
export interface BscLegacyFastRouteOptions extends Boundaries {
  amount: bigint;
  exactOutput: boolean;
  current: () => boolean;
  signal?: AbortSignal;
  account?: Address;
  context?: QuotePreparation['context'];
  legContext?: QuotePreparation['legContext'];
  boundaries?: Boundaries;
  childHints?: readonly UnifiedChildRoutingHint[];
  /** A current boundary quote already obtained by the caller can avoid another read. */
  bridgeAmount?: bigint;
  reader?: BscLegacyRouteReader;
}
const configuredHookData = (hooks: Address, data: Hex) => same(data, BSC_AGGREGATOR_PROFILE.hookData[lower(hooks)] ?? '0x');

interface LegacyReadRequest { client: AggregatorClient; abi: Abi; functionName: string; data: Hex; account?: Address }
export type BscLegacyRouteReader = (request: LegacyReadRequest) => Promise<RouteFiOnchainRoute | undefined>;
/** Shares path hints only. The original read time never becomes a new executable-quote time. */
export function createBscLegacyRouteReader(): BscLegacyRouteReader {
  const cache = new Map<string, { at: number; pending: boolean; task: Promise<RouteFiOnchainRoute | undefined> }>();
  return ({ client, abi, functionName, data, account }) => {
    const key = `${client.deployment.chainId}:${lower(BSC_UNIFIED_V7_PROFILE.quoteFacade)}:${account ? lower(account) : ''}:${data.toLowerCase()}`;
    const now = Date.now(), previous = cache.get(key), age = previous ? now - previous.at : Infinity;
    if (previous && (previous.pending || age >= 0 && age < getSwapRefreshIntervalMs(client.deployment.chainId, 'quote'))) return previous.task;
    cache.delete(key);
    const result = client.rpc.call({ to: BSC_UNIFIED_V7_PROFILE.quoteFacade, account, data,
      gas: BSC_UNIFIED_V7_PROFILE.quoteCallGas, blockTag: 'latest', batch: false }).then((response) => {
      if (!response.data) return;
      const [ok, value] = decodeFunctionResult({ abi, functionName, data: response.data }) as [boolean, UnifiedExecutionPlan | UnifiedExactOutputPlan, Hex];
      if (!ok) return;
      const route = ('executionPlan' in value ? value.executionPlan : value).mainRoute;
      return route.legs.length ? route : undefined;
    });
    const entry = { at: now, pending: true, task: result.then((route) => {
      entry.pending = false;if (!route && cache.get(key) === entry) cache.delete(key);return route;
    }, (error: unknown) => { if (cache.get(key) === entry) cache.delete(key);throw error; }) };
    cache.set(key, entry);
    while (cache.size > 48) cache.delete(cache.keys().next().value!);
    return entry.task;
  };
}
const readLegacyRoute = createBscLegacyRouteReader();

function convertLeg(leg: RouteFiOnchainRouteLeg, request: DiscoveryRequest): Pool | undefined {
  if (leg.poolHops !== 1) return;
  if (leg.protocolType === 0 || leg.protocolType === 1) {
    const token0 = normalize(leg.tokenIn, request), token1 = normalize(leg.tokenOut, request);
    return resolvePoolIdentity(request, { protocol: leg.protocolType, address: lower(leg.pool), token0, token1,
      fee: leg.fee, tokens: new Set([token0, token1]) }, BSC_AGGREGATOR_PROFILE.initCodeHashes);
  }
  if (leg.protocolType === 4) {
    const [old, zeroForOne] = decodeAbiParameters(UNI_POOL, leg.adapterData);
    const key = { currency0: lower(old.currency0), currency1: lower(old.currency1), fee: old.fee, tickSpacing: old.tickSpacing, hooks: lower(old.hooks) };
    const index = request.v4Sources.findIndex((source) => same(source.manager, old.poolManager));
    if (index < 0 || key.currency0 >= key.currency1 || !old.quoteEnabled || !old.swapEnabled
      || !same(old.venueKey, leg.venueKey) || !same(old.poolId, computeV4PoolId(key)) || !same(old.hookDataHash, keccak256(old.hookData))
      || !configuredHookData(key.hooks, old.hookData)
      || normalize(zeroForOne ? key.currency0 : key.currency1, request) !== normalize(leg.tokenIn, request)
      || normalize(zeroForOne ? key.currency1 : key.currency0, request) !== normalize(leg.tokenOut, request)) return;
    return { protocol: 2, source: lower(old.poolManager), reader: lower(request.v4Sources[index].stateView),
      sourceIndex: BigInt(index), pool: ZERO_ADDRESS, key };
  }
  if (leg.protocolType === 2) {
    const [old, zeroForOne] = decodeAbiParameters(INFINITY_POOL, leg.adapterData);
    const source = request.infinitySources?.find((s) => same(s.manager, old.poolManager));
    const key = { currency0: lower(old.currency0), currency1: lower(old.currency1), hooks: lower(old.hooks),
      poolManager: lower(old.poolManager), fee: old.fee, parameters: old.parameters };
    if (!source || key.currency0 >= key.currency1 || !old.quoteEnabled || !old.swapEnabled
      || !same(old.venueKey, leg.venueKey) || !same(old.poolId, computeInfinityPoolId(key)) || !same(old.hookDataHash, keccak256(old.hookData))
      || !configuredHookData(key.hooks, old.hookData)
      || normalize(zeroForOne ? key.currency0 : key.currency1, request) !== normalize(leg.tokenIn, request)
      || normalize(zeroForOne ? key.currency1 : key.currency0, request) !== normalize(leg.tokenOut, request)) return;
    return infinityCandidate({ id: computeInfinityPoolId(key), manager: key.poolManager, protocol: source.protocol,
      token0: key.currency0, token1: key.currency1, infinityKey: key, queriedTokens: [], observations: [], sources: [] }, request);
  }
}

/** Converts only immutable main-route identities. Old fees, amounts and adapters never become executable data. */
export function bscLegacyRouteCandidates(request: DiscoveryRequest, route: RouteFiOnchainRoute, boundaries: Boundaries = {}): KnownPoolRoutes | undefined {
  if (!same(request.wrappedNative, BSC_AGGREGATOR_PROFILE.wrappedNative) || request.maxHops <= 0n
    || request.maxHops > BigInt(BSC_AGGREGATOR_PROFILE.maxHops) || route.legs.length > Number(request.maxHops) + 2) return;
  const first = boundaries.first ?? EMPTY_BOUNDARY, last = boundaries.last ?? EMPTY_BOUNDARY;
  if (first.enabled && normalize(first.tokenIn, request) !== normalize(request.tokenIn, request)
    || last.enabled && normalize(last.tokenOut, request) !== normalize(request.tokenOut, request)) return;
  const start = normalize(first.enabled ? first.tokenOut : request.tokenIn, request);
  const end = normalize(last.enabled ? last.tokenIn : request.tokenOut, request);
  const path: Address[] = [start], pools: Pool[] = [];
  const seen = new Set<string>(path);
  let hops = 0;
  try {
    for (const leg of route.legs) {
      const input = normalize(leg.tokenIn, request), output = normalize(leg.tokenOut, request);
      if (input !== path[path.length - 1]) return;
      if (leg.protocolType === 5) {
        // The old native bridge is metadata; current enumeration supplies wrapping.
        if (leg.poolHops !== 0 || input !== output || !(same(leg.tokenIn, ZERO_ADDRESS) && same(leg.tokenOut, request.wrappedNative)
          || same(leg.tokenOut, ZERO_ADDRESS) && same(leg.tokenIn, request.wrappedNative))) return;
        continue;
      }
      if (seen.has(output)) return;
      const pool = convertLeg(leg, request);if (!pool) return;
      pools.push(pool);path.push(output);seen.add(output);hops++;
    }
    if (path[path.length - 1] !== end || route.poolHopCount !== hops
      || BigInt(hops + Number(first.enabled) + Number(last.enabled)) > request.maxHops) return;
    for (const boundary of [first, last]) if (boundary.enabled && !boundary.internalMarket) pools.push(boundary.pool);
    if (!hops && !first.enabled && !last.enabled) return;
    return { kind: 'known-pools', tokenIn: request.tokenIn, tokenOut: request.tokenOut, wrappedNative: request.wrappedNative,
      maxHops: request.maxHops, first, last, currencyPaths: [path],
      pools: [...new Map(pools.map((pool) => [candidatePoolKey(pool), pool])).values()] };
  } catch { return; }
}

/** One optional current-boundary read, then one old eth_call; failures leave ordinary discovery available. */
export async function bscLegacyFastRoutes(request: DiscoveryRequest, client: AggregatorClient, options: BscLegacyFastRouteOptions): Promise<KnownPoolRoutes | undefined> {
  const active = () => { checkAborted(options.signal);if (!options.current()) throw new DOMException('Discovery superseded', 'AbortError'); };
  active();
  if (client.deployment.chainId !== 56 || !same(request.wrappedNative, BSC_AGGREGATOR_PROFILE.wrappedNative) || options.amount <= 0n) return;
  const boundaries = options.boundaries ?? options;
  const first = boundaries.first ?? EMPTY_BOUNDARY, last = boundaries.last ?? EMPTY_BOUNDARY;
  const tokenIn = normalize(first.enabled ? first.tokenOut : request.tokenIn, request);
  const tokenOut = normalize(last.enabled ? last.tokenIn : request.tokenOut, request);
  if (tokenIn === tokenOut) return bscLegacyRouteCandidates(request, { legs: [], poolHopCount: 0, routeHash: `0x${'0'.repeat(64)}` }, boundaries);
  try {
    let amount = options.bridgeAmount ?? options.amount;
    const boundary = options.exactOutput ? last : first;
    if (options.bridgeAmount === undefined && boundary.enabled) {
      // EI needs the input boundary's output; EO needs the output boundary's input.
      const functionName = options.exactOutput ? 'quoteExactOutput' : 'quoteExactInput';
      const context = options.context ?? { recipient: options.account ?? client.deployment.contracts.PathQuoter,
        finalTransferBps: 0, feeCollectionBps: 0, feePayoutBps: 0 };
      const pools = boundary.internalMarket ? [] : [boundary.pool];
      const graph = { tokenIn: boundary.tokenIn, tokenOut: boundary.tokenOut, wrappedNative: request.wrappedNative,
        maxHops: request.maxHops, pools, first: boundary, last: EMPTY_BOUNDARY };
      const leg = createRouteEdges({ candidates: graph, bindings: bindCandidatePools(pools, client.deployment, { context }),
        amount, context, largestPoolIds: [], depthFiltered: false }).find((edge) => matchesBoundary(edge, boundary))?.leg;
      if (!leg) return;
      const segment = { tokens: [leg.tokenIn, leg.tokenOut], hopData: [leg.data],
        // Match the current quoter: an intermediate output goes to Executor;
        // the last output reaches the user unless a final transfer follows it.
        recipient: options.exactOutput && !context.finalTransferBps ? context.recipient : client.deployment.contracts.SwapExecutor,
        context: options.legContext?.(leg) ?? '0x' };
      if (options.exactOutput && context.finalTransferBps) {
        const denominator = 10_000n - BigInt(context.finalTransferBps);if (denominator <= 0n) return;
        amount = (amount * 10_000n + denominator - 1n) / denominator;
      }
      const response = await client.rpc.call({ to: leg.adapter, account: options.account,
        data: encodeFunctionData({ abi: ADAPTER_ABI, functionName, args: [segment, amount] }), gas: 4_000_000n, blockTag: 'latest', batch: false });
      active();if (!response.data) return;
      const result = decodeFunctionResult({ abi: ADAPTER_ABI, functionName, data: response.data });
      amount = options.exactOutput ? result.amountInSpent : result.amountOutReceived;
    }
    if (amount <= 0n) return;
    const { UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI: abi } = await import('../../../../domains/unified/versions/single-plan-v7/abi');
    active();
    const childHints = options.childHints?.filter((hint) => [tokenIn, tokenOut].includes(lower(hint.childToken)));
    const functionName = childHints?.length ? options.exactOutput ? 'quoteChildExactOutputV7' : 'quoteChildExactInputV7'
      : options.exactOutput ? 'quoteBestExactOutputV7' : 'quoteBestExactInputV7';
    const quoteRequest = { tokenIn, tokenOut, ...(options.exactOutput ? { amountOut: amount } : { amountIn: amount }), slippageBps: 100 };
    const route = await (options.reader ?? readLegacyRoute)({ client, abi, functionName, account: options.account,
      data: encodeFunctionData({ abi, functionName, args: childHints?.length ? [quoteRequest, childHints] : [quoteRequest] }) });
    active();return route && bscLegacyRouteCandidates(request, route, boundaries);
  } catch { active();return; }
}
