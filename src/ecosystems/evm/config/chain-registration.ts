import type { EvmChainDescriptor, SelectableEvmChainId } from '../../../config/evm-chains';

export type InternalPoolKind = 'fourmeme' | 'flap' | 'openfour';
export type EvmHandlerMode = 'none' | 'legacy' | 'route-aware';
export type EvmMarketFallbackPolicy = 'strict-pair' | 'highest-volume';

export interface EvmChainCapabilities {
  readonly routeFi: boolean;
  readonly handler: EvmHandlerMode;
  readonly poolDetection: boolean;
  readonly internalPools: readonly InternalPoolKind[];
  readonly marketFallback: EvmMarketFallbackPolicy;
}

/**
 * Phase 2 intentionally keeps the core profile small. Native currency,
 * explorer, wrapped-native and feature configuration remain in their existing
 * sources until their owning feature migrates.
 */
export interface EvmCoreProfile<TChainId extends SelectableEvmChainId = SelectableEvmChainId> {
  readonly descriptor: EvmChainDescriptor & { readonly chainId: TChainId };
  readonly capabilities: EvmChainCapabilities;
}

export type EvmChainFeatureLoader<TModule = unknown> = () => Promise<TModule>;

/**
 * Feature loaders are optional while features migrate incrementally. A loader
 * must always resolve only the selected chain's module.
 */
export interface EvmChainFeatureLoaders {
  readonly selection?: EvmChainFeatureLoader;
  readonly tokens?: EvmChainFeatureLoader;
  readonly gas?: EvmChainFeatureLoader;
  readonly routeFi?: EvmChainFeatureLoader;
  readonly liquidity?: EvmChainFeatureLoader;
  readonly internalPools?: EvmChainFeatureLoader;
  readonly handler?: EvmChainFeatureLoader;
  readonly marketFallback?: EvmChainFeatureLoader;
}

export interface EvmChainRegistration<TChainId extends SelectableEvmChainId = SelectableEvmChainId> {
  readonly core: EvmCoreProfile<TChainId>;
  readonly loaders: EvmChainFeatureLoaders;
}
