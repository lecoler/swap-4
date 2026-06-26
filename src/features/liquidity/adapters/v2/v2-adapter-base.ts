import { encodeFunctionData } from 'viem';
import { ZERO_ADDRESS } from '../../../../config/chains';
import type { Token } from '../../../../domains/routefi/types';
import { decimalToUnits } from '../../../../shared/amount';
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
import { v2FactoryAbi, v2PairAbi, v2RouterAbi } from './v2-abis';

const DEFAULT_DEADLINE_SECONDS = 20 * 60;
const BASIS_POINTS = 10000n;

interface V2ReadClient {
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
  private readonly client: V2ReadClient;
  private readonly now: () => number;

  constructor(options: V2LiquidityAdapterOptions) {
    this.config = options.config;
    this.dexType = options.config.dexType;
    this.client = options.client ?? createInternalPublicClient(options.config.chainId);
    this.now = options.now ?? Date.now;
  }

  async getPool(input: LiquidityPairInput): Promise<LiquidityPoolLookupResult> {
    const pair = await this.readPairAddress(input);
    if (pair.toLowerCase() === ZERO_ADDRESS) return { status: 'missing' };

    const [token0, token1, reserves, totalSupply] = await Promise.all([
      this.client.readContract({ address: pair, abi: v2PairAbi, functionName: 'token0' }),
      this.client.readContract({ address: pair, abi: v2PairAbi, functionName: 'token1' }),
      this.client.readContract({ address: pair, abi: v2PairAbi, functionName: 'getReserves' }),
      this.client.readContract({ address: pair, abi: v2PairAbi, functionName: 'totalSupply' }),
    ]);
    const [reserve0, reserve1] = reserves as readonly [bigint, bigint, number];

    return {
      status: 'exists',
      poolAddress: pair,
      token0: normalizeAddress(token0 as string),
      token1: normalizeAddress(token1 as string),
      reserve0: reserve0.toString(),
      reserve1: reserve1.toString(),
      totalSupply: (totalSupply as bigint).toString(),
    };
  }

  async getUserPosition(input: LiquidityPositionInput): Promise<LiquidityUserPositionResult> {
    const pool = await this.getPool(input);
    if (pool.status !== 'exists' || !pool.poolAddress) return { hasPosition: false };

    const lpBalance = (await this.client.readContract({
      address: pool.poolAddress,
      abi: v2PairAbi,
      functionName: 'balanceOf',
      args: [input.account],
    })) as bigint;
    const totalSupply = BigInt(pool.totalSupply ?? '0');
    const reserve0 = BigInt(pool.reserve0 ?? '0');
    const reserve1 = BigInt(pool.reserve1 ?? '0');

    return {
      hasPosition: lpBalance > 0n,
      pairAddress: pool.poolAddress,
      lpBalance: lpBalance.toString(),
      token0: pool.token0,
      token1: pool.token1,
      reserve0: pool.reserve0,
      reserve1: pool.reserve1,
      totalSupply: pool.totalSupply,
      shareBps: calcShareBps(lpBalance, totalSupply),
      withdrawable0: reserveShare(reserve0, lpBalance, totalSupply).toString(),
      withdrawable1: reserveShare(reserve1, lpBalance, totalSupply).toString(),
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
    const lpBalance = BigInt(position.lpBalance ?? '0');
    const liquidity = percentOf(lpBalance, input.percentBps);
    const pair = this.normalizePair(input.tokenA, input.tokenB);
    const withdrawable0 = BigInt(position.withdrawable0 ?? '0');
    const withdrawable1 = BigInt(position.withdrawable1 ?? '0');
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
          functionName: 'removeLiquidityETH',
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
    const address = await this.client.readContract({
      address: this.config.factory!,
      abi: v2FactoryAbi,
      functionName: 'getPair',
      args: [pair.tokenA, pair.tokenB],
    });
    return normalizeAddress(address as string);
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
}
