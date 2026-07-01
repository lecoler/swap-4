import { encodeFunctionData } from 'viem';
import { ZERO_ADDRESS } from '../../../../config/chains';
import { createInternalPublicClient } from '../../../../domains/quotes/internal/internal-public-client';
import { executeAggregateReadPlan } from '../../../../domains/rpc/aggregate-read-plan';
import type { ReadMulticallClient } from '../../../../domains/rpc/read-multicall';
import type { Token } from '../../../../domains/routefi/types';
import { decimalToUnits } from '../../../../../../shared/amount';
import { getAmountsForLiquidity, getFullRangeTicks } from '../../math/ticks';
import type {
  BuildAddLiquidityInput,
  BuildBurnPositionInput,
  BuildCollectFeesInput,
  BuildIncreaseLiquidityInput,
  BuildRemoveLiquidityInput,
  LiquidityDexConfig,
  LiquidityPairInput,
  LiquidityPoolLookupResult,
  LiquidityPositionInput,
  LiquidityTxPlan,
  LiquidityUserPositionResult,
} from '../../types';
import type { LiquidityAdapter } from '../liquidity-adapter';
import { v3FactoryAbi, v3PositionManagerAbi } from './v3-abis';
import {
  buildV3ExplicitPositionReadPlan,
  buildV3OwnerTokenIdsReadPlan,
  buildV3PoolReadPlan,
  buildV3PositionsReadPlan,
  readV3ExplicitPositionValues,
  readV3OwnerTokenIds,
  readV3PoolValues,
  readV3Positions,
  type V3PositionReadValues,
} from './v3-read-plan';

const DEFAULT_DEADLINE_SECONDS = 20 * 60;
const BASIS_POINTS = 10000n;
const MAX_UINT128 = (1n << 128n) - 1n;
const MAX_V3_POSITION_SCAN = 50;

interface V3ReadClient extends ReadMulticallClient {
  readContract(args: {
    address: `0x${string}`;
    abi: readonly unknown[];
    functionName: string;
    args?: readonly unknown[];
  }): Promise<unknown>;
}

export interface V3LiquidityAdapterOptions {
  config: LiquidityDexConfig;
  client?: V3ReadClient;
  now?: () => number;
}

interface SortedTokenAmounts {
  token0: `0x${string}`;
  token1: `0x${string}`;
  amount0: bigint;
  amount1: bigint;
  amount0Min: bigint;
  amount1Min: bigint;
  nativeValue: bigint;
}

function normalizeAddress(address: string): `0x${string}` {
  return address.toLowerCase() as `0x${string}`;
}

function isNativeToken(token: Token): boolean {
  return token.address.toLowerCase() === ZERO_ADDRESS;
}

function applySlippage(amount: bigint, slippageBps: number): bigint {
  const safeBps = BigInt(Math.max(0, Math.min(10000, Math.floor(slippageBps))));
  return (amount * (BASIS_POINTS - safeBps)) / BASIS_POINTS;
}

function percentOf(amount: bigint, percentBps: number): bigint {
  const safeBps = BigInt(Math.max(0, Math.min(10000, Math.floor(percentBps))));
  return (amount * safeBps) / BASIS_POINTS;
}

function deadline(now: () => number): bigint {
  return BigInt(Math.floor(now() / 1000) + DEFAULT_DEADLINE_SECONDS);
}

export class V3LiquidityAdapter implements LiquidityAdapter {
  readonly dexType: LiquidityAdapter['dexType'];
  private readonly config: LiquidityDexConfig;
  private readonly client: V3ReadClient;
  private readonly now: () => number;

  constructor(options: V3LiquidityAdapterOptions) {
    this.config = options.config;
    this.dexType = options.config.dexType;
    this.client = options.client ?? createInternalPublicClient(options.config.chainId);
    this.now = options.now ?? Date.now;
  }

  async getPool(input: LiquidityPairInput): Promise<LiquidityPoolLookupResult> {
    this.assertFactory();
    const fee = input.fee ?? this.config.feeTiers?.[0]?.fee;
    if (!fee) throw new Error(`${this.config.dexType} requires fee tier`);
    const tokenA = this.normalizeTokenAddress(input.tokenA);
    const tokenB = this.normalizeTokenAddress(input.tokenB);
    const pool = normalizeAddress(
      (await this.client.readContract({
        address: this.config.factory!,
        abi: v3FactoryAbi,
        functionName: 'getPool',
        args: [tokenA, tokenB, fee],
      })) as string,
    );
    if (pool.toLowerCase() === ZERO_ADDRESS) return { status: 'missing' };

    const poolValues = await this.readPoolValues(pool);

    return {
      status: 'exists',
      poolAddress: pool,
      token0: poolValues.token0,
      token1: poolValues.token1,
      totalSupply: poolValues.liquidity.toString(),
      sqrtPriceX96: poolValues.sqrtPriceX96.toString(),
      currentTick: poolValues.currentTick,
    };
  }

  async getUserPosition(input: LiquidityPositionInput): Promise<LiquidityUserPositionResult> {
    const positions = input.positionId
      ? await this.readExplicitPosition(input)
      : await this.readMatchingOwnerPositions(input);
    if (!positions.length) return { hasPosition: false };

    const liquidity = positions.reduce((sum, position) => sum + position.liquidity, 0n);
    const tokensOwed0 = positions.reduce((sum, position) => sum + position.tokensOwed0, 0n);
    const tokensOwed1 = positions.reduce((sum, position) => sum + position.tokensOwed1, 0n);
    const pool = await this.getPool(input);
    const withdrawable = pool.status === 'exists' && pool.sqrtPriceX96
      ? this.estimateWithdrawableAmounts(BigInt(pool.sqrtPriceX96), positions)
      : undefined;
    return {
      hasPosition: liquidity > 0n || tokensOwed0 > 0n || tokensOwed1 > 0n,
      positionIds: positions.map((position) => position.positionId),
      selectedPosition: positions.length === 1
        ? {
            positionId: positions[0].positionId,
            token0: positions[0].token0,
            token1: positions[0].token1,
            fee: positions[0].fee,
            tickLower: positions[0].tickLower,
            tickUpper: positions[0].tickUpper,
            liquidityRaw: positions[0].liquidity.toString(),
          }
        : undefined,
      lpBalance: liquidity.toString(),
      token0: positions[0].token0,
      token1: positions[0].token1,
      reserve0: tokensOwed0.toString(),
      reserve1: tokensOwed1.toString(),
      withdrawable0: withdrawable?.amount0.toString(),
      withdrawable1: withdrawable?.amount1.toString(),
    };
  }

  async buildIncreaseLiquidityTx(input: BuildIncreaseLiquidityInput): Promise<LiquidityTxPlan> {
    // 追加已有 V3 仓位必须绑定用户持有且匹配当前币对/费率的 tokenId，避免误把输入金额加到错误 NFT。
    const positions = await this.readExplicitPosition(input);
    if (!positions.length) {
      throw new Error(`${this.config.dexType} position is not owned or does not match current pair`);
    }
    const sorted = this.sortAmounts(input);
    return {
      to: this.getPositionManager(),
      value: sorted.nativeValue,
      data: encodeFunctionData({
        abi: v3PositionManagerAbi,
        functionName: 'increaseLiquidity',
        args: [
          {
            tokenId: BigInt(input.positionId),
            amount0Desired: sorted.amount0,
            amount1Desired: sorted.amount1,
            amount0Min: sorted.amount0Min,
            amount1Min: sorted.amount1Min,
            deadline: deadline(this.now),
          },
        ],
      }),
      description: `${this.config.label} increase liquidity`,
    };
  }

  async buildAddLiquidityTx(input: BuildAddLiquidityInput): Promise<LiquidityTxPlan> {
    const fee = this.getFee(input);
    const tickSpacing = this.getTickSpacing(fee);
    const fullRange = getFullRangeTicks(tickSpacing);
    const tickLower = input.tickLower ?? fullRange.tickLower;
    const tickUpper = input.tickUpper ?? fullRange.tickUpper;
    this.assertUsableTickRange(tickLower, tickUpper, tickSpacing);
    const sorted = this.sortAmounts(input);

    const mintData = encodeFunctionData({
      abi: v3PositionManagerAbi,
      functionName: 'mint',
      args: [
        {
          token0: sorted.token0,
          token1: sorted.token1,
          fee,
          tickLower,
          tickUpper,
          amount0Desired: sorted.amount0,
          amount1Desired: sorted.amount1,
          amount0Min: sorted.amount0Min,
          amount1Min: sorted.amount1Min,
          recipient: input.account,
          deadline: deadline(this.now),
        },
      ],
    });
    const data = input.initialSqrtPriceX96
      ? encodeFunctionData({
          abi: v3PositionManagerAbi,
          functionName: 'multicall',
          args: [
            [
              encodeFunctionData({
                abi: v3PositionManagerAbi,
                functionName: 'createAndInitializePoolIfNecessary',
                args: [sorted.token0, sorted.token1, fee, BigInt(input.initialSqrtPriceX96)],
              }),
              mintData,
            ],
          ],
        })
      : mintData;

    return {
      to: this.getPositionManager(),
      value: sorted.nativeValue,
      data,
      description: `${this.config.label} mint liquidity`,
    };
  }

  async buildRemoveLiquidityTx(input: BuildRemoveLiquidityInput): Promise<LiquidityTxPlan> {
    if (!input.positionId) throw new Error(`${this.config.dexType} requires position id`);
    const position = await this.readPosition(input.positionId);
    return {
      to: this.getPositionManager(),
      data: encodeFunctionData({
        abi: v3PositionManagerAbi,
        functionName: 'decreaseLiquidity',
        args: [
          {
            tokenId: BigInt(input.positionId),
            liquidity: percentOf(position.liquidity, input.percentBps),
            // 第一版不在前端复刻完整 V3 区间价格数学，避免用错误估算阻塞用户撤出。
            amount0Min: 0n,
            amount1Min: 0n,
            deadline: deadline(this.now),
          },
        ],
      }),
      description: `${this.config.label} decrease liquidity`,
    };
  }

  async buildCollectFeesTx(input: BuildCollectFeesInput): Promise<LiquidityTxPlan> {
    if (!input.positionId) throw new Error(`${this.config.dexType} requires position id`);
    return {
      to: this.getPositionManager(),
      data: encodeFunctionData({
        abi: v3PositionManagerAbi,
        functionName: 'collect',
        args: [
          {
            tokenId: BigInt(input.positionId),
            recipient: input.account,
            amount0Max: MAX_UINT128,
            amount1Max: MAX_UINT128,
          },
        ],
      }),
      description: `${this.config.label} collect fees`,
    };
  }

  async buildBurnPositionTx(input: BuildBurnPositionInput): Promise<LiquidityTxPlan> {
    if (!input.positionId) throw new Error(`${this.config.dexType} requires position id`);
    const position = await this.readPosition(input.positionId);
    if (position.liquidity > 0n || position.tokensOwed0 > 0n || position.tokensOwed1 > 0n) {
      throw new Error(`${this.config.dexType} position must be empty before burn`);
    }
    return {
      to: this.getPositionManager(),
      data: encodeFunctionData({
        abi: v3PositionManagerAbi,
        functionName: 'burn',
        args: [BigInt(input.positionId)],
      }),
      description: `${this.config.label} burn position`,
    };
  }

  private normalizeTokenAddress(token: Token): `0x${string}` {
    if (!isNativeToken(token)) return normalizeAddress(token.address);
    if (!this.config.wrappedNative) throw new Error(`${this.config.dexType} misses wrapped native token`);
    return normalizeAddress(this.config.wrappedNative);
  }

  private sortAmounts(input: BuildAddLiquidityInput | BuildIncreaseLiquidityInput): SortedTokenAmounts {
    const tokenA = this.normalizeTokenAddress(input.tokenA);
    const tokenB = this.normalizeTokenAddress(input.tokenB);
    if (tokenA === tokenB) throw new Error('V3 token pair must be different');

    const amountA = BigInt(decimalToUnits(input.amountA, input.tokenA.decimals));
    const amountB = BigInt(decimalToUnits(input.amountB, input.tokenB.decimals));
    const amountAMin = applySlippage(amountA, input.slippageBps);
    const amountBMin = applySlippage(amountB, input.slippageBps);
    const tokenAIsToken0 = tokenA.toLowerCase() < tokenB.toLowerCase();
    const nativeValue = isNativeToken(input.tokenA) ? amountA : isNativeToken(input.tokenB) ? amountB : 0n;

    return {
      token0: tokenAIsToken0 ? tokenA : tokenB,
      token1: tokenAIsToken0 ? tokenB : tokenA,
      amount0: tokenAIsToken0 ? amountA : amountB,
      amount1: tokenAIsToken0 ? amountB : amountA,
      amount0Min: tokenAIsToken0 ? amountAMin : amountBMin,
      amount1Min: tokenAIsToken0 ? amountBMin : amountAMin,
      nativeValue,
    };
  }

  private async readExplicitPosition(input: LiquidityPositionInput): Promise<V3PositionReadValues[]> {
    if (!input.positionId) return [];
    const aggregate = await executeAggregateReadPlan({
      chainId: this.config.chainId,
      source: 'liquidity:v3:position-explicit',
      client: this.client,
      plan: buildV3ExplicitPositionReadPlan({
        positionManager: this.getPositionManager(),
        positionId: input.positionId,
      }),
    });
    const { owner, position } = readV3ExplicitPositionValues(aggregate);
    return owner === normalizeAddress(input.account) && this.matchesPosition(input, position) ? [position] : [];
  }

  private async readMatchingOwnerPositions(input: LiquidityPositionInput): Promise<V3PositionReadValues[]> {
    const balance = (await this.client.readContract({
      address: this.getPositionManager(),
      abi: v3PositionManagerAbi,
      functionName: 'balanceOf',
      args: [input.account],
    })) as bigint;
    const scanCount = Math.min(Number(balance), MAX_V3_POSITION_SCAN);
    if (scanCount <= 0) return [];

    const tokenIdsAggregate = await executeAggregateReadPlan({
      chainId: this.config.chainId,
      source: 'liquidity:v3:owner-token-ids',
      client: this.client,
      plan: buildV3OwnerTokenIdsReadPlan({
        positionManager: this.getPositionManager(),
        account: input.account,
        count: scanCount,
      }),
    });
    const tokenIds = readV3OwnerTokenIds(tokenIdsAggregate, scanCount).map((tokenId) => tokenId.toString());
    const positionsAggregate = await executeAggregateReadPlan({
      chainId: this.config.chainId,
      source: 'liquidity:v3:owner-positions',
      client: this.client,
      plan: buildV3PositionsReadPlan({
        positionManager: this.getPositionManager(),
        positionIds: tokenIds,
      }),
    });
    const positions = readV3Positions(positionsAggregate, tokenIds);
    // 只在用户已选定 pair + fee 后过滤当前 pair 的仓位，不做全局资产页式扫描展示。
    return positions.filter((position) => this.matchesPosition(input, position));
  }

  private async readPosition(positionId: string): Promise<{
    positionId: string;
    token0: `0x${string}`;
    token1: `0x${string}`;
    fee: number;
    tickLower: number;
    tickUpper: number;
    liquidity: bigint;
    tokensOwed0: bigint;
    tokensOwed1: bigint;
  }> {
    const result = (await this.client.readContract({
      address: this.getPositionManager(),
      abi: v3PositionManagerAbi,
      functionName: 'positions',
      args: [BigInt(positionId)],
    })) as readonly unknown[];
    return {
      positionId,
      token0: normalizeAddress(result[2] as string),
      token1: normalizeAddress(result[3] as string),
      fee: Number(result[4]),
      tickLower: Number(result[5]),
      tickUpper: Number(result[6]),
      liquidity: result[7] as bigint,
      tokensOwed0: result[10] as bigint,
      tokensOwed1: result[11] as bigint,
    };
  }

  private matchesPosition(input: LiquidityPairInput, position: V3PositionReadValues): boolean {
    const tokenA = this.normalizeTokenAddress(input.tokenA);
    const tokenB = this.normalizeTokenAddress(input.tokenB);
    const fee = this.getFee(input);
    return (
      position.fee === fee &&
      ((position.token0 === tokenA && position.token1 === tokenB) || (position.token0 === tokenB && position.token1 === tokenA))
    );
  }

  private estimateWithdrawableAmounts(
    sqrtRatioCurrentX96: bigint,
    positions: V3PositionReadValues[],
  ): { amount0: bigint; amount1: bigint } {
    // 页面会按用户选择的撤出比例再次折算，这里只返回当前仓位全量可撤出的 token0/token1。
    return positions.reduce(
      (sum, position) => {
        const amounts = getAmountsForLiquidity({
          sqrtRatioCurrentX96,
          tickLower: position.tickLower,
          tickUpper: position.tickUpper,
          liquidity: position.liquidity,
        });
        return {
          amount0: sum.amount0 + amounts.amount0,
          amount1: sum.amount1 + amounts.amount1,
        };
      },
      { amount0: 0n, amount1: 0n },
    );
  }

  private getFee(input: LiquidityPairInput): number {
    const fee = input.fee ?? this.config.feeTiers?.[0]?.fee;
    if (!fee) throw new Error(`${this.config.dexType} requires fee tier`);
    return fee;
  }

  private getTickSpacing(fee: number): number {
    const tier = this.config.feeTiers?.find((item) => item.fee === fee);
    if (!tier?.tickSpacing) throw new Error(`${this.config.dexType} misses tick spacing`);
    return tier.tickSpacing;
  }

  private assertUsableTickRange(tickLower: number, tickUpper: number, tickSpacing: number): void {
    if (!Number.isInteger(tickLower) || !Number.isInteger(tickUpper) || tickLower >= tickUpper) {
      throw new Error(`${this.config.dexType} invalid tick range`);
    }
    if (tickLower % tickSpacing !== 0 || tickUpper % tickSpacing !== 0) {
      throw new Error(`${this.config.dexType} tick range must align with tick spacing`);
    }
  }

  private getPositionManager(): `0x${string}` {
    if (!this.config.positionManager) throw new Error(`${this.config.dexType} misses position manager address`);
    return this.config.positionManager;
  }

  private assertFactory(): void {
    if (!this.config.factory) throw new Error(`${this.config.dexType} misses factory address`);
  }

  private async readPoolValues(pool: `0x${string}`) {
    const aggregate = await executeAggregateReadPlan({
      chainId: this.config.chainId,
      source: 'liquidity:v3:pool',
      client: this.client,
      plan: buildV3PoolReadPlan(pool),
    });
    return readV3PoolValues(aggregate);
  }
}
