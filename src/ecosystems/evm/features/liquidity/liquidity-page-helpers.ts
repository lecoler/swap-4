import { ZERO_ADDRESS } from '../../config/chains';
import { formatDisplayNumber } from '../../../../shared/format/number';
import type { Token } from '../../domains/trading/types';
import { decimalToUnits, limitDecimalPlaces, unitsToDecimal } from '../../../../shared/amount';
import { formatEvmTokenBalance } from '../../domains/wallet/format-token-balance';
import type { LiquidityApprovalRequest } from './liquidity-transactions';
import type { LiquidityDexConfig, LiquidityDexType, LiquidityFeeTier, LiquidityPoolLookupResult, LiquidityPoolStatus, LiquidityV3AddMode } from './types';
import { sortV3Tokens } from './math/v3-price';

interface LiquidityActionFlagsOptions {
  selectedConfig?: LiquidityDexConfig;
  selectedFeeTier?: LiquidityFeeTier;
  dexType: LiquidityDexType | '';
  tokenA?: Token;
  tokenB?: Token;
  poolStatus?: LiquidityPoolStatus;
}

interface AddLiquidityButtonLabels {
  selectToken: string;
  inputAmount: string;
  invalidAmount: string;
  connectWallet: string;
  insufficientBalance: string;
  checkingPair: string;
  unavailable: string;
  initialPriceRequired: string;
  addNewLiquidity: string;
  addLiquidity: string;
}

interface AddLiquidityButtonStateOptions {
  tokenA?: Token;
  tokenB?: Token;
  dexType: LiquidityDexType | '';
  hasLiquidityAmounts: boolean;
  hasValidLiquidityAmounts: boolean;
  hasWallet: boolean;
  hasInsufficientLiquidityBalance: boolean;
  isPoolLoading: boolean;
  canAddLiquidity: boolean;
  missingInitialPrice: boolean;
  poolStatus?: LiquidityPoolStatus;
  v3AddMode?: LiquidityV3AddMode;
  selectedPositionId?: string;
  positionRequiredLabel?: string;
  labels: AddLiquidityButtonLabels;
}

interface RemoveLiquidityButtonLabels {
  selectToken: string;
  connectWallet: string;
  checkingPair: string;
  checkingPosition: string;
  unavailable: string;
  removeNoPosition: string;
  removeInvalidPercent: string;
  removeSelectPosition: string;
  removeLiquidity: string;
}

interface RemoveLiquidityStateOptions {
  tokenA?: Token;
  tokenB?: Token;
  dexType: LiquidityDexType | '';
  hasWallet: boolean;
  isPoolLoading?: boolean;
  isPositionLoading?: boolean;
  positionError?: string;
  canManageLiquidity: boolean;
  canBuildV3Action?: boolean;
  poolStatus?: LiquidityPoolStatus;
  hasPosition: boolean;
  hasValidRemovePercent: boolean;
  selectedPositionId?: string;
  labels: RemoveLiquidityButtonLabels;
}

interface LiquidityButtonState {
  disabled: boolean;
  label: string;
}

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

function matchesPoolAddress(token: Token | undefined, poolAddress: string | undefined, wrappedNative?: string): boolean {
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
  return formatEvmTokenBalance(unitsToDecimal(rawAmount, token.decimals));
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
  return formatEvmTokenBalance(unitsToDecimal(amount, token.decimals));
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

export function getFeeTierValue(tier: LiquidityFeeTier): string {
  return tier.fee.toString();
}

export function formatPoolTradingFee(swapFeeBps: number | undefined): string | undefined {
  if (swapFeeBps === undefined || !Number.isFinite(swapFeeBps) || swapFeeBps < 0) return undefined;
  return `${Number((swapFeeBps / 100).toFixed(2))}%`;
}

export function getDexVersionLabel(dexType: LiquidityDexType): string {
  if (dexType === 'fstswap-v2') return 'FST';
  return dexType.endsWith('-v3') ? 'V3' : 'V2';
}

export function uniqueApprovalSymbols(approvals: LiquidityApprovalRequest[], tokenA: Token, tokenB: Token): string[] {
  const symbols: string[] = [];
  for (const approval of approvals) {
    const token = [tokenA, tokenB].find((item) => item.address.toLowerCase() === approval.token.toLowerCase());
    if (token && !symbols.includes(token.symbol)) symbols.push(token.symbol);
  }
  return symbols;
}

export function getLiquidityActionFlags(options: LiquidityActionFlagsOptions) {
  const hasPairInput = Boolean(options.tokenA && options.tokenB && options.dexType);
  const canBuildV2Action = Boolean(options.selectedConfig?.dexType.endsWith('-v2') && hasPairInput);
  const canBuildV3Action = Boolean(options.selectedConfig?.dexType.endsWith('-v3') && hasPairInput);
  const canBuildClRangeAction = canBuildV3Action;
  const canManageLiquidity = canBuildV2Action || canBuildV3Action;
  const hasInitializablePoolStatus = options.poolStatus === 'exists' || options.poolStatus === 'missing';
  const canAddLiquidity = canBuildV2Action || (canBuildV3Action && hasInitializablePoolStatus);
  const v3PoolNeedsInitialization = canBuildV3Action && options.poolStatus === 'missing';
  const v2PoolNeedsInitialization = canBuildV2Action && options.poolStatus === 'missing';

  return {
    canBuildV2Action,
    canBuildV3Action,
    canBuildClRangeAction,
    canManageLiquidity,
    canAddLiquidity,
    v3PoolNeedsInitialization,
    v2PoolNeedsInitialization,
  };
}

export function getAddLiquidityButtonState(options: AddLiquidityButtonStateOptions): LiquidityButtonState {
  if (!options.tokenA || !options.tokenB || !options.dexType) return { disabled: true, label: options.labels.selectToken };
  if (!options.hasLiquidityAmounts) return { disabled: true, label: options.labels.inputAmount };
  if (!options.hasValidLiquidityAmounts) return { disabled: true, label: options.labels.invalidAmount };
  if (!options.hasWallet) return { disabled: true, label: options.labels.connectWallet };
  if (options.hasInsufficientLiquidityBalance) return { disabled: true, label: options.labels.insufficientBalance };
  if (options.isPoolLoading) return { disabled: true, label: options.labels.checkingPair };
  if (!options.canAddLiquidity) return { disabled: true, label: options.labels.unavailable };
  if (options.missingInitialPrice) return { disabled: true, label: options.labels.initialPriceRequired };
  if (options.v3AddMode === 'increase' && !options.selectedPositionId) {
    return { disabled: true, label: options.positionRequiredLabel ?? options.labels.unavailable };
  }
  return {
    disabled: false,
    label: options.poolStatus === 'missing' ? options.labels.addNewLiquidity : options.labels.addLiquidity,
  };
}

export function getRemoveLiquidityState(options: RemoveLiquidityStateOptions): {
  needsManualPositionLookup: boolean;
  showRemoveLiquidityCard: boolean;
  showAddLiquidityShortcut: boolean;
  buttonState: LiquidityButtonState;
} {
  const needsManualPositionLookup = false;
  const shouldShowPositionLookupCard = needsManualPositionLookup;
  const showRemoveLiquidityCard = Boolean(
    options.poolStatus === 'exists' &&
      options.canManageLiquidity &&
      (options.hasPosition || shouldShowPositionLookupCard),
  );
  const showAddLiquidityShortcut = Boolean(
    options.hasWallet &&
      options.poolStatus === 'exists' &&
      options.canManageLiquidity &&
      !shouldShowPositionLookupCard &&
      !options.isPositionLoading &&
      !options.positionError &&
      !options.hasPosition,
  );

  if (!options.tokenA || !options.tokenB || !options.dexType) {
    return {
      needsManualPositionLookup,
      showRemoveLiquidityCard,
      showAddLiquidityShortcut,
      buttonState: { disabled: true, label: options.labels.selectToken },
    };
  }
  if (!options.hasWallet) {
    return {
      needsManualPositionLookup,
      showRemoveLiquidityCard,
      showAddLiquidityShortcut,
      buttonState: { disabled: true, label: options.labels.connectWallet },
    };
  }
  if (options.isPoolLoading) {
    return {
      needsManualPositionLookup,
      showRemoveLiquidityCard,
      showAddLiquidityShortcut,
      buttonState: { disabled: true, label: options.labels.checkingPair },
    };
  }
  if (options.isPositionLoading) {
    return {
      needsManualPositionLookup,
      showRemoveLiquidityCard,
      showAddLiquidityShortcut,
      buttonState: { disabled: true, label: options.labels.checkingPosition },
    };
  }
  if (!options.canManageLiquidity || options.poolStatus !== 'exists') {
    return {
      needsManualPositionLookup,
      showRemoveLiquidityCard,
      showAddLiquidityShortcut,
      buttonState: { disabled: true, label: options.labels.unavailable },
    };
  }
  if (!options.hasPosition) {
    return {
      needsManualPositionLookup,
      showRemoveLiquidityCard,
      showAddLiquidityShortcut,
      buttonState: { disabled: true, label: options.labels.removeNoPosition },
    };
  }
  if (!options.hasValidRemovePercent) {
    return {
      needsManualPositionLookup,
      showRemoveLiquidityCard,
      showAddLiquidityShortcut,
      buttonState: { disabled: true, label: options.labels.removeInvalidPercent },
    };
  }
  if (options.canBuildV3Action && !options.selectedPositionId) {
    return {
      needsManualPositionLookup,
      showRemoveLiquidityCard,
      showAddLiquidityShortcut,
      buttonState: { disabled: true, label: options.labels.removeSelectPosition },
    };
  }
  return {
    needsManualPositionLookup,
    showRemoveLiquidityCard,
    showAddLiquidityShortcut,
    buttonState: { disabled: false, label: options.labels.removeLiquidity },
  };
}
