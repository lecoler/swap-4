import type { HandlerTaxResult } from '../../../domains/handler/handler-tax';
import { resolveTradeSlippage, validTaxBps, type TradeTaxEvidence } from '../../../domains/trading/tax-evidence';
import { readUserPreferences, setUserPreference } from '../../../../../shared/preferences/user-preferences';
import { dynamicSlippageSnapshot as resolveDynamicSlippageSnapshot, resolveAccountTotalTaxBps, validInputCostBps, type DynamicSlippageResolutionView } from '../../../domains/quotes/dynamic-slippage';
import { MAX_SLIPPAGE_BPS } from '../../../../../shared/settings/slippage';

export { AUTO_SLIPPAGE_EXTRA_BPS } from '../../../domains/quotes/slippage-policy';
export const SWAP_WARNING_SLIPPAGE_BPS = 1000;

type AutoSlippageStorage = Pick<Storage, 'getItem' | 'setItem'>;

function resolveStorage(storage?: AutoSlippageStorage): AutoSlippageStorage | undefined {
  return storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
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
  evidence?: TradeTaxEvidence;
  blocked?: 'zero-output' | 'slippage-too-high';
}

export type EffectiveSlippageSource =
  | 'account-simulation'
  | 'legacy-auto'
  | 'manual-fallback'
  | 'blocked'
  | 'manual';

export interface EffectiveSlippageResolution {
  slippageBps: number;
  source: EffectiveSlippageSource;
  autoPreferenceEnabled: boolean;
  accountSimulationVerified: boolean;
  evidence?: TradeTaxEvidence;
  blocked?: 'zero-output' | 'slippage-too-high';
}

export { resolveDynamicSlippageSnapshot };

export function resolveEffectiveSlippage(input: {
  autoSlippageEnabled: boolean;
  manualSlippageBps: number;
  legacyAuto: AutoSlippageState;
  accountOutput: DynamicSlippageResolutionView;
}): EffectiveSlippageResolution {
  if (!input.autoSlippageEnabled) {
    return {
      slippageBps: input.manualSlippageBps,
      source: 'manual',
      autoPreferenceEnabled: false,
      accountSimulationVerified: false,
    };
  }
  const accountSnapshot = resolveDynamicSlippageSnapshot(input.accountOutput);
  if (input.accountOutput.status === 'blocked') {
    return {
      slippageBps: input.accountOutput.accountAutoSlippageBps ?? input.manualSlippageBps,
      source: 'blocked',
      autoPreferenceEnabled: true,
      accountSimulationVerified: false,
      blocked: input.accountOutput.reason,
    };
  }
  if (accountSnapshot && validInputCostBps(accountSnapshot.inputCostBps)) {
    return {
      slippageBps: accountSnapshot.accountAutoSlippageBps, source: 'account-simulation', autoPreferenceEnabled: true,
      accountSimulationVerified: input.accountOutput.status === 'ready',
      blocked: accountSnapshot.accountAutoSlippageBps > MAX_SLIPPAGE_BPS ? 'slippage-too-high' : undefined,
    };
  }
  const accountTotalTaxBps = resolveAccountTotalTaxBps(accountSnapshot, input.legacyAuto.evidence);
  if (accountTotalTaxBps !== undefined) {
    const resolved = resolveTradeSlippage({
      enabled: true,
      manualBps: input.manualSlippageBps,
      totalTax: { bps: accountTotalTaxBps, source: 'account-simulation' },
    });
    return {
      ...resolved,
      source: 'account-simulation',
      autoPreferenceEnabled: true,
      accountSimulationVerified: input.accountOutput.status === 'ready',
    };
  }
  if (input.legacyAuto.available) {
    return {
      slippageBps: input.legacyAuto.slippageBps,
      evidence: input.legacyAuto.evidence,
      blocked: input.legacyAuto.blocked,
      source: 'legacy-auto',
      autoPreferenceEnabled: true,
      accountSimulationVerified: false,
    };
  }
  return {
    slippageBps: input.manualSlippageBps,
    source: 'manual-fallback',
    autoPreferenceEnabled: true,
    accountSimulationVerified: false,
  };
}

export function formatSlippagePercentFromBps(bps: number): string {
  const value = bps / 100;
  return Number.isInteger(value)
    ? value.toFixed(0)
    : value.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

export function resolveAutoSlippageState(input: {
  fallbackBps: number;
  currentHandlerTaxDetails?: HandlerTaxResult | null;
  modeTaxEvidence?: TradeTaxEvidence;
  thirdPartyTaxBps?: number;
  internalTaxBps?: number;
}): AutoSlippageState {
  const handlerTaxBps = input.currentHandlerTaxDetails?.freshness === 'stale'
    ? undefined
    : input.currentHandlerTaxDetails?.buyTaxBps ?? undefined;
  const totalTax = validTaxBps(handlerTaxBps)
    ? { bps: handlerTaxBps, source: 'path-simulation' as const }
    : input.modeTaxEvidence ?? (validTaxBps(input.internalTaxBps)
      ? { bps: input.internalTaxBps, source: 'internal' as const }
      : undefined);
  const result = resolveTradeSlippage({
    enabled: true,
    manualBps: input.fallbackBps,
    totalTax,
    thirdPartyTaxBps: input.thirdPartyTaxBps,
  });
  return {
    slippageBps: result.slippageBps,
    available: Boolean(result.evidence),
    ...(result.evidence ? { evidence: result.evidence } : {}),
    ...(result.blocked ? { blocked: result.blocked } : {}),
  };
}

export function resolveAutoSlippageBps(input: {
  fallbackBps: number;
  handlerTaxDetails?: HandlerTaxResult | null;
  thirdPartyTaxBps?: number;
  internalTaxBps?: number;
}): number {
  return resolveAutoSlippageState({
    fallbackBps: input.fallbackBps,
    currentHandlerTaxDetails: input.handlerTaxDetails,
    thirdPartyTaxBps: input.thirdPartyTaxBps,
    internalTaxBps: input.internalTaxBps,
  }).slippageBps;
}
