import type { HandlerTaxResult } from '../../../domains/handler/handler-tax';
import { clampSlippageBps } from '../../../../../shared/settings/slippage';
import { readUserPreferences, setUserPreference } from '../../../../../shared/preferences/user-preferences';

export const AUTO_SLIPPAGE_EXTRA_BPS = 100;
export const SWAP_WARNING_SLIPPAGE_BPS = 1000;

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
  const stored = readUserPreferences(targetStorage).swap.autoSlippageEnabled;
  return typeof stored === 'boolean' ? stored : true;
}

export function storeAutoSlippageEnabled(enabled: boolean, storage?: AutoSlippageStorage): void {
  setUserPreference('swap', 'autoSlippageEnabled', enabled, resolveStorage(storage));
}

export interface AutoSlippageState {
  slippageBps: number;
  available: boolean;
}

export function resolveAutoSlippageState(input: {
  fallbackBps: number;
  currentHandlerTaxDetails?: HandlerTaxResult | null;
  thirdPartyTaxBps?: number;
  internalTaxRateText?: string;
}): AutoSlippageState {
  const handlerTaxBps = input.currentHandlerTaxDetails?.freshness === 'stale'
    ? undefined
    : input.currentHandlerTaxDetails?.buyTaxBps ?? undefined;
  const internalTaxBps = handlerTaxBps === undefined && input.thirdPartyTaxBps === undefined
    ? parseTaxRateTextBps(input.internalTaxRateText)
    : undefined;
  const taxBps = handlerTaxBps ?? input.thirdPartyTaxBps ?? internalTaxBps;

  if (taxBps === undefined) {
    return { slippageBps: input.fallbackBps, available: false };
  }

  return {
    slippageBps: clampSlippageBps(taxBps + AUTO_SLIPPAGE_EXTRA_BPS),
    available: true,
  };
}

export function resolveAutoSlippageBps(input: {
  fallbackBps: number;
  handlerTaxDetails?: HandlerTaxResult | null;
  thirdPartyTaxBps?: number;
  internalTaxRateText?: string;
}): number {
  return resolveAutoSlippageState({
    fallbackBps: input.fallbackBps,
    currentHandlerTaxDetails: input.handlerTaxDetails,
    thirdPartyTaxBps: input.thirdPartyTaxBps,
    internalTaxRateText: input.internalTaxRateText,
  }).slippageBps;
}
