import type { InternalTokenTaxRates } from './internal-token-tax';

const MAX_TAX_BPS = 10_000;

export const cheeseTokenTaxAbi = [
  {
    inputs: [],
    name: 'BUY_TAX_BPS',
    outputs: [{ internalType: 'uint256', name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'SELL_TAX_BPS',
    outputs: [{ internalType: 'uint256', name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const;

function toTaxBps(value: unknown): number | null {
  if (typeof value !== 'bigint' && typeof value !== 'number') return null;
  const numeric = Number(value);
  return Number.isSafeInteger(numeric) && numeric >= 0 && numeric <= MAX_TAX_BPS
    ? numeric
    : null;
}

export function resolveCheeseTokenTaxRates(input: {
  buyTaxBps: unknown;
  sellTaxBps: unknown;
}): InternalTokenTaxRates {
  return {
    buyTaxBps: toTaxBps(input.buyTaxBps),
    sellTaxBps: toTaxBps(input.sellTaxBps),
    transferTaxBps: 0,
  };
}
