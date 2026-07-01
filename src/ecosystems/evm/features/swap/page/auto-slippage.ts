import type { HandlerTaxResult } from '../../../domains/handler/handler-tax';
import { clampSlippageBps } from '../../../../../shared/settings/slippage';

export const AUTO_SLIPPAGE_EXTRA_BPS = 100;

const AUTO_SLIPPAGE_STORAGE_KEY = 'w:swap-auto-slippage:v1';

type AutoSlippageStorage = Pick<Storage, 'getItem' | 'setItem'>;

function resolveStorage(storage?: AutoSlippageStorage): AutoSlippageStorage | undefined {
  return storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
}

function parseTaxRateTextBps(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const numeric = Number(value.replace('%', ''));
  if (!Number.isFinite(numeric)) return undefined;
  return Math.max(0, Math.round(numeric * 100));
}

export function getStoredAutoSlippageEnabled(storage?: Pick<Storage, 'getItem'>): boolean {
  const targetStorage = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  return targetStorage?.getItem(AUTO_SLIPPAGE_STORAGE_KEY) === '1';
}

export function storeAutoSlippageEnabled(enabled: boolean, storage?: AutoSlippageStorage): void {
  resolveStorage(storage)?.setItem(AUTO_SLIPPAGE_STORAGE_KEY, enabled ? '1' : '0');
}

export function resolveAutoSlippageBps(input: {
  fallbackBps: number;
  handlerTaxDetails?: HandlerTaxResult | null;
  internalTaxRateText?: string;
}): number {
  const handlerTaxBps =
    input.handlerTaxDetails && input.handlerTaxDetails.buyTaxBps !== null
      ? input.handlerTaxDetails.buyTaxBps
      : undefined;
  const internalTaxBps = handlerTaxBps === undefined ? parseTaxRateTextBps(input.internalTaxRateText) : undefined;
  const taxBps = handlerTaxBps ?? internalTaxBps;
  return taxBps === undefined ? input.fallbackBps : clampSlippageBps(taxBps + AUTO_SLIPPAGE_EXTRA_BPS);
}
