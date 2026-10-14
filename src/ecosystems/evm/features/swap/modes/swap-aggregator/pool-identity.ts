import { decodeFunctionResult, encodeFunctionData, parseAbi, type Address, type Hex } from 'viem';
import { ZERO_ADDRESS } from '../../../../config/chain-addresses';
import { SWAP_REFRESH_POLICY } from '../../../../config/quote-lifetime';
import { readMulticall } from '../../../../domains/rpc/read-multicall';
import type { AggregatorClient } from '../../../../domains/swap-aggregator/client';
import { computeV2PoolAddress, computeV3PoolAddress } from '../../../../domains/swap-aggregator/pool-address';
import type { DiscoveryRequest, Pool } from '../../../../domains/swap-aggregator/types';
import type { IdentityReadContext } from './identity-snapshots';

export interface PoolHint { protocol: 0 | 1; address: Address; tokens: Set<Address>; token0?: Address; token1?: Address; fee?: number }
const lower = (a: Address) => a.toLowerCase() as Address;
const address = (value: unknown): value is Address => typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value) && lower(value as Address) !== ZERO_ADDRESS;
const ABI = parseAbi(['function token0() view returns (address)', 'function token1() view returns (address)',
  'function factory() view returns (address)', 'function fee() view returns (uint24)']);
const methods = (protocol: 0 | 1) => protocol === 0 ? ['token0', 'token1', 'factory'] as const : ['token0', 'token1', 'factory', 'fee'] as const;
const BATCH_POOLS = 64;
const MAX_IDENTITIES = 512;

/** CREATE2 proves immutable identity against our configured factories, not API claims.
 * Existence and usable liquidity still require a chain quote or depth read. */
export function resolvePoolIdentity(request: DiscoveryRequest, hint: PoolHint, hashes: Readonly<Record<string, Hex>>): Pool | undefined {
  if (!address(hint.token0) || !address(hint.token1) || lower(hint.token0) === lower(hint.token1)) return;
  const [currency0, currency1] = [lower(hint.token0), lower(hint.token1)].sort();
  if (!hint.tokens.has(currency0) && !hint.tokens.has(currency1)) return;
  const sources = hint.protocol === 0 ? request.v2Sources : request.v3Sources;
  for (const [sourceIndex, source] of sources.entries()) {
    const hash = hashes[lower(source.factory)];if (!hash) continue;
    const fees = hint.protocol === 0 ? [0] : [...new Set([hint.fee, ...request.v3Sources[sourceIndex].feeTiers])]
      .filter((fee): fee is number => Number.isInteger(fee) && fee! >= 0 && fee! < 1_000_000);
    for (const fee of fees) {
      const computed = hint.protocol === 0 ? computeV2PoolAddress(source.factory, currency0, currency1, hash)
        : computeV3PoolAddress(source.factory, currency0, currency1, fee, hash, request.v3Sources[sourceIndex].poolDeployer, request.v3Sources[sourceIndex].poolType);
      if (lower(computed) === lower(hint.address)) return { protocol: hint.protocol, source: lower(source.factory), reader: ZERO_ADDRESS,
        sourceIndex: BigInt(sourceIndex), pool: lower(hint.address), key: { currency0, currency1, fee, tickSpacing: 0, hooks: ZERO_ADDRESS } };
    }
  }
}

/** Mode-owned optional evidence. Only verified immutable identity is cached, never depth or amounts. */
export function createPoolIdentityReader(hashes: Readonly<Record<string, Hex>> = {}) {
  const identities = new Map<string, Pool>();
  const failures = new Map<string, number>();
  return async (request: DiscoveryRequest, client: AggregatorClient, supplied: readonly PoolHint[], current: () => boolean, readMissing = true, combined?: IdentityReadContext): Promise<Pool[]> => {
    // Identity hints are supplied by the independent pool-source module.
    const hints = supplied.filter((h) =>
      (h.protocol === 0 ? request.v2Sources : request.v3Sources).some((s) => hashes[lower(s.factory)]));
    if (!hints.length || !current()) return [];
    const scope = JSON.stringify([client.deployment.chainId, request.v2Sources, request.v3Sources, hashes]);
    const key = (h: PoolHint) => `${scope}:${h.protocol}:${h.address}`;
    const result: Pool[] = [], pending: PoolHint[] = [];
    const include = (hint: PoolHint, pool: Pool) => {
      if (hint.tokens.has(pool.key.currency0) || hint.tokens.has(pool.key.currency1)) result.push(pool);
    };
    const resolved = new Map<Address, Pool>();
    for (const hint of hints) {
      const pool = identities.get(key(hint)) ?? resolvePoolIdentity(request, hint, hashes);
      if (pool) { resolved.set(hint.address, pool);identities.set(key(hint), pool); }
    }
    while (identities.size > MAX_IDENTITIES) identities.delete(identities.keys().next().value!);
    for (const hint of hints) {
      const pool = resolved.get(hint.address);
      if (pool) { if (pool.protocol === hint.protocol) include(hint, pool); } else if (!failures.has(key(hint)) || Date.now() < failures.get(key(hint))!
        || Date.now() - failures.get(key(hint))! >= SWAP_REFRESH_POLICY.routeRediscoveryMs) pending.push(hint);
    }
    const capacity = combined ? pending.length : BATCH_POOLS;
    for (let offset = 0; readMissing && offset < pending.length && current(); offset += capacity) {
      const batch = pending.slice(offset, offset + capacity);
      try {
        const snapshots = combined ? await combined.read(batch.map((hint) => ({ protocol: hint.protocol, source: ZERO_ADDRESS, reader: ZERO_ADDRESS, id: hint.address }))) : undefined;
        const values = snapshots ? undefined : await readMulticall({ chainId: client.deployment.chainId,
          calls: batch.flatMap((hint) => methods(hint.protocol).map((functionName) => ({ target: hint.address, allowFailure: true,
            callData: encodeFunctionData({ abi: ABI, functionName }) }))),
          client: { call: (args) => client.rpc.call({ ...args, gas: 3_000_000n, blockTag: 'latest', batch: false }) },
        });
        if (!current()) return [];
        for (const hint of batch) failures.set(key(hint), Date.now());
        while (failures.size > MAX_IDENTITIES) failures.delete(failures.keys().next().value!);
        let cursor = 0;
        for (const [i, hint] of batch.entries()) {
          const names = methods(hint.protocol), words = values?.slice(cursor, cursor + names.length);cursor += names.length;
          try {
            if (snapshots ? !snapshots[i]?.valid : words!.length !== names.length || words!.some((v) => !v.success)) continue;
            const decoded = snapshots ? [snapshots[i].key.currency0, snapshots[i].key.currency1, snapshots[i].source, snapshots[i].key.fee]
              : names.map((functionName, i) => decodeFunctionResult({ abi: ABI, functionName, data: words![i].returnData }));
            const [token0, token1, factory] = decoded;
            if (!address(token0) || !address(token1) || !address(factory) || lower(token0) >= lower(token1)) continue;
            const sources = hint.protocol === 0 ? request.v2Sources : request.v3Sources;
            const sourceIndex = sources.findIndex((s) => lower(s.factory) === lower(factory));
            const hash = hashes[lower(factory)];
            if (sourceIndex < 0 || !hash) continue;
            const fee = hint.protocol === 0 ? 0 : Number(decoded[3]);
            if (!Number.isInteger(fee) || fee < 0 || fee >= 1_000_000) continue;
            const computed = hint.protocol === 0 ? computeV2PoolAddress(factory, token0, token1, hash)
              : computeV3PoolAddress(factory, token0, token1, fee, hash, request.v3Sources[sourceIndex].poolDeployer, request.v3Sources[sourceIndex].poolType);
            if (lower(computed) !== hint.address) continue;
            const pool: Pool = { protocol: hint.protocol, source: lower(factory), reader: ZERO_ADDRESS, pool: hint.address,
              sourceIndex: BigInt(sourceIndex), key: { currency0: lower(token0), currency1: lower(token1), fee, tickSpacing: 0, hooks: ZERO_ADDRESS } };
            identities.set(key(hint), pool);
            failures.delete(key(hint));
            while (identities.size > MAX_IDENTITIES) identities.delete(identities.keys().next().value!);
            include(hint, pool);
            if (snapshots) combined!.remember(pool, snapshots[i]);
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
