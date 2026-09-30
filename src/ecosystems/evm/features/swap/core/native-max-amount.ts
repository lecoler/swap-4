import {
  decimalToUnits,
  limitDecimalPlaces,
  limitSignificantFractionDigits,
  unitsToDecimal,
} from '../../../../../shared/amount';
import { isOnchainTradeQuote, type QuoteResult } from '../../../domains/quotes/quote-source';
import type { Token } from '../../../domains/trading/types';
import type { SwapMode } from '../orchestration/swap-mode-orchestrator';

const OBSERVED_GAS_HEADROOM_NUMERATOR = 110n;
const OBSERVED_GAS_HEADROOM_DENOMINATOR = 100n;

// 预算表示最终可发送 gasLimit，已包含比常规 estimate 更保守的余量。
// RouteFi 默认覆盖高税代币的多跳路径及最终 120% gas buffer；命中同币对同 routeHash 的真实
// estimate 后改用更贴近实际的会话内预算。不能只按普通 Router 交易估算，否则 MAX 会把
// eth_estimateGas 实际需要的 BNB 一并作为 value 用掉。
export const NATIVE_MAX_GAS_LIMIT_BY_MODE: Readonly<Record<SwapMode, bigint>> = {
  'native-wrap': 120_000n,
  'evm-v2-child': 2_500_000n,
  fourmeme: 600_000n,
  openfour: 600_000n,
  flap: 600_000n,
  cheese: 900_000n,
  unified: 2_500_000n,
  'swap-aggregator': 2_500_000n,
  'swap-aggregator-internal': 2_500_000n,
  routefi: 2_500_000n,
};

const observedGasLimits = new Map<string, bigint>();

function routeHash(result: QuoteResult | undefined): string {
  if (!isOnchainTradeQuote(result) || !result.raw || typeof result.raw !== 'object') return 'unknown';
  const raw = result.raw as { routeHash?: unknown; quote?: { route?: { routeHash?: unknown } } };
  const value = raw.routeHash ?? raw.quote?.route?.routeHash;
  return typeof value === 'string' && value.startsWith('0x') ? value.toLowerCase() : 'unknown';
}

export function buildNativeMaxGasProfileKey(input: {
  chainId: number;
  mode: SwapMode;
  tokenIn?: Token;
  tokenOut?: Token;
  quoteResult?: QuoteResult;
}): string {
  return [
    input.chainId,
    input.mode,
    input.tokenIn?.address.toLowerCase() ?? '',
    input.tokenOut?.address.toLowerCase() ?? '',
    routeHash(input.quoteResult),
  ].join(':');
}

export function resolveNativeMaxGasLimit(mode: SwapMode, profileKey: string): bigint {
  const baseline = NATIVE_MAX_GAS_LIMIT_BY_MODE[mode];
  const observed = observedGasLimits.get(profileKey);
  if (mode === 'cheese') return observed && observed > baseline ? observed : baseline;
  return observed ?? baseline;
}

export function recordNativeMaxObservedGasLimit(input: {
  profileKey: string;
  gasLimit: bigint;
}): void {
  if (!input.profileKey || input.gasLimit <= 0n) return;
  const buffered = (
    input.gasLimit * OBSERVED_GAS_HEADROOM_NUMERATOR + OBSERVED_GAS_HEADROOM_DENOMINATOR - 1n
  ) / OBSERVED_GAS_HEADROOM_DENOMINATOR;
  const existing = observedGasLimits.get(input.profileKey);
  if (!existing || buffered > existing) observedGasLimits.set(input.profileKey, buffered);
}

export interface NativeMaxAmountResult {
  amount: string;
  gasLimit: bigint;
  gasReserveWei: bigint;
  spendableWei: bigint;
}

export function resolveNativeMaxAmount(input: {
  balance: string;
  decimals: number;
  gasPriceWei: string;
  mode: SwapMode;
  profileKey: string;
}): NativeMaxAmountResult {
  const balanceWei = BigInt(decimalToUnits(input.balance, input.decimals));
  const gasPriceWei = BigInt(input.gasPriceWei);
  if (gasPriceWei <= 0n) throw new Error('Invalid gas price');
  const gasLimit = resolveNativeMaxGasLimit(input.mode, input.profileKey);
  const gasReserveWei = gasLimit * gasPriceWei;
  const spendableWei = balanceWei > gasReserveWei ? balanceWei - gasReserveWei : 0n;
  const amount = spendableWei > 0n
    ? limitSignificantFractionDigits(
        limitDecimalPlaces(unitsToDecimal(spendableWei.toString(), input.decimals), input.decimals),
      )
    : '';
  return { amount, gasLimit, gasReserveWei, spendableWei };
}

export async function resolveNativeMaxSelection(input: {
  balance: string;
  gasPriceWei?: string;
  loadGasPriceWei: () => Promise<string | undefined>;
  chainId: number;
  mode: SwapMode;
  tokenIn: Token;
  tokenOut?: Token;
  quoteResult?: QuoteResult;
}): Promise<(NativeMaxAmountResult & { gasPriceWei: string }) | undefined> {
  const gasPriceWei = input.gasPriceWei ?? await input.loadGasPriceWei();
  if (!gasPriceWei) return undefined;
  return {
    ...resolveNativeMaxAmount({
      balance: input.balance,
      decimals: input.tokenIn.decimals,
      gasPriceWei,
      mode: input.mode,
      profileKey: buildNativeMaxGasProfileKey(input),
    }),
    gasPriceWei,
  };
}

export function clearNativeMaxGasBudgetForTests(): void {
  observedGasLimits.clear();
}
