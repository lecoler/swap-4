import { encodeAbiParameters, encodePacked, getCreate2Address, keccak256, parseAbiParameters, type Address, type Hex } from 'viem';
import type { Pool } from './types';

const V3_SALT = parseAbiParameters('address,address,uint24');
const V4_KEY = parseAbiParameters('address,address,uint24,int24,address');
export const orderedTokens = (a: Address, b: Address): [Address, Address] =>
  a.toLowerCase() < b.toLowerCase() ? [a.toLowerCase() as Address, b.toLowerCase() as Address] : [b.toLowerCase() as Address, a.toLowerCase() as Address];

export function computeV2PoolAddress(factory: Address, a: Address, b: Address, initCodeHash: Hex): Address {
  return getCreate2Address({ from: factory, salt: keccak256(encodePacked(['address', 'address'], orderedTokens(a, b))), bytecodeHash: initCodeHash });
}
export function computeV3PoolAddress(factory: Address, a: Address, b: Address, fee: number, initCodeHash: Hex): Address {
  return getCreate2Address({ from: factory, salt: keccak256(encodeAbiParameters(V3_SALT, [...orderedTokens(a, b), fee])), bytecodeHash: initCodeHash });
}
export function computeV4PoolId(key: Pool['key']): Hex {
  return keccak256(encodeAbiParameters(V4_KEY, [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks]));
}
export const candidatePoolKey = (pool: Pool) => pool.protocol === 2
  ? `${pool.source.toLowerCase()}:${computeV4PoolId(pool.key)}` : pool.pool.toLowerCase();

export function poolIdentity(pool: Pool): Hex {
  return pool.protocol === 2
    ? keccak256(encodeAbiParameters(parseAbiParameters('address,(address currency0,address currency1,uint24 fee,int24 tickSpacing,address hooks)'), [pool.source, pool.key]))
    : keccak256(encodeAbiParameters(parseAbiParameters('address'), [pool.pool]));
}
