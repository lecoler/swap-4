type InternalTokenSelectionResolver =
  typeof import('./internal-token-selection-policy')['resolveInternalTokenSelectionAction'];

let tokenSelectorPromise: Promise<typeof import('../../../components/TokenSelectorWithBalances')> | undefined;
let internalTokenSelectionResolver: InternalTokenSelectionResolver | undefined;
let swapTokenListRuntimePromise: Promise<typeof import('./swap-token-list-runtime')> | undefined;
let tokenBalancePrefetchRuntimePromise:
  Promise<typeof import('../../../domains/wallet/token-list-balance-prefetch-runtime')> | undefined;

export function getInternalTokenSelectionResolver(): InternalTokenSelectionResolver | undefined {
  return internalTokenSelectionResolver;
}

export const loadTokenSelector = () => {
  tokenSelectorPromise ??= Promise.all([
    import('../../../components/TokenSelectorWithBalances'),
    import('./internal-token-selection-policy'),
  ]).then(([module, selectionPolicy]) => {
    internalTokenSelectionResolver = selectionPolicy.resolveInternalTokenSelectionAction;
    return module;
  }).catch((error) => {
    tokenSelectorPromise = undefined;
    internalTokenSelectionResolver = undefined;
    throw error;
  });
  return tokenSelectorPromise.then((module) => module.TokenSelectorWithBalances);
};

export const loadManageTokensDialog = () => (
  import('../../../components/ManageTokensDialog').then((module) => module.ManageTokensDialog)
);
export const loadSwapSettingsDialog = () => (
  import('../../../components/SwapSettingsDialog').then((module) => module.SwapSettingsDialog)
);
export const loadApprovalManagementDialog = () => (
  import('../../approval-management/ApprovalManagementDialog').then((module) => module.ApprovalManagementDialog)
);
export const loadSwapChartDialog = () => (
  import('../../../components/SwapChartDialog').then((module) => module.SwapChartDialog)
);
export const loadTokenRiskDialog = () => (
  import('../../../components/TokenRiskDialog').then((module) => module.TokenRiskDialog)
);
export const loadOnchainAdvancedRouteDialog = () => (
  import('../../../components/OnchainAdvancedRouteDialog').then((module) => module.OnchainAdvancedRouteDialog)
);
export const loadQuoteDetails = () => (
  import('../../../components/QuoteDetails').then((module) => module.QuoteDetails)
);
export const loadRecipientField = () => (
  import('../recipient/recipient-feature').then((module) => module.RecipientField)
);
export const loadAllowancePreloadRuntime = () => import('./allowance-preload-runtime');
export const loadInternalModeInitEffectHost = () => (
  import('./InternalModeInitEffectHost').then((module) => module.InternalModeInitEffectHost)
);
export const loadRouteFiRouteDiscoveryEffectHost = () => (
  import('./use-routefi-route-discovery-effect').then((module) => module.RouteFiRouteDiscoveryEffectHost)
);
export const preloadRouteFiRouteDiscovery = () => (
  import('./use-routefi-route-discovery-effect').then((module) => module.preloadRouteFiRouteDiscoveryRuntime())
);
export const loadSwapAllowanceLifecycleHost = () => (
  import('./SwapAllowanceLifecycleHost').then((module) => module.SwapAllowanceLifecycleHost)
);
export const loadUnifiedDynamicSlippageHost = () => (
  import('./UnifiedDynamicSlippageHost').then((module) => module.UnifiedDynamicSlippageHost)
);
export const loadOnchainSubmitTrackingEffectHost = () => (
  import('./use-onchain-submit-tracking').then((module) => module.OnchainSubmitTrackingEffectHost)
);
export const loadHandlerTaxEffectHost = () => (
  import('./use-handler-tax-effect').then((module) => module.HandlerTaxEffectHost)
);

export function loadSwapTokenListRuntime() {
  swapTokenListRuntimePromise ??= import('./swap-token-list-runtime').catch((error) => {
    swapTokenListRuntimePromise = undefined;
    throw error;
  });
  return swapTokenListRuntimePromise;
}

export function loadTokenBalancePrefetchRuntime() {
  tokenBalancePrefetchRuntimePromise ??= import('../../../domains/wallet/token-list-balance-prefetch-runtime').catch((error) => {
    tokenBalancePrefetchRuntimePromise = undefined;
    throw error;
  });
  return tokenBalancePrefetchRuntimePromise;
}
