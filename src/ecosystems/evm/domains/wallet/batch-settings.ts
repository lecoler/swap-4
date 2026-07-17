import { readUserPreferences, setUserPreference } from '../../../../shared/preferences/user-preferences';

type BatchSettingsStorage = Pick<Storage, 'getItem' | 'setItem'>;

function resolveStorage(storage?: BatchSettingsStorage): BatchSettingsStorage | undefined {
  return storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
}

export function getStoredGasSavingBatchEnabled(storage?: Pick<Storage, 'getItem'>): boolean {
  const targetStorage = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  const stored = readUserPreferences(targetStorage).swap.gasSavingBatchEnabled;
  return typeof stored === 'boolean' ? stored : false;
}

export function storeGasSavingBatchEnabled(enabled: boolean, storage?: BatchSettingsStorage): void {
  // 节省 Gas 是全局交易偏好，不按链拆分，所有支持批量交易的链上操作统一读取。
  setUserPreference('swap', 'gasSavingBatchEnabled', enabled, resolveStorage(storage));
}
