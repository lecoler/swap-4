import { encodeFunctionData } from 'viem';
import { ZERO_ADDRESS } from '../../../../config/chains';
import type { ReadMulticallClient } from '../../../../domains/rpc/read-multicall';
import { executeAggregateReadPlan } from '../../../../domains/rpc/aggregate-read-plan';
import type { Token } from '../../../../domains/routefi/types';
import { decimalToUnits } from '../../../../../../shared/amount';
import { createInternalPublicClient } from '../../../../domains/quotes/internal/internal-public-client';
import type {
  BuildAddLiquidityInput,
  BuildRemoveLiquidityInput,
  LiquidityDexConfig,
  LiquidityPairInput,
  LiquidityPoolLookupResult,
  LiquidityPositionInput,
  LiquidityTxPlan,
  LiquidityUserPositionResult,
} from '../../types';
import type { LiquidityAdapter } from '../liquidity-adapter';
import { v2FactoryAbi, v2RouterAbi } from './v2-abis';
import { buildV2PoolReadPlan, readV2PoolValues } from './v2-read-plan';

const DEFAULT_DEADLINE_SECONDS = 20 * 60;
const BASIS_POINTS = 10000n;

interface V2ReadClient extends ReadMulticallClient {
  readContract(args: {
    address: `0x${string}`;
    abi: readonly unknown[];
    functionName: string;
    args?: readonly unknown[];
  }): Promise<unknown>;
}

export interface V2LiquidityAdapterOptions {
  config: LiquidityDexConfig;
  client?: V2ReadClient;
  now?: () => number;
}

interface NormalizedPair {
  tokenA: `0x${string}`;
  tokenB: `0x${string}`;
  hasNative: boolean;
  nativeSide?: 'A' | 'B';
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

function calcShareBps(lpBalance: bigint, totalSupply: bigint): number {
  if (totalSupply === 0n) return 0;
  return Number((lpBalance * BASIS_POINTS) / totalSupply);
}

function reserveShare(reserve: bigint, lpBalance: bigint, totalSupply: bigint): bigint {
  if (totalSupply === 0n) return 0n;
  return (reserve * lpBalance) / totalSupply;
}

function deadline(now: () => number): bigint {
  return BigInt(Math.floor(now() / 1000) + DEFAULT_DEADLINE_SECONDS);
}

export class V2LiquidityAdapter implements LiquidityAdapter {
  readonly dexType: LiquidityAdapter['dexType'];
  private readonly config: LiquidityDexConfig;
  private client?: V2ReadClient;
  private readonly now: () => number;

  constructor(options: V2LiquidityAdapterOptions) {
    this.config = options.config;
    this.dexType = options.config.dexType;
    this.client = options.client;
    this.now = options.now ?? Date.now;
  }

  async getPool(input: LiquidityPairInput): Promise<LiquidityPoolLookupResult> {
    const pair = await this.readPairAddress(input);
    if (pair.toLowerCase() === ZERO_ADDRESS) return { status: 'missing' };

    const pool = await this.readPoolValues(pair);

    return {
      status: 'exists',
      poolAddress: pair,
      token0: pool.token0,
      token1: pool.token1,
      reserve0: pool.reserve0.toString(),
      reserve1: pool.reserve1.toString(),
      totalSupply: pool.totalSupply.toString(),
    };
  }

  async getUserPosition(input: LiquidityPositionInput): Promise<LiquidityUserPositionResult> {
    const pair = await this.readPairAddress(input);
    if (pair.toLowerCase() === ZERO_ADDRESS) return { hasPosition: false };
    const pool = await this.readPoolValues(pair, input.account);
    const lpBalance = pool.lpBalance ?? 0n;

    return {
      hasPosition: lpBalance > 0n,
      pairAddress: pair,
      lpBalance: lpBalance.toString(),
      token0: pool.token0,
      token1: pool.token1,
      reserve0: pool.reserve0.toString(),
      reserve1: pool.reserve1.toString(),
      totalSupply: pool.totalSupply.toString(),
      shareBps: calcShareBps(lpBalance, pool.totalSupply),
      withdrawable0: reserveShare(pool.reserve0, lpBalance, pool.totalSupply).toString(),
      withdrawable1: reserveShare(pool.reserve1, lpBalance, pool.totalSupply).toString(),
    };
  }

  async buildAddLiquidityTx(input: BuildAddLiquidityInput): Promise<LiquidityTxPlan> {
    this.assertRouter();
    const pair = this.normalizePair(input.tokenA, input.tokenB);
    const amountA = BigInt(decimalToUnits(input.amountA, input.tokenA.decimals));
    const amountB = BigInt(decimalToUnits(input.amountB, input.tokenB.decimals));
    const amountAMin = applySlippage(amountA, input.slippageBps);
    const amountBMin = applySlippage(amountB, input.slippageBps);

    if (pair.hasNative) {
      const nativeAmount = pair.nativeSide === 'A' ? amountA : amountB;
      const tokenAmount = pair.nativeSide === 'A' ? amountB : amountA;
      const tokenMin = pair.nativeSide === 'A' ? amountBMin : amountAMin;
      const nativeMin = pair.nativeSide === 'A' ? amountAMin : amountBMin;
      const tokenAddress = pair.nativeSide === 'A' ? pair.tokenB : pair.tokenA;
      return {
        to: this.config.router!,
        value: nativeAmount,
        data: encodeFunctionData({
          abi: v2RouterAbi,
          functionName: 'addLiquidityETH',
          args: [tokenAddress, tokenAmount, tokenMin, nativeMin, input.account, deadline(this.now)],
        }),
        description: `${this.config.label} add liquidity`,
      };
    }

    return {
      to: this.config.router!,
      data: encodeFunctionData({
        abi: v2RouterAbi,
        functionName: 'addLiquidity',
        args: [pair.tokenA, pair.tokenB, amountA, amountB, amountAMin, amountBMin, input.account, deadline(this.now)],
      }),
      description: `${this.config.label} add liquidity`,
    };
  }

  async buildRemoveLiquidityTx(input: BuildRemoveLiquidityInput): Promise<LiquidityTxPlan> {
    this.assertRouter();
    const position = await this.getUserPosition(input);
    // 调用方可传入与授权校验同一时刻读取的 LP 快照，避免页面旧余额与 Router 实际撤出数量不一致。
    const lpBalance = BigInt(input.liquidityRaw ?? position.lpBalance ?? '0');
    const liquidity = percentOf(lpBalance, input.percentBps);
    const pair = this.normalizePair(input.tokenA, input.tokenB);
    const totalSupply = BigInt(position.totalSupply ?? '0');
    const withdrawable0 = reserveShare(BigInt(position.reserve0 ?? '0'), lpBalance, totalSupply);
    const withdrawable1 = reserveShare(BigInt(position.reserve1 ?? '0'), lpBalance, totalSupply);
    const amount0Min = applySlippage(percentOf(withdrawable0, input.percentBps), input.slippageBps);
    const amount1Min = applySlippage(percentOf(withdrawable1, input.percentBps), input.slippageBps);
    const minByToken = this.getMinAmountsByToken(position, amount0Min, amount1Min);

    if (pair.hasNative) {
      const tokenAddress = pair.nativeSide === 'A' ? pair.tokenB : pair.tokenA;
      const tokenMin = minByToken.get(tokenAddress.toLowerCase()) ?? 0n;
      const nativeMin = minByToken.get(this.config.wrappedNative!.toLowerCase()) ?? 0n;
      return {
        to: this.config.router!,
        data: encodeFunctionData({
          abi: v2RouterAbi,
          functionName: this.config.supportsFeeOnTransferNativeRemoval
            ? 'removeLiquidityETHSupportingFeeOnTransferTokens'
            : 'removeLiquidityETH',
          args: [tokenAddress, liquidity, tokenMin, nativeMin, input.account, deadline(this.now)],
        }),
        description: `${this.config.label} remove liquidity`,
      };
    }

    return {
      to: this.config.router!,
      data: encodeFunctionData({
        abi: v2RouterAbi,
        functionName: 'removeLiquidity',
        args: [
          pair.tokenA,
          pair.tokenB,
          liquidity,
          minByToken.get(pair.tokenA.toLowerCase()) ?? 0n,
          minByToken.get(pair.tokenB.toLowerCase()) ?? 0n,
          input.account,
          deadline(this.now),
        ],
      }),
      description: `${this.config.label} remove liquidity`,
    };
  }

  private async readPairAddress(input: LiquidityPairInput): Promise<`0x${string}`> {
    this.assertFactory();
    const pair = this.normalizePair(input.tokenA, input.tokenB);
    const address = await this.getClient().readContract({
      address: this.config.factory!,
      abi: v2FactoryAbi,
      functionName: 'getPair',
      args: [pair.tokenA, pair.tokenB],
    });
    return normalizeAddress(address as string);
  }

  private async readPoolValues(pair: `0x${string}`, account?: `0x${string}`) {
    const aggregate = await executeAggregateReadPlan({
      chainId: this.config.chainId,
      source: account ? 'liquidity:v2:position' : 'liquidity:v2:pool',
      client: this.getClient(),
      plan: buildV2PoolReadPlan({ pair, account }),
    });
    return readV2PoolValues(aggregate);
  }

  private normalizePair(tokenA: Token, tokenB: Token): NormalizedPair {
    if (!this.config.wrappedNative) throw new Error(`${this.config.dexType} misses wrapped native token`);
    const nativeA = isNativeToken(tokenA);
    const nativeB = isNativeToken(tokenB);
    if (nativeA && nativeB) throw new Error('Native/native liquidity pair is not supported');
    return {
      tokenA: normalizeAddress(nativeA ? this.config.wrappedNative : tokenA.address),
      tokenB: normalizeAddress(nativeB ? this.config.wrappedNative : tokenB.address),
      hasNative: nativeA || nativeB,
      nativeSide: nativeA ? 'A' : nativeB ? 'B' : undefined,
    };
  }

  private getMinAmountsByToken(
    position: LiquidityUserPositionResult,
    amount0Min: bigint,
    amount1Min: bigint,
  ): Map<string, bigint> {
    const result = new Map<string, bigint>();
    if (position.token0) result.set(position.token0.toLowerCase(), amount0Min);
    if (position.token1) result.set(position.token1.toLowerCase(), amount1Min);
    return result;
  }

  private assertFactory(): void {
    if (!this.config.factory) throw new Error(`${this.config.dexType} misses factory address`);
  }

  private assertRouter(): void {
    if (!this.config.router) throw new Error(`${this.config.dexType} misses router address`);
  }

  private getClient(): V2ReadClient {
    this.client ??= createInternalPublicClient(this.config.chainId);
    return this.client;
  }
}
