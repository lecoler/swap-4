import { ZERO_ADDRESS } from '../config/chains';
import { formatDisplayNumber } from '../format/number';
import type { Token } from '../routefi/types';
import { decimalToUnits, limitDecimalPlaces, unitsToDecimal } from '../swap/amount';
import type { LiquidityApprovalRequest } from './liquidity-transactions';
import { getLiquidityDexConfigs } from './config/dex-config';
import type { LiquidityDexType, LiquidityFeeTier, LiquidityPoolLookupResult } from './types';
import { sortV3Tokens } from './math/v3-price';

export function isNativeToken(token: Token): boolean {
  return token.address.toLowerCase() === ZERO_ADDRESS;
}

export function toPercentBps(value: string): number {
  const percent = Number(value);
  return Math.round(Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0)) * 100);
}

export function normalizePercentValue(value: string): number {
  const percent = Number(value);
  if (!Number.isFinite(percent)) return 0;
  return Math.max(0, Math.min(100, percent));
}

export function formatPercentValue(value: string): string {
  const percent = normalizePercentValue(value);
  return `${Number.isInteger(percent) ? percent.toString() : formatDisplayNumber(percent, 2)}%`;
}

export function percentOf(amount: bigint, percentBps: number): bigint {
  return (amount * BigInt(percentBps)) / 10000n;
}

export function parseTick(value: string): number | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  return Number.isInteger(parsed) ? parsed : undefined;
}

export function parsePositiveInteger(value: string): number | undefined {
  const parsed = Number(value.trim());
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

export function parsePositiveIntegerList(value: string): string[] {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => /^\d+$/.test(item));
}

export function safeDecimalToUnits(value: string, decimals: number): string | undefined {
  if (!value.trim()) return undefined;
  try {
    return decimalToUnits(value, decimals);
  } catch {
    return undefined;
  }
}

export function isPositiveUnits(value: string | undefined): boolean {
  if (!value) return false;
  try {
    return BigInt(value) > 0n;
  } catch {
    return false;
  }
}

export function matchesPoolAddress(token: Token | undefined, poolAddress: string | undefined, wrappedNative?: string): boolean {
  if (!token || !poolAddress) return false;
  const normalizedPoolAddress = poolAddress.toLowerCase();
  if (token.address.toLowerCase() === normalizedPoolAddress) return true;
  return isNativeToken(token) && Boolean(wrappedNative && wrappedNative.toLowerCase() === normalizedPoolAddress);
}

export function getPoolToken(
  poolAddress: string | undefined,
  tokenA: Token | undefined,
  tokenB: Token | undefined,
  wrappedNative?: string,
): Token | undefined {
  if (matchesPoolAddress(tokenA, poolAddress, wrappedNative)) return tokenA;
  if (matchesPoolAddress(tokenB, poolAddress, wrappedNative)) return tokenB;
  return undefined;
}

export function formatRawTokenAmount(rawAmount: string | undefined, token: Token | undefined): string | undefined {
  if (!rawAmount || !token) return undefined;
  return formatDisplayNumber(unitsToDecimal(rawAmount, token.decimals), 6);
}

export function formatTokenAmount(rawAmount: string | undefined, token: Token | undefined): string | undefined {
  const amount = formatRawTokenAmount(rawAmount, token);
  if (!amount || !token) return undefined;
  return `${amount} ${token.symbol}`;
}

export function formatPercentTokenAmount(
  rawAmount: string | undefined,
  token: Token | undefined,
  percentBps: number,
): string | undefined {
  if (!rawAmount || !token) return undefined;
  const amount = percentOf(BigInt(rawAmount), percentBps).toString();
  return formatDisplayNumber(unitsToDecimal(amount, token.decimals), 6);
}

export function getPoolReserveForToken(
  pool: LiquidityPoolLookupResult | undefined,
  token: Token | undefined,
  wrappedNative?: string,
): string | undefined {
  if (!pool || pool.status !== 'exists' || !token) return undefined;
  if (matchesPoolAddress(token, pool.token0, wrappedNative)) return pool.reserve0;
  if (matchesPoolAddress(token, pool.token1, wrappedNative)) return pool.reserve1;
  return undefined;
}

export function calculateV2CounterAmount(options: {
  value: string;
  inputToken: Token;
  outputToken: Token;
  inputReserve?: string;
  outputReserve?: string;
}): string | undefined {
  if (!options.value.trim()) return '';
  if (!options.inputReserve || !options.outputReserve) return undefined;
  const inputReserve = BigInt(options.inputReserve);
  const outputReserve = BigInt(options.outputReserve);
  if (inputReserve <= 0n || outputReserve <= 0n) return undefined;
  const inputUnits = BigInt(decimalToUnits(options.value, options.inputToken.decimals));
  const outputUnits = (inputUnits * outputReserve) / inputReserve;
  // V2 已有池子按当前储备比例补齐另一侧，避免用户误以为标准 V2 支持单边添加。
  return limitDecimalPlaces(unitsToDecimal(outputUnits.toString(), options.outputToken.decimals), options.outputToken.decimals);
}

export function calculateInitialPrice(baseAmount: string, quoteAmount: string): string | undefined {
  const base = Number(baseAmount);
  const quote = Number(quoteAmount);
  if (!Number.isFinite(base) || !Number.isFinite(quote) || base <= 0 || quote <= 0) return undefined;
  return formatDisplayNumber(quote / base, 6);
}

export function trySortV3Tokens(tokenA: Token | undefined, tokenB: Token | undefined, wrappedNative?: `0x${string}`) {
  if (!tokenA || !tokenB) return undefined;
  try {
    return sortV3Tokens(tokenA, tokenB, wrappedNative);
  } catch {
    return undefined;
  }
}

export function trySortInfinityTokens(tokenA: Token | undefined, tokenB: Token | undefined) {
  if (!tokenA || !tokenB) return undefined;
  const addressA = isNativeToken(tokenA) ? ZERO_ADDRESS : tokenA.address.toLowerCase();
  const addressB = isNativeToken(tokenB) ? ZERO_ADDRESS : tokenB.address.toLowerCase();
  if (addressA === addressB) return undefined;
  return addressA < addressB
    ? { token0: tokenA, token1: tokenB }
    : { token0: tokenB, token1: tokenA };
}

export function getV4PositionManager(
  config: ReturnType<typeof getLiquidityDexConfigs>[number] | undefined,
  feeTier: LiquidityFeeTier | undefined,
): `0x${string}` | undefined {
  if (!config || !config.dexType.endsWith('-v4')) return undefined;
  if (config.dexType === 'pancake-v4') {
    return feeTier?.poolKind === 'Bin'
      ? config.pancakeInfinity?.binPositionManager
      : config.pancakeInfinity?.clPositionManager;
  }
  return config.positionManager;
}

export function getFeeTierValue(tier: LiquidityFeeTier): string {
  return tier.poolKind ? `${tier.poolKind}:${tier.fee}` : tier.fee.toString();
}

export function getDexVersionLabel(dexType: LiquidityDexType): string {
  return dexType.endsWith('-v4') ? 'V4' : dexType.endsWith('-v3') ? 'V3' : 'V2';
}

export function uniqueApprovalSymbols(approvals: LiquidityApprovalRequest[], tokenA: Token, tokenB: Token): string[] {
  const symbols: string[] = [];
  for (const approval of approvals) {
    const token = [tokenA, tokenB].find((item) => item.address.toLowerCase() === approval.token.toLowerCase());
    if (token && !symbols.includes(token.symbol)) symbols.push(token.symbol);
  }
  return symbols;
}
