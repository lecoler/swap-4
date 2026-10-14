import type { EvmChainDescriptor, SelectableEvmChainId } from '../../../config/evm-chains';
import type { AssetInfo } from '../../../shared/assets/asset-manifest';
import type { Token } from '../domains/trading/types';
import type { QuoteResult } from '../domains/quotes/quote-source';
import type { GasSpeedPreset } from '../domains/wallet/gas-speed';
import type { LiquidityDexConfig } from '../features/liquidity/types';

export type InternalPoolKind = 'fourmeme' | 'flap' | 'openfour' | 'cheese';
export type EvmHandlerMode = 'none' | 'legacy' | 'internal-anchor';
export type EvmMarketFallbackPolicy = 'strict-pair' | 'highest-volume';

export interface EvmChainCapabilities {
  readonly routeFi: boolean;
  readonly handler: EvmHandlerMode;
  readonly poolDetection: boolean;
  readonly selectionFailurePolicy?: 'fallback' | 'block';
  readonly internalPools: readonly InternalPoolKind[];
  readonly marketFallback: EvmMarketFallbackPolicy;
  readonly riskDetection: boolean;
  readonly kline: boolean;
  readonly currentPrice: boolean;
}

export interface EvmRpcPolicy {
  readonly endpointSource: 'rpc-json';
  readonly startupSelection: 'primary-only';
  readonly fullSelection: 'idle-after-primary-content';
}

export interface EvmCoreProfile<TChainId extends number = SelectableEvmChainId> {
  readonly descriptor: EvmChainDescriptor & { readonly chainId: TChainId };
  readonly nativeCurrency: {
    readonly name: string;
    readonly symbol: string;
    readonly decimals: number;
  };
  readonly expectedBlockTimeMs: number;
  readonly feeConfigVersion: string;
  readonly explorer: {
    readonly url: string;
    readonly iconSrc?: string;
  };
  readonly wrappedNative: {
    readonly symbol: string;
    readonly address: `0x${string}`;
    readonly decimals: number;
    readonly standard: 'weth9';
  };
  readonly rpcPolicy: EvmRpcPolicy;
  readonly capabilities: EvmChainCapabilities;
}

export type EvmChainFeatureLoader<TModule = unknown> = () => Promise<TModule>;

export interface EvmGasProfile<TChainId extends number = number> {
  readonly chainId: TChainId;
  readonly presets: readonly GasSpeedPreset[];
  readonly fixedPriceMinimum?: 'latest-block-base-fee';
}

export interface EvmTokenProfile<TChainId extends number = number> {
  readonly chainId: TChainId;
  readonly commonTokens: readonly Token[];
  readonly hotTokens?: readonly Token[];
  readonly defaultTokenOutAddress: `0x${string}`;
  readonly tokenAssets?: Readonly<Record<string, AssetInfo>>;
}

export interface EvmRouteFiProfile<TChainId extends number = number> {
  /** 已核对当前 Executor 的 Exact Input 返回值为接收账户净到账。 */
  readonly accountSimulation?: 'exact-input-net-output';
  readonly chainId: TChainId;
  readonly contracts: {
    readonly quoteEngine: `0x${string}`;
    readonly swapExecutor: `0x${string}`;
  };
  readonly defaultSlippageBps: number;
  readonly defaultDeadlineSeconds: number;
  readonly venueMetadata?: Readonly<
    Record<
      string,
      {
        readonly label: string;
        readonly iconSrc?: string;
      }
    >
  >;
  readonly unknownVenueLabel?: string;
}

export interface EvmUnifiedSwapProfile<TChainId extends number = number> {
  readonly chainId: TChainId;
  readonly protocolFamily: 'unified';
  readonly protocolVersion: string;
  readonly profileRevision: string;
  readonly abiAdapterRevision: string;
  readonly quoteFacade: `0x${string}`;
  readonly executor: `0x${string}`;
  readonly wrappedNative: `0x${string}`;
  readonly childRouter: `0x${string}`;
  readonly internalAdapter: `0x${string}`;
  readonly quoteCallGas: bigint;
  readonly attemptGasLimit: bigint;
  readonly exactOutputCompatibility?: {
    readonly id: string;
    readonly quoteFacade: `0x${string}`;
    readonly executor: `0x${string}`;
    readonly attemptGasLimit: bigint;
    readonly modes: readonly ('parent-child' | 'internal')[];
  };
  readonly defaultSlippageBps: number;
  readonly historicalSpenders: readonly `0x${string}`[];
  readonly helpers: {
    readonly poolClassifier: `0x${string}`;
    readonly tokenPriceLens: `0x${string}`;
    readonly taxSimulator: `0x${string}`;
    readonly runtimeHashes: {
      readonly poolClassifier: `0x${string}`;
      readonly tokenPriceLens: `0x${string}`;
      readonly taxSimulator: `0x${string}`;
    };
  };
}

export interface EvmInternalMarketAggregatorProfile<TChainId extends number = number> {
  readonly chainId: TChainId;
  readonly enabled: boolean;
  readonly abiVersion: 'bsc-internal-market-v1';
  readonly configVersion: string;
  readonly contracts: {
    readonly quoteEngine: `0x${string}`;
    readonly swapExecutor: `0x${string}`;
    readonly approvalSpender: `0x${string}`;
    readonly internalMarketAdapter: `0x${string}`;
  };
  readonly protocolType: 7;
  readonly venues: Readonly<Record<InternalPoolKind, {
    readonly venueKey: `0x${string}`;
    readonly adapterDataMode: 'empty' | 'openfour-options-proof';
    /**
     * 平台卖出流程要求用户直接授权给官方内盘合约时覆盖默认聚合 Executor。
     * 未配置的平台继续使用 contracts.approvalSpender。
     */
    readonly sellApprovalSpender?: `0x${string}`;
  }>>;
}

export type EvmV2RoutingHandlerProfile =
  | {
    readonly status: 'planned';
  }
  | {
    readonly status: 'deployed';
    readonly address: `0x${string}`;
    readonly abiVersion: string;
    readonly cacheSchemaVersion: number;
  };

export interface EvmHandlerProfile<TChainId extends number = number> {
  readonly chainId: TChainId;
  readonly address: `0x${string}`;
  readonly schemaVersion: string;
  readonly priceMode: Exclude<EvmHandlerMode, 'none'>;
  readonly priceFormat?: 'usd-x18' | 'usd-scientific-v2';
  readonly poolDetection: boolean;
  readonly routedTax: boolean;
  readonly independentTax: boolean;
  readonly independentTaxProtocolTypes?: readonly number[];
  readonly allowUnscopedIndependentTax?: boolean;
  readonly taxSampleWei: bigint;
  readonly v2RoutingHandler?: EvmV2RoutingHandlerProfile;
}

export interface EvmLiquidityProfile<TChainId extends number = number> {
  readonly chainId: TChainId;
  readonly dexConfigs: readonly LiquidityDexConfig[];
  readonly estimateContractGasBeforeSubmit: true;
}

export interface EvmChainFeatureLoaders {
  readonly tokenPrices?: EvmChainFeatureLoader<{
    getTokenPrices(chainId: number, tokens: readonly Token[], context?: { quoteResult?: QuoteResult }): Promise<Record<string, number>>;
    subscribePriceChanges?(chainId: number, tokens: readonly Token[], listener: () => void, context?: { quoteResult?: QuoteResult }): () => void;
  }>;
  readonly selection?: EvmChainFeatureLoader;
  readonly tokens: EvmChainFeatureLoader<EvmTokenProfile>;
  readonly gas: EvmChainFeatureLoader<EvmGasProfile>;
  readonly routeFi?: EvmChainFeatureLoader<EvmRouteFiProfile>;
  readonly unified?: EvmChainFeatureLoader<EvmUnifiedSwapProfile>;
  readonly internalMarketAggregator?: EvmChainFeatureLoader<EvmInternalMarketAggregatorProfile>;
  readonly liquidity: EvmChainFeatureLoader<EvmLiquidityProfile>;
  readonly internalPools?: EvmChainFeatureLoader;
  readonly handlerProfile?: EvmChainFeatureLoader<EvmHandlerProfile>;
  readonly handlerStrategy?: EvmChainFeatureLoader;
  readonly marketFallback?: EvmChainFeatureLoader;
}

export interface EvmChainRegistration<TChainId extends number = SelectableEvmChainId> {
  readonly core: EvmCoreProfile<TChainId>;
  readonly loaders: EvmChainFeatureLoaders;
}
