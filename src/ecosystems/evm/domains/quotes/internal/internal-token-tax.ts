import type { InternalQuoteDetails } from '../quote-source';

const FOURMEME_TAX_TOKEN_CREATOR_TYPE_V8 = 8n;
const FOURMEME_TAX_TOKEN_CREATOR_TYPE_V9 = 9n;
const FOURMEME_CREATOR_TYPE_MASK = 0x3fn;
const MAX_TAX_BPS = 10_000;
const FLAP_BSC_BONDING_CURVE_TOTAL_TAX_FLOOR_BPS = 100;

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
  'taxRateText' | 'autoSlippageTaxRateText' | 'buyTaxBps' | 'sellTaxBps' | 'transferTaxBps'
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

function hasKnownDirectionalTax(rates: InternalTokenTaxRates): boolean {
  return rates.buyTaxBps !== null || rates.sellTaxBps !== null;
}

function formatTaxRateText(bps: number): string {
  return (bps / 100).toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
}

export function buildInternalTaxDetails(
  rates: InternalTokenTaxRates | undefined,
  isSell: boolean,
): InternalTaxDetails {
  if (!rates) return {};
  const currentTaxBps = isSell ? rates.sellTaxBps : rates.buyTaxBps;
  return {
    taxRateText: currentTaxBps === null || currentTaxBps <= 0
      ? undefined
      : formatTaxRateText(currentTaxBps),
    autoSlippageTaxRateText: currentTaxBps === null ? undefined : formatTaxRateText(currentTaxBps),
    buyTaxBps: rates.buyTaxBps,
    sellTaxBps: rates.sellTaxBps,
    transferTaxBps: rates.transferTaxBps,
  };
}

export function buildFlapTaxDetails(
  rates: InternalTokenTaxRates | undefined,
  isSell: boolean,
): InternalTaxDetails {
  const tokenTaxDetails = buildInternalTaxDetails(rates, isSell);
  if (!rates) return tokenTaxDetails;

  // Flap's BSC bonding-curve UI presents the effective total tax with a 1% floor.
  // Keep the raw token tax for slippage/price-impact calculations because the base
  // curve fee is already included in the contract quote.
  const totalTaxDetails = buildInternalTaxDetails({
    buyTaxBps: rates.buyTaxBps === null
      ? null
      : Math.max(rates.buyTaxBps, FLAP_BSC_BONDING_CURVE_TOTAL_TAX_FLOOR_BPS),
    sellTaxBps: rates.sellTaxBps === null
      ? null
      : Math.max(rates.sellTaxBps, FLAP_BSC_BONDING_CURVE_TOTAL_TAX_FLOOR_BPS),
    transferTaxBps: rates.transferTaxBps,
  }, isSell);
  return {
    ...totalTaxDetails,
    autoSlippageTaxRateText: tokenTaxDetails.autoSlippageTaxRateText,
  };
}

export function isFourMemeNewTaxToken(template: bigint): boolean {
  const creatorType = (template >> 10n) & FOURMEME_CREATOR_TYPE_MASK;
  return creatorType === FOURMEME_TAX_TOKEN_CREATOR_TYPE_V8
    || creatorType === FOURMEME_TAX_TOKEN_CREATOR_TYPE_V9;
}

export function resolveFourMemeTokenTaxRates(input: {
  template: bigint;
  buyRate: unknown;
  sellRate: unknown;
}): InternalTokenTaxRates | undefined {
  if (!isFourMemeNewTaxToken(input.template)) {
    // FourMeme 常规代币在内盘曲线阶段没有方向税；0 是已知值，不是“测税失败”。
    return { buyTaxBps: 0, sellTaxBps: 0, transferTaxBps: 0 };
  }

  const rates: InternalTokenTaxRates = {
    // FourMeme token8/token9 expose whole percentage units (1/3/5/10), unlike Flap's basis points.
    buyTaxBps: percentUnitsToBps(input.buyRate),
    sellTaxBps: percentUnitsToBps(input.sellRate),
    transferTaxBps: 0,
  };
  return hasKnownDirectionalTax(rates) ? rates : undefined;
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
  return hasKnownDirectionalTax(rates) ? rates : undefined;
}
