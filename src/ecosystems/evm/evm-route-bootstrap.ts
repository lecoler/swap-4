import type { EvmFeatureProfileKey } from './config/chain-feature-profiles';

type SwapPageComponent = typeof import('./pages/swap/SwapPage').SwapPage;
type LiquidityPageComponent = typeof import('./pages/liquidity/LiquidityPage').LiquidityPage;
type TransactionRecordsPageComponent = typeof import('../../shared/pages/TransactionRecordsPage').TransactionRecordsPage;

export type EvmRoutePreloadResult =
  | { id: 'swap'; component: SwapPageComponent }
  | { id: 'liquidity'; component: LiquidityPageComponent }
  | { id: 'transactions'; component: TransactionRecordsPageComponent };

const SWAP_FEATURE_PROFILES = [
  'tokens',
  'gas',
  'routeFi',
  'handlerProfile',
] as const satisfies readonly EvmFeatureProfileKey[];
const LIQUIDITY_FEATURE_PROFILES = [
  'tokens',
  'gas',
  'liquidity',
] as const satisfies readonly EvmFeatureProfileKey[];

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
  profiles: readonly EvmFeatureProfileKey[],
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
  await featureRuntime.loadEvmChainFeatureProfiles(chainId, profiles);
}

export async function preloadInitialEvmRoute(
  pathname: string,
  initialChainId?: number,
  preloadFeatureProfiles = true,
): Promise<EvmRoutePreloadResult> {
  const routeId = initialRouteId(pathname);
  const requiredFeatureProfiles = routeId === 'swap'
    ? SWAP_FEATURE_PROFILES
    : routeId === 'liquidity'
      ? LIQUIDITY_FEATURE_PROFILES
      : [];
  const featureProfilesPromise = preloadFeatureProfiles && requiredFeatureProfiles.length > 0
    ? loadFeatureProfiles(initialChainId, requiredFeatureProfiles)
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
