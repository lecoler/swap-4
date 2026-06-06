import type { LiquidityDexType } from '../types';
import type { LiquidityAdapter, LiquidityAdapterLoader } from './liquidity-adapter';

const loaders = new Map<LiquidityDexType, LiquidityAdapterLoader>();
const disabledLoaders = new Set<LiquidityDexType>();
const defaultLoaders: Partial<Record<LiquidityDexType, LiquidityAdapterLoader>> = {
  'pancake-v2': () => import('./v2/pancake-v2-adapter').then((module) => module.pancakeV2Adapter),
  'pancake-v3': () => import('./v3/pancake-v3-adapter').then((module) => module.pancakeV3Adapter),
  'pancake-v4': () => import('./v4/pancake-v4-adapter').then((module) => module.pancakeV4Adapter),
  'uniswap-v2': (chainId = 1) => import('./v2/uniswap-v2-adapter').then((module) => module.createUniswapV2Adapter(chainId)),
  'uniswap-v3': (chainId = 1) => import('./v3/uniswap-v3-adapter').then((module) => module.createUniswapV3Adapter(chainId)),
  'uniswap-v4': (chainId = 1) => import('./v4/uniswap-v4-adapter-instance').then((module) => module.createUniswapV4Adapter(chainId)),
};

export function registerLiquidityAdapter(dexType: LiquidityDexType, loader: LiquidityAdapterLoader): void {
  disabledLoaders.delete(dexType);
  loaders.set(dexType, loader);
}

export function unregisterLiquidityAdapter(dexType: LiquidityDexType): void {
  loaders.delete(dexType);
  disabledLoaders.add(dexType);
}

export function clearLiquidityAdapterRegistry(): void {
  loaders.clear();
  disabledLoaders.clear();
}

export async function loadLiquidityAdapter(dexType: LiquidityDexType, chainId?: number): Promise<LiquidityAdapter> {
  if (disabledLoaders.has(dexType)) throw new Error(`Liquidity adapter is not registered for ${dexType}`);
  const loader = loaders.get(dexType) ?? defaultLoaders[dexType];
  if (!loader) throw new Error(`Liquidity adapter is not registered for ${dexType}`);
  const adapter = await loader(chainId);
  if (adapter.dexType !== dexType) throw new Error(`Liquidity adapter mismatch for ${dexType}`);
  return adapter;
}
