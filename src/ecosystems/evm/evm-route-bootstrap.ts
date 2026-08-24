import type { EvmFeatureProfileKey } from './config/chain-feature-profiles';
import {
  LIQUIDITY_FEATURE_PROFILES,
  swapFeatureProfilesForChain,
} from './feature-gates';

type SwapPageComponent = typeof import('./pages/swap/SwapPage').SwapPage;
type LiquidityPageComponent = typeof import('./pages/liquidity/LiquidityPage').LiquidityPage;
type TransactionRecordsPageComponent = typeof import('../../shared/pages/TransactionRecordsPage').TransactionRecordsPage;

export type EvmRoutePreloadResult =
  | { id: 'swap'; component: SwapPageComponent }
  | { id: 'liquidity'; component: LiquidityPageComponent }
  | { id: 'transactions'; component: TransactionRecordsPageComponent };

let swapPagePromise: Promise<SwapPageComponent> | undefined;
let liquidityPagePromise: Promise<LiquidityPageComponent> | undefined;
let transactionRecordsPagePromise: Promise<TransactionRecordsPageComponent> | undefined;

function initialRouteId(pathname: string): EvmRoutePreloadResult['id'] {
  const normalized = pathname.replace(/\/+$/, '') || '/swap';
  if (normalized === '/liquidity') return 'liquidity';
  if (normalized === '/transactions') return 'transactions';
  return 'swap';
}

function loadSwapPage() {
  swapPagePromise ??= import('./pages/swap/SwapPage')
    .then((module) => module.SwapPage)
    .catch((error) => {
      swapPagePromise = undefined;
      throw error;
    });
  return swapPagePromise;
}

function loadLiquidityPage() {
  liquidityPagePromise ??= import('./pages/liquidity/LiquidityPage')
    .then((module) => module.LiquidityPage)
    .catch((error) => {
      liquidityPagePromise = undefined;
      throw error;
    });
  return liquidityPagePromise;
}

function loadTransactionRecordsPage() {
  transactionRecordsPagePromise ??= import('../../shared/pages/TransactionRecordsPage')
    .then((module) => module.TransactionRecordsPage)
    .catch((error) => {
      transactionRecordsPagePromise = undefined;
      throw error;
    });
  return transactionRecordsPagePromise;
}

async function loadFeatureProfiles(
  initialChainId: number | undefined,
  routeId: EvmRoutePreloadResult['id'],
): Promise<void> {
  const [featureRuntime, chainPersistence, chainConfig] = await Promise.all([
    import('./config/chain-feature-profiles'),
    import('./chain-persistence'),
    import('./config/chains'),
  ]);
  const chains = chainConfig.getSelectableChains(chainConfig.SUPPORTED_CHAINS);
  const chainId = initialChainId && chainConfig.isSelectableChainId(initialChainId)
    ? initialChainId
    : chainPersistence.readStoredChainId(chains);
  const profiles: readonly EvmFeatureProfileKey[] = routeId === 'swap'
    ? swapFeatureProfilesForChain(chainId)
    : routeId === 'liquidity'
      ? LIQUIDITY_FEATURE_PROFILES
      : [];
  await featureRuntime.loadEvmChainFeatureProfiles(chainId, profiles);
}

export async function preloadInitialEvmRoute(
  pathname: string,
  initialChainId?: number,
  preloadFeatureProfiles = true,
): Promise<EvmRoutePreloadResult> {
  const routeId = initialRouteId(pathname);
  const featureProfilesPromise = preloadFeatureProfiles && routeId !== 'transactions'
    ? loadFeatureProfiles(initialChainId, routeId)
    : Promise.resolve();

  if (routeId === 'liquidity') {
    const [component] = await Promise.all([loadLiquidityPage(), featureProfilesPromise]);
    return { id: routeId, component };
  }
  if (routeId === 'transactions') {
    const [component] = await Promise.all([loadTransactionRecordsPage(), featureProfilesPromise]);
    return { id: routeId, component };
  }
  const [component] = await Promise.all([loadSwapPage(), featureProfilesPromise]);
  return { id: routeId, component };
}
