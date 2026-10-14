import { decodeFunctionResult, encodeFunctionData, parseAbi, type Address, type Hex } from 'viem';
import { ZERO_ADDRESS } from '../../../../config/chain-addresses';
import { buildRiskCacheKey, getCachedRisk } from '../../../../domains/risk/risk-cache';
import { readMulticall } from '../../../../domains/rpc/read-multicall';
import type { AggregatorClient } from '../../../../domains/swap-aggregator/client';
import { computeV2PoolAddress, computeV3PoolAddress } from '../../../../domains/swap-aggregator/pool-address';
import type { DiscoveryRequest, Pool } from '../../../../domains/swap-aggregator/types';

interface PoolHint { protocol: 0 | 1; address: Address; tokens: Set<Address> }
const lower = (a: Address) => a.toLowerCase() as Address;
const address = (value: unknown): value is Address => typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value) && lower(value as Address) !== ZERO_ADDRESS;
const ABI = parseAbi(['function token0() view returns (address)', 'function token1() view returns (address)',
  'function factory() view returns (address)', 'function fee() view returns (uint24)']);
const methods = (protocol: 0 | 1) => protocol === 0 ? ['token0', 'token1', 'factory'] as const : ['token0', 'token1', 'factory', 'fee'] as const;
const BATCH_POOLS = 64;
const MAX_IDENTITIES = 512;

/** A synchronous snapshot only: never load, wait for, or subscribe to risk requests. */
function snapshot(chainId: number, tokens: readonly Address[]): PoolHint[] {
  const hints = new Map<string, PoolHint>();
  for (const token of new Set(tokens.map(lower))) {
    // The risk domain retains the raw response without exposing pool-specific
    // fields in its UI contract. Validate that optional extension locally.
    const payload = getCachedRisk(buildRiskCacheKey(chainId, token)) as { dex?: unknown } | null | undefined;
    const dex = payload?.dex;
    if (!Array.isArray(dex)) continue;
    for (const item of dex) {
      if (!item || typeof item !== 'object' || !address(item.pair)) continue;
      const protocol = item.liquidity_type === 'UniV2' ? 0 : item.liquidity_type === 'UniV3' ? 1 : undefined;
      if (protocol === undefined) continue;
      const pool = lower(item.pair), key = `${protocol}:${pool}`;
      const hint = hints.get(key) ?? { protocol, address: pool, tokens: new Set<Address>() };
      hint.tokens.add(token); hints.set(key, hint);
    }
  }
  return [...hints.values()];
}

/** Mode-owned optional evidence. Only verified immutable identity is cached, never depth or amounts. */
export function createCachedPoolReader(hashes: Readonly<Record<string, Hex>> = {}) {
  const identities = new Map<string, Pool>();
  return async (request: DiscoveryRequest, client: AggregatorClient, tokens: readonly Address[], current: () => boolean): Promise<Pool[]> => {
    // Snapshot before the first await so a late risk response cannot change this search.
    const hints = snapshot(client.deployment.chainId, tokens).filter((h) =>
      (h.protocol === 0 ? request.v2Sources : request.v3Sources).some((s) => hashes[lower(s.factory)]));
    if (!hints.length || !current()) return [];
    const scope = JSON.stringify([client.deployment.chainId, request.v2Sources, request.v3Sources, hashes]);
    const key = (h: PoolHint) => `${scope}:${h.protocol}:${h.address}`;
    const result: Pool[] = [], pending: PoolHint[] = [];
    const include = (hint: PoolHint, pool: Pool) => {
      if (hint.tokens.has(pool.key.currency0) || hint.tokens.has(pool.key.currency1)) result.push(pool);
    };
    for (const hint of hints) {
      const pool = identities.get(key(hint));
      if (pool) include(hint, pool); else pending.push(hint);
    }
    for (let offset = 0; offset < pending.length && current(); offset += BATCH_POOLS) {
      const batch = pending.slice(offset, offset + BATCH_POOLS);
      try {
        const values = await readMulticall({ chainId: client.deployment.chainId,
          calls: batch.flatMap((hint) => methods(hint.protocol).map((functionName) => ({ target: hint.address, allowFailure: true,
            callData: encodeFunctionData({ abi: ABI, functionName }) }))),
          client: { call: (args) => client.rpc.call({ ...args, gas: 3_000_000n, blockTag: 'latest', batch: false }) },
        });
        if (!current()) return [];
        let cursor = 0;
        for (const hint of batch) {
          const names = methods(hint.protocol), words = values.slice(cursor, cursor + names.length);cursor += names.length;
          try {
            if (words.length !== names.length || words.some((v) => !v.success)) continue;
            const decoded = names.map((functionName, i) => decodeFunctionResult({ abi: ABI, functionName, data: words[i].returnData }));
            const [token0, token1, factory] = decoded;
            if (!address(token0) || !address(token1) || !address(factory) || lower(token0) >= lower(token1)) continue;
            const sources = hint.protocol === 0 ? request.v2Sources : request.v3Sources;
            const sourceIndex = sources.findIndex((s) => lower(s.factory) === lower(factory));
            const hash = hashes[lower(factory)];
            if (sourceIndex < 0 || !hash) continue;
            const fee = hint.protocol === 0 ? 0 : Number(decoded[3]);
            if (!Number.isInteger(fee) || fee < 0 || fee >= 1_000_000) continue;
            const computed = hint.protocol === 0 ? computeV2PoolAddress(factory, token0, token1, hash)
              : computeV3PoolAddress(factory, token0, token1, fee, hash, request.v3Sources[sourceIndex].poolDeployer);
            if (lower(computed) !== hint.address) continue;
            const pool: Pool = { protocol: hint.protocol, source: lower(factory), reader: ZERO_ADDRESS, pool: hint.address,
              sourceIndex: BigInt(sourceIndex), key: { currency0: lower(token0), currency1: lower(token1), fee, tickSpacing: 0, hooks: ZERO_ADDRESS } };
            identities.set(key(hint), pool);
            while (identities.size > MAX_IDENTITIES) identities.delete(identities.keys().next().value!);
            include(hint, pool);
          } catch { /* A malformed/reverting optional hint does not discard base candidates. */ }
        }
      } catch {
        // Do not retry optional metadata or turn a failed hint read into no-liquidity.
        // Existing base discovery remains authoritative and keeps its normal errors.
        break;
      }
    }
    return result;
  };
}
