export const DEFAULT_SLIPPAGE_BPS = 50;
export const HIGH_RISK_SLIPPAGE_BPS = 5000;
// 自定义滑点最大允许 80%，统一给设置弹层、页面状态和本地缓存使用，避免不同层各自截断。
export const MAX_SLIPPAGE_BPS = 8000;

const SLIPPAGE_STORAGE_KEY = 'momoswap:slippage-bps:v1';

function resolveStorage(storage?: Pick<Storage, 'getItem' | 'setItem'>): Pick<Storage, 'getItem' | 'setItem'> | undefined {
  return storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
}

export function clampSlippageBps(bps: number): number {
  if (!Number.isFinite(bps)) return 0;
  return Math.max(0, Math.min(MAX_SLIPPAGE_BPS, Math.round(bps)));
}

export function getStoredSlippageBps(storage?: Pick<Storage, 'getItem'>): number {
  const targetStorage = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  const raw = targetStorage?.getItem(SLIPPAGE_STORAGE_KEY);
  if (!raw) return DEFAULT_SLIPPAGE_BPS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return DEFAULT_SLIPPAGE_BPS;
  return clampSlippageBps(parsed);
}

export function storeSlippageBps(bps: number, storage?: Pick<Storage, 'getItem' | 'setItem'>): void {
  resolveStorage(storage)?.setItem(SLIPPAGE_STORAGE_KEY, String(clampSlippageBps(bps)));
}
