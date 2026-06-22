import { useCallback, useState } from 'preact/hooks';
import { getStoredFastSwapEnabled, storeFastSwapEnabled } from './fast-swap-settings';

type FastSwapSettingsStorage = Pick<Storage, 'getItem' | 'setItem'>;

interface UseFastSwapSettingsInput {
  storage?: FastSwapSettingsStorage;
}

export function useFastSwapSettings(input: UseFastSwapSettingsInput = {}) {
  const [fastSwapEnabled, setFastSwapEnabled] = useState(() => getStoredFastSwapEnabled(input.storage));

  const onFastSwapChange = useCallback((enabled: boolean) => {
    // hook 只保存全局偏好；是否真正走极速模式由 SwapPage 和 final quote 判断。
    setFastSwapEnabled(enabled);
    storeFastSwapEnabled(enabled, input.storage);
  }, [input.storage]);

  return {
    fastSwapEnabled,
    onFastSwapChange,
  };
}
