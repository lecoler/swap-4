import type { InternalQuoteDetails } from '../quote-source';

const FOURMEME_NEW_TAX_TOKEN_CREATOR_TYPE = 8n;
const FOURMEME_CREATOR_TYPE_MASK = 0x3fn;
const MAX_TAX_BPS = 10_000;

export const fourMemeTokenTaxAbi = [
  {
    inputs: [],
    name: 'feeRateBuy',
    outputs: [{ internalType: 'uint256', name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'feeRateSell',
    outputs: [{ internalType: 'uint256', name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const;

export interface InternalTokenTaxRates {
  buyTaxBps: number | null;
  sellTaxBps: number | null;
  transferTaxBps: number | null;
}

type InternalTaxDetails = Pick<
  InternalQuoteDetails,
  'taxRateText' | 'buyTaxBps' | 'sellTaxBps' | 'transferTaxBps'
>;

function toBoundedBps(value: unknown): number | null {
  if (typeof value !== 'bigint' && typeof value !== 'number') return null;
  const numeric = Number(value);
  if (!Number.isSafeInteger(numeric) || numeric < 0 || numeric > MAX_TAX_BPS) return null;
  return numeric;
}

function percentUnitsToBps(value: unknown): number | null {
  const percent = toBoundedBps(value);
  if (percent === null || percent > 100) return null;
  return percent * 100;
}

function hasPositiveTax(rates: InternalTokenTaxRates): boolean {
  return (rates.buyTaxBps ?? 0) > 0 || (rates.sellTaxBps ?? 0) > 0;
}

function formatTaxRateText(bps: number): string {
  return (bps / 100).toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
}

export function buildInternalTaxDetails(
  rates: InternalTokenTaxRates | undefined,
  isSell: boolean,
): InternalTaxDetails {
  if (!rates || !hasPositiveTax(rates)) return {};
  const currentTaxBps = isSell ? rates.sellTaxBps : rates.buyTaxBps;
  return {
    taxRateText: currentTaxBps === null ? undefined : formatTaxRateText(currentTaxBps),
    buyTaxBps: rates.buyTaxBps,
    sellTaxBps: rates.sellTaxBps,
    transferTaxBps: rates.transferTaxBps,
  };
}

export function isFourMemeNewTaxToken(template: bigint): boolean {
  return ((template >> 10n) & FOURMEME_CREATOR_TYPE_MASK) === FOURMEME_NEW_TAX_TOKEN_CREATOR_TYPE;
}

export function resolveFourMemeTokenTaxRates(input: {
  template: bigint;
  buyRate: unknown;
  sellRate: unknown;
}): InternalTokenTaxRates | undefined {
  if (!isFourMemeNewTaxToken(input.template)) return undefined;

  const rates: InternalTokenTaxRates = {
    // FourMeme token8 exposes whole percentage units (1/3/5/10), unlike Flap's basis points.
    buyTaxBps: percentUnitsToBps(input.buyRate),
    sellTaxBps: percentUnitsToBps(input.sellRate),
    transferTaxBps: 0,
  };
  return hasPositiveTax(rates) ? rates : undefined;
}

export function resolveFlapTokenTaxRates(input: {
  buyTaxRate?: unknown;
  sellTaxRate?: unknown;
}): InternalTokenTaxRates | undefined {
  const rates: InternalTokenTaxRates = {
    buyTaxBps: toBoundedBps(input.buyTaxRate),
    sellTaxBps: toBoundedBps(input.sellTaxRate),
    transferTaxBps: 0,
  };
  return hasPositiveTax(rates) ? rates : undefined;
}
