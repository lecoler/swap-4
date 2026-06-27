import { useCallback, useEffect, useState } from 'preact/hooks';
import { getStoredGasSavingBatchEnabled, storeGasSavingBatchEnabled } from './batch-settings';
import { loadAtomicBatchSupport } from './wallet-capabilities-cache';
import type { WalletState } from './wallet-types';

type BatchSettingsStorage = Pick<Storage, 'getItem' | 'setItem'>;

interface UseBatchSettingsInput {
  wallet?: WalletState;
  storage?: BatchSettingsStorage;
}

export function useBatchSettings(input: UseBatchSettingsInput) {
  const [gasSavingEnabled, setGasSavingEnabled] = useState(() =>
    getStoredGasSavingBatchEnabled(input.storage),
  );
  const [gasSavingSupported, setGasSavingSupported] = useState(false);
  const [gasSavingChecking, setGasSavingChecking] = useState(false);

  const forceDisable = useCallback(() => {
    setGasSavingSupported(false);
    setGasSavingChecking(false);
    setGasSavingEnabled(false);
    storeGasSavingBatchEnabled(false, input.storage);
  }, [input.storage]);

  useEffect(() => {
    let active = true;
    const wallet = input.wallet;
    if (!wallet) {
      forceDisable();
      return () => {
        active = false;
      };
    }

    setGasSavingChecking(true);
    void loadAtomicBatchSupport(wallet)
      .then((supported) => {
        if (!active) return;
        setGasSavingSupported(supported);
        setGasSavingChecking(false);
        if (supported) {
          setGasSavingEnabled(getStoredGasSavingBatchEnabled(input.storage));
          return;
        }
        // 当前钱包环境不支持批量交易时强制关闭，避免用户保存的旧偏好触发无效批量提交。
        setGasSavingEnabled(false);
        storeGasSavingBatchEnabled(false, input.storage);
      })
      .catch(() => {
        if (active) forceDisable();
      });

    return () => {
      active = false;
    };
  }, [forceDisable, input.storage, input.wallet]);

  const onGasSavingChange = useCallback((enabled: boolean) => {
    if (!gasSavingSupported) return;
    setGasSavingEnabled(enabled);
    storeGasSavingBatchEnabled(enabled, input.storage);
  }, [gasSavingSupported, input.storage]);

  return {
    gasSavingEnabled,
    gasSavingSupported,
    gasSavingChecking,
    gasSavingDisabled: gasSavingChecking || !gasSavingSupported,
    onGasSavingChange,
  };
}
