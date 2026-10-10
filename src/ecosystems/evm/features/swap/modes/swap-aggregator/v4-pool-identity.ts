import { decodeFunctionResult, encodeFunctionData, parseAbi, type Address, type Hex } from 'viem';
import { SWAP_REFRESH_POLICY } from '../../../../config/quote-lifetime';
import { readMulticall } from '../../../../domains/rpc/read-multicall';
import type { AggregatorClient } from '../../../../domains/swap-aggregator/client';
import type { DiscoveryRequest, Pool } from '../../../../domains/swap-aggregator/types';
import { computeV4PoolId } from '../../../../domains/swap-aggregator/pool-address';
import { keyOf } from './pool-sources/identity';
import type { SourcePool } from './pool-sources/types';

const ABI = parseAbi(['function poolKeys(bytes25 poolId) view returns (address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks)']);
const MAX_IDENTITIES = 512, BATCH_POOLS = 64;

/** Recover only advertised identities. A truncated lookup is accepted only after a full hash check. */
export function createV4PoolIdentityReader(positionManagers: Readonly<Record<string, Address>> = {}) {
  const cached = new Map<string, { key?: Pool['key']; at: number }>();
  return async (request: DiscoveryRequest, client: AggregatorClient, pools: readonly SourcePool[], current: () => boolean, readMissing: boolean): Promise<SourcePool[]> => {
    const result = [...pools], pending: { index: number; hint: SourcePool; reader: Address; cacheKey: string }[] = [];
    const matches = (hint: SourcePool, key: Pool['key']) => computeV4PoolId(key) === hint.id
      && (!hint.token0 || hint.token0 === key.currency0) && (!hint.token1 || hint.token1 === key.currency1);
    for (const [index, hint] of pools.entries()) {
      if (hint.protocol !== 2 || hint.key || !hint.manager || hint.id.length !== 66
        || !request.v4Sources.some((s) => s.manager.toLowerCase() === hint.manager)) continue;
      const reader = positionManagers[hint.manager];if (!reader) continue;
      const cacheKey = `${client.deployment.chainId}:${hint.manager}:${reader}:${hint.id}`, value = cached.get(cacheKey);
      if (value?.key) {
        if (matches(hint, value.key)) result[index] = { ...hint, key: value.key, fee: value.key.fee, token0: value.key.currency0, token1: value.key.currency1 };
      } else if (readMissing && (!value || Date.now() < value.at || Date.now() - value.at >= SWAP_REFRESH_POLICY.routeRediscoveryMs)) {
        pending.push({ index, hint, reader, cacheKey });
      }
    }
    for (let offset = 0; offset < pending.length && current(); offset += BATCH_POOLS) {
      const batch = pending.slice(offset, offset + BATCH_POOLS);
      try {
        const values = await readMulticall({ chainId: client.deployment.chainId,
          calls: batch.map(({ hint, reader }) => ({ target: reader, allowFailure: true,
            callData: encodeFunctionData({ abi: ABI, functionName: 'poolKeys', args: [hint.id.slice(0, 52) as Hex] }) })),
          client: { call: (args) => client.rpc.call({ ...args, gas: 3_000_000n, blockTag: 'latest', batch: false }) },
        });
        if (!current()) return [];
        batch.forEach(({ index, hint, cacheKey }, i) => {
          cached.set(cacheKey, { at: Date.now() });
          if (!values[i]?.success) return;
          try {
            const words = decodeFunctionResult({ abi: ABI, functionName: 'poolKeys', data: values[i].returnData });
            const key = keyOf(...words);
            if (!key || !matches(hint, key)) return;
            cached.set(cacheKey, { key, at: Date.now() });
            result[index] = { ...hint, key, fee: key.fee, token0: key.currency0, token1: key.currency1 };
          } catch { /* Unset or malformed entries do not remove other usable pools. */ }
        });
        while (cached.size > MAX_IDENTITIES) cached.delete(cached.keys().next().value!);
      } catch { break; /* No retry; retain complete identities from other sources. */ }
    }
    return result;
  };
}
