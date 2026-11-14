import { encodeAbiParameters, encodePacked, getCreate2Address, keccak256, parseAbiParameters, type Address, type Hex } from 'viem';
import type { Pool, InfinityKey } from './types';
import { createStaticDiscoveryCache } from './static-discovery-cache';

const V3_SALT = parseAbiParameters('address,address,uint24');
const ALGEBRA_SALT = parseAbiParameters('address,address');
const V4_KEY = parseAbiParameters('address,address,uint24,int24,address');
export const INFINITY_KEY = parseAbiParameters('(address currency0,address currency1,address hooks,address poolManager,uint24 fee,bytes32 parameters)');
export const INFINITY_HOP = parseAbiParameters('((address currency0,address currency1,address hooks,address poolManager,uint24 fee,bytes32 parameters) key,bytes hookData)');
export const isInfinity = (protocol: number) => protocol === 4 || protocol === 5;
export const isManagerPool = (protocol: number) => protocol === 2 || isInfinity(protocol);
export const computeInfinityPoolId = (key: InfinityKey): Hex => keccak256(encodeAbiParameters(INFINITY_KEY, [key]));
const managerIds = createStaticDiscoveryCache<Hex>(20000);
export const managerPoolId = (pool: Pool): Hex => {
  if (!isInfinity(pool.protocol)) return managerIds(`v4:${JSON.stringify(pool.key)}`, () => computeV4PoolId(pool.key));
  if (!pool.infinityKey) throw new Error('AGGREGATOR_INFINITY_KEY_REQUIRED');
  return managerIds(`infinity:${JSON.stringify(pool.infinityKey)}`, () => computeInfinityPoolId(pool.infinityKey!));
};
// An address calculation makes no claim about existence. Missing pools are
// still probed normally; factory/hash/fee changes create different entries.
const addresses = createStaticDiscoveryCache<Address>(8192);
export const orderedTokens = (a: Address, b: Address): [Address, Address] =>
  a.toLowerCase() < b.toLowerCase() ? [a.toLowerCase() as Address, b.toLowerCase() as Address] : [b.toLowerCase() as Address, a.toLowerCase() as Address];

export function computeV2PoolAddress(factory: Address, a: Address, b: Address, initCodeHash: Hex): Address {
  const tokens = orderedTokens(a, b);
  return addresses(`v2:${factory.toLowerCase()}:${initCodeHash.toLowerCase()}:${tokens.join(':')}`, () =>
    getCreate2Address({ from: factory, salt: keccak256(encodePacked(['address', 'address'], tokens)), bytecodeHash: initCodeHash }));
}
export function computeV3PoolAddress(factory: Address, a: Address, b: Address, fee: number, initCodeHash: Hex, poolDeployer: Address = factory, poolType?: 'algebra-v1'): Address {
  const tokens = orderedTokens(a, b);
  return addresses(`v3:${poolType ?? 'uniswap'}:${factory.toLowerCase()}:${poolDeployer.toLowerCase()}:${initCodeHash.toLowerCase()}:${tokens.join(':')}:${poolType ? 0 : fee}`, () =>
    getCreate2Address({ from: poolDeployer, salt: keccak256(poolType ? encodeAbiParameters(ALGEBRA_SALT, tokens) : encodeAbiParameters(V3_SALT, [...tokens, fee])), bytecodeHash: initCodeHash }));
}
export function computeV4PoolId(key: Pool['key']): Hex {
  return keccak256(encodeAbiParameters(V4_KEY, [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks]));
}
export const candidatePoolKey = (pool: Pool) => isManagerPool(pool.protocol)
  ? `${pool.source.toLowerCase()}:${managerPoolId(pool)}` : pool.pool.toLowerCase();

export function poolIdentity(pool: Pool): Hex {
  if (isInfinity(pool.protocol)) return keccak256(encodeAbiParameters(parseAbiParameters('address,bytes32'), [pool.source, managerPoolId(pool)]));
  return pool.protocol === 2
    ? keccak256(encodeAbiParameters(parseAbiParameters('address,(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks)'), [pool.source, pool.key]))
    : keccak256(encodeAbiParameters(parseAbiParameters('address'), [pool.pool]));
}
