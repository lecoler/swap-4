import type { Token } from '../../domains/routefi/types';

export type LiquidityDexType =
  | 'pancake-v2'
  | 'pancake-v3'
  | 'fstswap-v2'
  | 'pgpswap-v2'
  | 'potatoswap-v2'
  | 'dyorswap-v2'
  | 'xls-v2'
  | 'okie-v2'
  | 'uniswap-v2'
  | 'uniswap-v3';

export type LiquidityPoolStatus = 'missing' | 'exists' | 'unsupported';
export type LiquidityV3AddMode = 'mint' | 'increase';

export interface LiquidityFeeTier {
  fee: number;
  label: string;
  tickSpacing?: number;
}

export interface LiquidityDexConfig {
  dexType: LiquidityDexType;
  chainId: number;
  label: string;
  enabled: boolean;
  disabledReason?: string;
  factory?: `0x${string}`;
  router?: `0x${string}`;
  wrappedNative?: `0x${string}`;
  supportsFeeOnTransferNativeRemoval?: boolean;
  positionManager?: `0x${string}`;
  feeTiers?: LiquidityFeeTier[];
  swapFeeBps?: number;
  sourceUrl: string;
  verifiedAt: string;
}

export interface LiquidityPairInput {
  chainId: number;
  dexType: LiquidityDexType;
  tokenA: Token;
  tokenB: Token;
  fee?: number;
  tickLower?: number;
  tickUpper?: number;
}

export interface LiquidityPoolLookupResult {
  status: LiquidityPoolStatus;
  poolAddress?: `0x${string}`;
  token0?: `0x${string}`;
  token1?: `0x${string}`;
  reserve0?: string;
  reserve1?: string;
  totalSupply?: string;
  sqrtPriceX96?: string;
  currentTick?: number;
  message?: string;
}

export interface LiquidityPositionInput extends LiquidityPairInput {
  account: `0x${string}`;
  positionId?: string;
}

export interface LiquidityUserPositionResult {
  hasPosition: boolean;
  positionIds?: string[];
  selectedPosition?: LiquidityV3SelectedPosition;
  lpBalance?: string;
  pairAddress?: `0x${string}`;
  token0?: `0x${string}`;
  token1?: `0x${string}`;
  reserve0?: string;
  reserve1?: string;
  totalSupply?: string;
  shareBps?: number;
  withdrawable0?: string;
  withdrawable1?: string;
}

export interface LiquidityV3SelectedPosition {
  positionId: string;
  token0: `0x${string}`;
  token1: `0x${string}`;
  fee: number;
  tickLower: number;
  tickUpper: number;
  liquidityRaw: string;
}

export interface LiquidityTxPlan {
  to: `0x${string}`;
  data: `0x${string}`;
  value?: bigint;
  gas?: string;
  gasLimit?: string;
  gasPrice?: string;
  maxFeePerGas?: string;
  maxPriorityFeePerGas?: string;
  description: string;
}

export interface BuildAddLiquidityInput extends LiquidityPositionInput {
  amountA: string;
  amountB: string;
  slippageBps: number;
  initialSqrtPriceX96?: string;
}

export interface BuildIncreaseLiquidityInput extends LiquidityPositionInput {
  positionId: string;
  amountA: string;
  amountB: string;
  slippageBps: number;
}

export interface BuildInitializePoolInput extends LiquidityPositionInput {
  initialSqrtPriceX96?: string;
}

export interface BuildRemoveLiquidityInput extends LiquidityPositionInput {
  percentBps: number;
  slippageBps: number;
  liquidityRaw?: string;
}

export interface BuildCollectFeesInput extends LiquidityPositionInput {
  positionId: string;
}

export interface BuildBurnPositionInput extends LiquidityPositionInput {
  positionId: string;
}
