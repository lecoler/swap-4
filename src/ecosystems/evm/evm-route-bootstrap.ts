import { createLazyModuleLoader } from '../../shared/async/lazy-module';
import type { EvmFeatureProfileKey } from './config/chain-feature-profiles';
import {
  LIQUIDITY_FEATURE_PROFILES,
  swapFeatureProfilesForChain,
} from './feature-gates';

type SwapPageComponent = typeof import('./features/swap/page/SwapPage').SwapPage;
type LiquidityPageComponent = typeof import('./features/liquidity/page/LiquidityPage').LiquidityPage;
type TransactionRecordsPageComponent = typeof import('../../shared/transaction-records/TransactionRecordsPage').TransactionRecordsPage;

export type EvmRoutePreloadResult =
  | { id: 'swap'; component: SwapPageComponent }
  | { id: 'liquidity'; component: LiquidityPageComponent }
  | { id: 'transactions'; component: TransactionRecordsPageComponent };

function initialRouteId(pathname: string): EvmRoutePreloadResult['id'] {
  const normalized = pathname.replace(/\/+$/, '') || '/swap';
  if (normalized === '/liquidity') return 'liquidity';
  if (normalized === '/transactions') return 'transactions';
  return 'swap';
}

const loadSwapPage = /* @__PURE__ */ createLazyModuleLoader(() => import('./features/swap/page/SwapPage')
    .then((module) => module.SwapPage));

const loadLiquidityPage = /* @__PURE__ */ createLazyModuleLoader(() => import('./features/liquidity/page/LiquidityPage')
    .then((module) => module.LiquidityPage));

const loadTransactionRecordsPage = /* @__PURE__ */ createLazyModuleLoader(() => import('../../shared/transaction-records/TransactionRecordsPage')
    .then((module) => module.TransactionRecordsPage));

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
