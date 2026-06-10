type BatchSettingsStorage = Pick<Storage, 'getItem' | 'setItem'>;

const GAS_SAVING_BATCH_STORAGE_KEY = 'momoswap.gasSavingBatch.v1';

function resolveStorage(storage?: BatchSettingsStorage): BatchSettingsStorage | undefined {
  return storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
}

export function getStoredGasSavingBatchEnabled(storage?: Pick<Storage, 'getItem'>): boolean {
  const targetStorage = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  return targetStorage?.getItem(GAS_SAVING_BATCH_STORAGE_KEY) === 'true';
}

export function storeGasSavingBatchEnabled(enabled: boolean, storage?: BatchSettingsStorage): void {
  // 节省 Gas 是全局交易偏好，不按链拆分，所有支持批量交易的链上操作统一读取。
  resolveStorage(storage)?.setItem(GAS_SAVING_BATCH_STORAGE_KEY, enabled ? 'true' : 'false');
}
