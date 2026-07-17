import { readUserPreferences, setUserPreference } from '../preferences/user-preferences';

const DEFAULT_SLIPPAGE_BPS = 50;
export const HIGH_RISK_SLIPPAGE_BPS = 5000;
// 自定义滑点最大允许 80%，统一给设置弹层、页面状态和本地缓存使用，避免不同层各自截断。
export const MAX_SLIPPAGE_BPS = 8000;

function resolveStorage(storage?: Pick<Storage, 'getItem' | 'setItem'>): Pick<Storage, 'getItem' | 'setItem'> | undefined {
  return storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
}

export function clampSlippageBps(bps: number): number {
  if (!Number.isFinite(bps)) return 0;
  return Math.max(0, Math.min(MAX_SLIPPAGE_BPS, Math.round(bps)));
}

export function getStoredSlippageBps(storage?: Pick<Storage, 'getItem'>): number {
  const targetStorage = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  const parsed = readUserPreferences(targetStorage).swap.slippageBps;
  if (parsed === undefined) return DEFAULT_SLIPPAGE_BPS;
  if (!Number.isFinite(parsed)) return DEFAULT_SLIPPAGE_BPS;
  return clampSlippageBps(parsed);
}

export function storeSlippageBps(bps: number, storage?: Pick<Storage, 'getItem' | 'setItem'>): void {
  setUserPreference('swap', 'slippageBps', clampSlippageBps(bps), resolveStorage(storage));
}
