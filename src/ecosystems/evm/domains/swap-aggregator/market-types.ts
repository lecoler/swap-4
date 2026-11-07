import type { Address, Hex, ContractFunctionArgs, ContractFunctionReturnType } from 'viem';
import type { POOL_CLASSIFIER_ABI } from './abi/PoolClassifier';
import type { MARKET_LENS_ABI } from './abi/MarketLens';
import type { TOKEN_PRICE_LENS_ABI } from './abi/TokenPriceLens';

export type Classification = ContractFunctionReturnType<typeof POOL_CLASSIFIER_ABI, 'view', 'classifyTokens'>[number];
export type MarketInfo = ContractFunctionReturnType<typeof MARKET_LENS_ABI, 'view', 'refreshMarkets'>[number] & {
  /** Off-chain projection of pool-scoped official fees; not part of the Lens ABI. */
  feeScope?: string; feeExactOutBasisBps?: number; feeSellExactOutBasisBps?: number;
};
export type MarketSource = ContractFunctionArgs<typeof POOL_CLASSIFIER_ABI, 'view', 'classifyTokens'>[1][number];
export type PricePool = Classification['pool'] & { parameters?: Hex };
export type PriceRequest = ContractFunctionArgs<typeof TOKEN_PRICE_LENS_ABI, 'nonpayable', 'getTokenPrices'>[0][number];
export type PriceSources = ContractFunctionArgs<typeof TOKEN_PRICE_LENS_ABI, 'nonpayable', 'getTokenPrices'>[1];
export type TokenPriceResult = ContractFunctionReturnType<typeof TOKEN_PRICE_LENS_ABI, 'nonpayable', 'getTokenPrices'>[number];
export interface MarketDeployment {
  /** ABI with complete Infinity parameters; existing deployments keep their original ABI. */
  poolParameters?: boolean;
  metricPrices?: boolean;
  chainId: number;
  revision: string;
  executor: Address;
  contracts: { MarketLens: Address; PoolClassifier: Address; TokenPriceLens: Address;
    PonsV1Reader?: Address; PonsV2Reader?: Address; FlapReader?: Address; DopplerReader?: Address;
    PonsV2CurveAdapter?: Address; FlapCurveAdapter?: Address;
    FourMemeReader?: Address; OpenFourReader?: Address; CheeseReader?: Address; GeniusReader?: Address;
    FourMemeCurveAdapter?: Address; OpenFourCurveAdapter?: Address; CheeseCurveAdapter?: Address; GeniusCurveAdapter?: Address };
}
export interface MarketConfig {
  deployment: MarketDeployment;
  sources: readonly MarketSource[];
  priceSources: PriceSources;
  priceBases: readonly Address[];
}
export interface MarketSelection {
  chainId: number;
  revision: string;
  input: Classification;
  output: Classification;
  ready: boolean;
  internal: boolean;
  supportsRecipient: boolean;
}
export const MarketField = { identity: 1n, market: 2n, capabilities: 4n, progress: 8n, raised: 16n, target: 32n, available: 64n,
  buyTax: 128n, sellTax: 256n, transferTax: 512n, protocolFee: 1024n, creatorFee: 2048n, quota: 4096n, price: 8192n } as const;
export const hasMarketField = (value: Classification, field: bigint) => (value.validFields & field) === field;
