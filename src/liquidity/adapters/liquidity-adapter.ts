import type {
  BuildAddLiquidityInput,
  BuildBurnPositionInput,
  BuildCollectFeesInput,
  BuildInitializePoolInput,
  BuildRemoveLiquidityInput,
  LiquidityDexType,
  LiquidityPairInput,
  LiquidityPoolLookupResult,
  LiquidityPositionInput,
  LiquidityTxPlan,
  LiquidityUserPositionResult,
} from '../types';

export interface LiquidityAdapter {
  dexType: LiquidityDexType;
  getPool(input: LiquidityPairInput): Promise<LiquidityPoolLookupResult>;
  getUserPosition(input: LiquidityPositionInput): Promise<LiquidityUserPositionResult>;
  buildInitializePoolTx?(input: BuildInitializePoolInput): Promise<LiquidityTxPlan>;
  buildAddLiquidityTx(input: BuildAddLiquidityInput): Promise<LiquidityTxPlan>;
  buildRemoveLiquidityTx(input: BuildRemoveLiquidityInput): Promise<LiquidityTxPlan>;
  buildCollectFeesTx?(input: BuildCollectFeesInput): Promise<LiquidityTxPlan>;
  buildBurnPositionTx?(input: BuildBurnPositionInput): Promise<LiquidityTxPlan>;
}

export type LiquidityAdapterLoader = (chainId?: number) => Promise<LiquidityAdapter>;
