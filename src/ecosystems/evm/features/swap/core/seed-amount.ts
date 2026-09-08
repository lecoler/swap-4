import type { Token } from '../../../domains/trading/types';
import { decimalToUnits } from '../../../../../shared/amount';

const NATIVE_SEED_SYMBOLS = new Set(['BNB', 'ETH', 'OKB']);
const STABLE_SEED_SYMBOLS = new Set(['USDT', 'USDC', 'DAI']);

export function resolveSeedAmount(token: Token): string {
  const symbol = token.symbol.toUpperCase();
  if (NATIVE_SEED_SYMBOLS.has(symbol)) return '0.1';
  if (STABLE_SEED_SYMBOLS.has(symbol)) return '100';
  return '1';
}

export function resolveSeedAmounts(token: Token): string[] {
  const symbol = token.symbol.toUpperCase();
  if (NATIVE_SEED_SYMBOLS.has(symbol)) return ['0.1', '1', '5'];
  if (STABLE_SEED_SYMBOLS.has(symbol)) return ['100', '1000', '5000'];
  return ['1', '10', '100'];
}

export function resolveSeedAmountUnits(token: Token): string {
  return decimalToUnits(resolveSeedAmount(token), token.decimals);
}
