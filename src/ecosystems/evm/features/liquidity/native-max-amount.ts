import {
  decimalToUnits,
  limitDecimalPlaces,
  limitSignificantFractionDigits,
  unitsToDecimal,
} from '../../../../shared/amount';

export type LiquidityNativeMaxMode = 'v2' | 'v3';

// 这里的数值是最终可发送 gasLimit 预算，并高于当前各链 Router/PositionManager 的常见预估。
// 100% 快捷金额必须先留出 Gas，不能把账户全部原生币同时作为交易 value。
export const LIQUIDITY_NATIVE_MAX_GAS_LIMIT: Readonly<Record<LiquidityNativeMaxMode, bigint>> = {
  v2: 500_000n,
  v3: 1_500_000n,
};

export function resolveLiquidityNativeMaxAmount(input: {
  balance: string;
  decimals: number;
  gasPriceWei: string;
  mode: LiquidityNativeMaxMode;
}): { amount: string; gasReserveWei: bigint; spendableWei: bigint } {
  const balanceWei = BigInt(decimalToUnits(input.balance, input.decimals));
  const gasPriceWei = BigInt(input.gasPriceWei);
  if (gasPriceWei <= 0n) throw new Error('Invalid gas price');
  const gasReserveWei = LIQUIDITY_NATIVE_MAX_GAS_LIMIT[input.mode] * gasPriceWei;
  const spendableWei = balanceWei > gasReserveWei ? balanceWei - gasReserveWei : 0n;
  return {
    amount: spendableWei > 0n
      ? limitSignificantFractionDigits(
          limitDecimalPlaces(unitsToDecimal(spendableWei.toString(), input.decimals), input.decimals),
        )
      : '',
    gasReserveWei,
    spendableWei,
  };
}
