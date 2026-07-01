import { decimalToUnits } from '../../../../shared/amount';

export function isAmountGreaterThanBalance(amount: string, balance: string | undefined, decimals: number | undefined): boolean {
  if (!amount.trim() || balance === undefined || decimals === undefined) return false;
  try {
    // 金额比较必须转成最小单位，避免小数精度或科学计数法导致误判。
    return BigInt(decimalToUnits(amount, decimals)) > BigInt(decimalToUnits(balance, decimals));
  } catch {
    return false;
  }
}
