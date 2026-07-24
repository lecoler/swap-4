import type { LiquidityDexType } from '../types';
import { getLiquidityDexConfig } from '../config/dex-config';
import type { LiquidityAdapter, LiquidityAdapterLoader } from './liquidity-adapter';

const loaders = new Map<LiquidityDexType, LiquidityAdapterLoader>();
const disabledLoaders = new Set<LiquidityDexType>();

function requireChainId(dexType: LiquidityDexType, chainId: number | undefined): number {
  if (chainId === undefined) throw new Error(`Chain ID is required for ${dexType}`);
  return chainId;
}

const defaultLoaders: Partial<Record<LiquidityDexType, LiquidityAdapterLoader>> = {
  'pancake-v2': (chainId) => createV2Adapter('pancake-v2', requireChainId('pancake-v2', chainId)),
  'pancake-v3': (chainId) => createV3Adapter('pancake-v3', requireChainId('pancake-v3', chainId)),
  'fstswap-v2': (chainId) => createV2Adapter('fstswap-v2', requireChainId('fstswap-v2', chainId)),
  'pgpswap-v2': (chainId) => createV2Adapter('pgpswap-v2', requireChainId('pgpswap-v2', chainId)),
  'potatoswap-v2': (chainId) => createV2Adapter('potatoswap-v2', requireChainId('potatoswap-v2', chainId)),
  'dyorswap-v2': (chainId) => createV2Adapter('dyorswap-v2', requireChainId('dyorswap-v2', chainId)),
  'xls-v2': (chainId) => createV2Adapter('xls-v2', requireChainId('xls-v2', chainId)),
  'okie-v2': (chainId) => createV2Adapter('okie-v2', requireChainId('okie-v2', chainId)),
  'uniswap-v2': (chainId) => createV2Adapter('uniswap-v2', requireChainId('uniswap-v2', chainId)),
  'uniswap-v3': (chainId) => createV3Adapter('uniswap-v3', requireChainId('uniswap-v3', chainId)),
};

async function createV2Adapter(dexType: LiquidityDexType, chainId: number): Promise<LiquidityAdapter> {
  const config = getLiquidityDexConfig(chainId, dexType);
  if (!config) throw new Error(`${dexType} liquidity config is missing for chain ${chainId}`);
  const { V2LiquidityAdapter } = await import('./v2/v2-adapter-base');
  return new V2LiquidityAdapter({ config });
}

async function createV3Adapter(dexType: LiquidityDexType, chainId: number): Promise<LiquidityAdapter> {
  const config = getLiquidityDexConfig(chainId, dexType);
  if (!config) throw new Error(`${dexType} liquidity config is missing for chain ${chainId}`);
  const { V3LiquidityAdapter } = await import('./v3/v3-adapter-base');
  return new V3LiquidityAdapter({ config });
}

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
