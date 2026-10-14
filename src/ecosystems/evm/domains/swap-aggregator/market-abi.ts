import type { Abi, AbiParameter } from 'viem';
import type { PricePool } from './market-types';

export const ZERO_PARAMETERS = `0x${'0'.repeat(64)}` as const;
const cache = new WeakMap<Abi, Abi>();
/** The new market ABI appends parameters to Pool only. Kept separate from deployed legacy helpers. */
export function marketAbi(abi: Abi, extended: boolean | undefined): Abi {
  if (!extended) return abi;
  let result = cache.get(abi);if (result) return result;
  const param = (p:AbiParameter):AbiParameter => {
    if (!('components' in p)) return p;
    const components = p.components.map(param);
    if ((p.internalType === 'struct MarketTypes.Pool' || p.internalType === 'struct MarketTypes.Pool[]') && !components.some((c) => c.name === 'parameters')) components.push({ name: 'parameters', type: 'bytes32', internalType: 'bytes32' });
    return { ...p, components };
  };
  result = abi.map((entry) => ({ ...entry, ...('inputs' in entry ? { inputs: entry.inputs.map(param) } : {}), ...('outputs' in entry ? { outputs: entry.outputs.map(param) } : {}) })) as Abi;
  cache.set(abi, result);return result;
}
export const extendedPricePool = (pool:PricePool) => ({ ...pool, parameters: pool.parameters ?? ZERO_PARAMETERS });
