import type { Address } from 'viem';
import { getAggregatorProfile } from './config/profiles';
import { getAggregatorCoreDeployment } from './deployments';
import { CANDIDATE_SERVICES } from './deployments/candidate-services';
import { ZERO_ADDRESS } from '../../config/chain-addresses';
import { EMPTY_BOUNDARY } from './candidate-request';
import { bindCandidatePools } from './client';
import { createRouteEdges, matchesBoundary } from './route-enumeration';
import type { Token } from '../trading/types';
import type { Boundary, SearchRequest } from './types';

/** Uses already classified fixed legs and backend token metadata; makes no RPC. */
export function fastPathRequest(input: {
  chainId: number; inputToken: Token; outputToken: Token; amount: bigint; maxHops: bigint;
  context: SearchRequest['context']; first?: Boundary; last?: Boundary;
}) {
  const deployment = getAggregatorCoreDeployment(input.chainId);
  if (!deployment) throw Error('FAST_PATH_CHAIN_UNSUPPORTED');
  const profile = getAggregatorProfile(input.chainId);
  const fixed = (boundary = EMPTY_BOUNDARY): Boundary => {
    if (!boundary.enabled || boundary.internalMarket) return boundary;
    const pools = [boundary.pool];
    const leg = createRouteEdges({ candidates: { tokenIn: boundary.tokenIn, tokenOut: boundary.tokenOut,
      wrappedNative: profile.wrappedNative, maxHops: 1n, pools, first: boundary, last: EMPTY_BOUNDARY },
      bindings: bindCandidatePools(pools, deployment, { context: input.context }), context: input.context,
      amount: input.amount, largestPoolIds: [], depthFiltered: false,
    }).find((edge) => matchesBoundary(edge, boundary))?.leg;
    if (!leg) throw Error('AGGREGATOR_INVALID_ROUTE_INPUT');
    return { ...boundary, adapter: leg.adapter, data: leg.data };
  };
  const children = [input.inputToken, input.outputToken].flatMap((token) => {
    if (token.chainId !== input.chainId) throw Error('FAST_PATH_CHAIN_UNSUPPORTED');
    if (!token.v2Routing) return [];
    const parents = [...new Set(token.v2Routing.additionalBaseAddresses.map((a) => a.toLowerCase() as Address))]
      .filter((a) => a !== token.address.toLowerCase() && a !== ZERO_ADDRESS);
    if (!parents.length) throw Error('CHILD_PARENT_REQUIRED');
    return [{ token: token.address, router: token.v2Routing.routerAddress, parents }];
  });
  return { tokenIn: input.inputToken.address, tokenOut: input.outputToken.address, amount: input.amount,
    maxHops: input.maxHops, context: input.context, first: fixed(input.first), last: fixed(input.last), children };
}

/** Chain-owned protocol configuration, shared by product and validation. */
export function fastPathConfig(chainId: number) {
  const profile = getAggregatorProfile(chainId);
  const deployment = getAggregatorCoreDeployment(chainId);
  const service = CANDIDATE_SERVICES[chainId];
  if (!deployment || !service || chainId === 860621) throw Error('FAST_PATH_CHAIN_UNSUPPORTED');
  const adapter = (source: Address, protocol: 'V2' | 'V3' | 'V4'): Address => {
    const found = deployment.sourceAdapters
      ? deployment.sourceAdapters[source.toLowerCase()]
      : deployment.contracts[`Uniswap${protocol}Adapter`];
    if (!found) throw Error('FAST_PATH_ADAPTER_MISSING');
    return found;
  };
  return {
    chainId: BigInt(chainId), executor: deployment.contracts.SwapExecutor,
    fixedQuoter: deployment.contracts.FixedRouteQuoter, layeredQuoter: service.quoter,
    wrapped: profile.wrappedNative,
    common: [...new Set(profile.intermediates.map((t) => t.toLowerCase()))] as Address[],
    v2: profile.sources.v2Sources.map((s) => ({ factory: s.factory, adapter: adapter(s.factory, 'V2'), fee: profile.v2FeePips[s.factory.toLowerCase()] })),
    v3: profile.sources.v3Sources.map((s) => ({ factory: s.factory, adapter: adapter(s.factory, 'V3'), fees: [...s.feeTiers], algebra: s.poolType === 'algebra-v1' })),
    // Four standard fee/spacing templates, not the chain's custom-Hook expansion.
    v4: profile.sources.v4Sources.map((s) => ({ manager: s.manager, reader: s.stateView, adapter: adapter(s.manager, 'V4'),
      templates: [[100, 1], [500, 10], [3000, 60], [10000, 200]].map(([fee, tickSpacing]) => ({ fee, tickSpacing, hooks: ZERO_ADDRESS })),
    })),
  };
}
