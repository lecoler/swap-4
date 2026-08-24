import type { InternalTokenTaxRates } from './internal-token-tax';

const CHEESE_TAX_TOKEN_TYPES = new Set([3, 4]);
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

export function isCheeseTaxTokenType(tokenType: number): boolean {
  return CHEESE_TAX_TOKEN_TYPES.has(tokenType);
}

export function resolveCheeseTokenTaxRates(input: {
  tokenType: number;
  buyTaxBps: unknown;
  sellTaxBps: unknown;
}): InternalTokenTaxRates | undefined {
  if (!isCheeseTaxTokenType(input.tokenType)) {
    // Non-tax Cheese templates do not expose the optional tax ABI. The revert is a known 0-tax path.
    return { buyTaxBps: 0, sellTaxBps: 0, transferTaxBps: 0 };
  }

  const rates: InternalTokenTaxRates = {
    buyTaxBps: toTaxBps(input.buyTaxBps),
    sellTaxBps: toTaxBps(input.sellTaxBps),
    transferTaxBps: 0,
  };
  return rates.buyTaxBps !== null || rates.sellTaxBps !== null ? rates : undefined;
}
