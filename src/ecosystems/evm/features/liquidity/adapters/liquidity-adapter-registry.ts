import type { LiquidityDexType } from '../types';
import type { LiquidityAdapter, LiquidityAdapterLoader } from './liquidity-adapter';

const loaders = new Map<LiquidityDexType, LiquidityAdapterLoader>();
const disabledLoaders = new Set<LiquidityDexType>();

function requireChainId(dexType: LiquidityDexType, chainId: number | undefined): number {
  if (chainId === undefined) throw new Error(`Chain ID is required for ${dexType}`);
  return chainId;
}

const defaultLoaders: Partial<Record<LiquidityDexType, LiquidityAdapterLoader>> = {
  'pancake-v2': () => import('./v2/pancake-v2-adapter').then((module) => module.pancakeV2Adapter),
  'pancake-v3': () => import('./v3/pancake-v3-adapter').then((module) => module.pancakeV3Adapter),
  'fstswap-v2': () => import('./v2/fstswap-v2-adapter').then((module) => module.fstswapV2Adapter),
  'uniswap-v2': (chainId) => import('./v2/uniswap-v2-adapter')
    .then((module) => module.createUniswapV2Adapter(requireChainId('uniswap-v2', chainId))),
  'uniswap-v3': (chainId) => import('./v3/uniswap-v3-adapter')
    .then((module) => module.createUniswapV3Adapter(requireChainId('uniswap-v3', chainId))),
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
