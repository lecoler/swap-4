type FastSwapSettingsStorage = Pick<Storage, 'getItem' | 'setItem'>;
type FastSwapReadStorage = Pick<Storage, 'getItem'>;

const FAST_SWAP_STORAGE_KEY = 'momoswap.routefiFastSwap.v1';

function resolveStorage(storage?: FastSwapSettingsStorage): FastSwapSettingsStorage | undefined {
  return storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
}

function resolveReadStorage(storage?: FastSwapReadStorage): FastSwapReadStorage | undefined {
  return storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
}

export function getStoredFastSwapEnabled(storage?: FastSwapReadStorage): boolean {
  return resolveReadStorage(storage)?.getItem(FAST_SWAP_STORAGE_KEY) === 'true';
}

export function storeFastSwapEnabled(enabled: boolean, storage?: FastSwapSettingsStorage): void {
  // 极速模式是普通兑换的全局执行偏好，不按链拆分；具体是否生效由 RouteFi final quote 决定。
  resolveStorage(storage)?.setItem(FAST_SWAP_STORAGE_KEY, enabled ? 'true' : 'false');
}
