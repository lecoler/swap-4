import type { Token } from '../routefi/types';

export type LiquidityDexType =
  | 'pancake-v2'
  | 'pancake-v3'
  | 'pancake-v4'
  | 'uniswap-v2'
  | 'uniswap-v3'
  | 'uniswap-v4';

export type LiquidityPoolStatus = 'missing' | 'exists' | 'unsupported';

export interface LiquidityFeeTier {
  fee: number;
  label: string;
  poolKind?: 'CL' | 'Bin';
  tickSpacing?: number;
  binStep?: number;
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
  positionManager?: `0x${string}`;
  poolManager?: `0x${string}`;
  stateView?: `0x${string}`;
  quoter?: `0x${string}`;
  permit2?: `0x${string}`;
  pancakeInfinity?: LiquidityPancakeInfinityConfig;
  feeTiers?: LiquidityFeeTier[];
  sourceUrl: string;
  verifiedAt: string;
}

export interface LiquidityPancakeInfinityConfig {
  vault: `0x${string}`;
  permit2: `0x${string}`;
  clPoolManager: `0x${string}`;
  binPoolManager: `0x${string}`;
  clPositionManager: `0x${string}`;
  binPositionManager: `0x${string}`;
  clQuoter: `0x${string}`;
  binQuoter: `0x${string}`;
  mixedQuoter: `0x${string}`;
  clTickLens: `0x${string}`;
  binPositionManagerHelper: `0x${string}`;
}

export interface LiquidityPairInput {
  chainId: number;
  dexType: LiquidityDexType;
  tokenA: Token;
  tokenB: Token;
  fee?: number;
  poolKind?: 'CL' | 'Bin';
  tickLower?: number;
  tickUpper?: number;
  hooks?: `0x${string}`;
}

export interface LiquidityPoolLookupResult {
  status: LiquidityPoolStatus;
  poolAddress?: `0x${string}`;
  poolId?: `0x${string}`;
  token0?: `0x${string}`;
  token1?: `0x${string}`;
  reserve0?: string;
  reserve1?: string;
  totalSupply?: string;
  sqrtPriceX96?: string;
  currentTick?: number;
  activeId?: number;
  message?: string;
}

export interface LiquidityPositionInput extends LiquidityPairInput {
  account: `0x${string}`;
  positionId?: string;
  binIds?: string[];
}

export interface LiquidityUserPositionResult {
  hasPosition: boolean;
  positionIds?: string[];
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
  binIds?: string[];
  binAmounts?: string[];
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
  binCountX?: number;
  binCountY?: number;
  idSlippage?: number;
}

export interface BuildInitializePoolInput extends LiquidityPositionInput {
  initialSqrtPriceX96?: string;
  activeId?: number;
}

export interface BuildRemoveLiquidityInput extends LiquidityPositionInput {
  percentBps: number;
  slippageBps: number;
  liquidityRaw?: string;
  binIds?: string[];
  binAmounts?: string[];
  amount0MinRaw?: string;
  amount1MinRaw?: string;
}

export interface BuildCollectFeesInput extends LiquidityPositionInput {
  positionId: string;
}

export interface BuildBurnPositionInput extends LiquidityPositionInput {
  positionId: string;
}
