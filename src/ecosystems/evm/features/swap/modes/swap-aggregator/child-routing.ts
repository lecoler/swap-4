import { decodeFunctionResult, encodeFunctionData, parseAbi, type Address } from 'viem';
import { ZERO_ADDRESS } from '../../../../config/chain-addresses';
import { createPublicReadClient } from '../../../../domains/rpc/public-read-client';
import { readMulticall } from '../../../../domains/rpc/read-multicall';
import type { Token } from '../../../../domains/trading/types';
import type { AggregatorChainProfile } from '../../../../domains/swap-aggregator/config/profiles';
import { computeV2PoolAddress, orderedTokens } from '../../../../domains/swap-aggregator/pool-address';
import type { CandidateStage, Pool } from '../../../../domains/swap-aggregator/types';

const ABI = parseAbi(['function factory() view returns(address)', 'function WETH() view returns(address)']);
const lower = (value: Address) => value.toLowerCase() as Address;
const identities = new Map<string, { factory: Address; wrapped: Address }>();

export function childRoutingPreparation(tokens: readonly Token[], profile: AggregatorChainProfile, routers: ReadonlyMap<string, { factory: Address; wrapped: Address }>) {
  const children = tokens.filter((t) => t.v2Routing).map((token) => {
    const router = routers.get(lower(token.v2Routing!.routerAddress));
    if (!router || lower(router.wrapped) !== lower(profile.wrappedNative)) throw new Error('CHILD_ROUTER_UNSUPPORTED');
    const factory = lower(router.factory);
    if (!profile.sources.v2Sources.some((s) => lower(s.factory) === factory) || profile.v2Discovery !== 'factory' && !profile.initCodeHashes[factory]) throw new Error('CHILD_FACTORY_UNSUPPORTED');
    const child = lower(token.address);
    const parents = [...new Set(token.v2Routing!.additionalBaseAddresses.map(lower))].filter((p) => p !== child && p !== ZERO_ADDRESS);
    if (!parents.length) throw new Error('CHILD_PARENT_REQUIRED');
    return { token: child, factory, parents, router: lower(token.v2Routing!.routerAddress), version: token.v2Routing!.tokenListVersion };
  });
  const discoveryPools: Pool[] = profile.v2Discovery === 'factory' ? [] : children.flatMap((child) => child.parents.map((parent) => {
    const [currency0, currency1] = orderedTokens(child.token, parent);
    return { protocol: 0, source: child.factory, reader: ZERO_ADDRESS, sourceIndex: 0n,
      pool: computeV2PoolAddress(child.factory, currency0, currency1, profile.initCodeHashes[child.factory]),
      key: { currency0, currency1, fee: 0, tickSpacing: 0, hooks: ZERO_ADDRESS } };
  }));
  return { revision: children, discoveryPools, discoveryTokens: [...new Set(children.flatMap((c) => c.parents))],
    filterCandidates(stage: CandidateStage): CandidateStage {
      const keep = stage.pools.map((p, i) => ({ p, i })).filter(({ p }) => children.every((c) => {
        const a = lower(p.key.currency0), b = lower(p.key.currency1);
        return a !== c.token && b !== c.token || p.protocol === 0 && lower(p.source) === c.factory && c.parents.includes(a === c.token ? b : a);
      })).map(({ i }) => i);
      if (keep.length === stage.pools.length) return stage;
      const pools = keep.map((i) => stage.pools[i]);
      return 'kind' in stage ? { ...stage, pools } : { ...stage, pools,
        depths: keep.map((i) => stage.depths[i]), depthStates: keep.map((i) => stage.depthStates[i]), snapshots: stage.snapshots && keep.map((i) => stage.snapshots![i]) };
    },
  };
}

/** Metadata and router identity are shared across EVM chains; pair funding uses the V2 adapter directly. */
export async function prepareChildRouting(tokens: readonly Token[], profile: AggregatorChainProfile) {
  const children = tokens.filter((t) => t.v2Routing);
  if (!children.length) return undefined;
  const routers = [...new Set(children.map((t) => lower(t.v2Routing!.routerAddress)))];
  const missing = routers.filter((r) => !identities.has(`${profile.chainId}:${r}`));
  if (missing.length) {
    const values = await readMulticall({ chainId: profile.chainId, client: createPublicReadClient(profile.chainId),
      calls: missing.flatMap((target) => (['factory', 'WETH'] as const).map((functionName) => ({ target, allowFailure: false, callData: encodeFunctionData({ abi: ABI, functionName }) }))) });
    missing.forEach((r, i) => {
      if (!values[i * 2]?.success || !values[i * 2 + 1]?.success) throw new Error('CHILD_ROUTER_UNSUPPORTED');
      identities.set(`${profile.chainId}:${r}`, {
        factory: decodeFunctionResult({ abi: ABI, functionName: 'factory', data: values[i * 2].returnData }),
        wrapped: decodeFunctionResult({ abi: ABI, functionName: 'WETH', data: values[i * 2 + 1].returnData }),
      });
    });
    while (identities.size > 128) identities.delete(identities.keys().next().value!);
  }
  return childRoutingPreparation(children, profile, new Map(routers.map((r) => [r, identities.get(`${profile.chainId}:${r}`)!])));
}
