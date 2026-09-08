import { validTaxBps } from '../../trading/tax-evidence';
import type { InternalTokenTaxRates } from './internal-token-tax';

// OpenFour TaxToken 的代币税使用 bps；Helper estimate.totalFee 还包含其他费用。
export const openFourTokenTaxAbi = [
  {
    type: 'function', name: 'buyFeeRate', stateMutability: 'view',
    inputs: [], outputs: [{ type: 'uint256' }],
  },
  {
    type: 'function', name: 'sellFeeRate', stateMutability: 'view',
    inputs: [], outputs: [{ type: 'uint256' }],
  },
] as const;

function officialTaxBps(value: unknown): number | null {
  if (typeof value !== 'bigint' && typeof value !== 'number') return null;
  const bps = Number(value);
  return Number.isSafeInteger(bps) && validTaxBps(bps) ? bps : null;
}

export function resolveOpenFourTokenTaxRates(
  buyFeeRate: unknown,
  sellFeeRate: unknown,
): InternalTokenTaxRates {
  return {
    buyTaxBps: officialTaxBps(buyFeeRate),
    sellTaxBps: officialTaxBps(sellFeeRate),
    // 不支持 getter 或读取失败不等于零税，也不能用综合费率填充代币税。
    transferTaxBps: null,
  };
}
