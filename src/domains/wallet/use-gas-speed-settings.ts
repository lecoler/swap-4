import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import { requestDelayedRefreshIdleCallback } from '../../shared/scheduler/global-refresh-scheduler';
import { FIRST_SCREEN_IDLE_MIN_DELAY_MS } from '../../shared/scheduler/idle-timing';
import { getCachedDefaultGasPriceWei, loadDefaultGasPriceWei } from './gas-price-cache';
import {
  type GasSpeedKey,
  getGasSpeedOptions,
  getStoredGasSpeedKey,
  storeGasSpeedKey,
} from './gas-speed';
import type { WalletState } from './wallet-types';

type GasSpeedStorage = Pick<Storage, 'getItem' | 'setItem'>;

interface UseGasSpeedSettingsInput {
  chainId: number;
  wallet?: WalletState;
  storage?: GasSpeedStorage;
}

export function useGasSpeedSettings(input: UseGasSpeedSettingsInput) {
  const [selectedGasSpeed, setSelectedGasSpeed] = useState<GasSpeedKey>(() =>
    getStoredGasSpeedKey(input.chainId, input.storage),
  );
  const [defaultGasPriceWei, setDefaultGasPriceWei] = useState<string | undefined>(() =>
    getCachedDefaultGasPriceWei(input.chainId),
  );
  const [gasLoading, setGasLoading] = useState(false);

  const refreshDefaultGasPrice = useCallback(async () => {
    setGasLoading(true);
    try {
      setDefaultGasPriceWei(await loadDefaultGasPriceWei({ chainId: input.chainId, wallet: input.wallet }));
    } catch {
      // 节点 gas 查询失败时不阻断设置弹层；选择默认会回退为不主动传 gas 参数。
      setDefaultGasPriceWei(undefined);
    } finally {
      setGasLoading(false);
    }
  }, [input.chainId, input.wallet]);

  useEffect(() => {
    setSelectedGasSpeed(getStoredGasSpeedKey(input.chainId, input.storage));
    setDefaultGasPriceWei(getCachedDefaultGasPriceWei(input.chainId));
  }, [input.chainId, input.storage]);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      setGasLoading(true);
      try {
        const gasPriceWei = await loadDefaultGasPriceWei({ chainId: input.chainId, wallet: input.wallet });
        if (active) setDefaultGasPriceWei(gasPriceWei);
      } catch {
        if (active) setDefaultGasPriceWei(undefined);
      } finally {
        if (active) setGasLoading(false);
      }
    };
    const cancel = requestDelayedRefreshIdleCallback(
      () => {
        void refresh();
      },
      1_500,
      1_000,
      FIRST_SCREEN_IDLE_MIN_DELAY_MS,
      'gas-speed-default',
    );
    return () => {
      active = false;
      cancel();
    };
  }, [input.chainId, input.wallet]);

  const onGasSpeedChange = useCallback((key: GasSpeedKey) => {
    setSelectedGasSpeed(key);
    storeGasSpeedKey(input.chainId, key, input.storage);
  }, [input.chainId, input.storage]);

  const gasOptions = useMemo(
    () => getGasSpeedOptions(input.chainId, defaultGasPriceWei),
    [defaultGasPriceWei, input.chainId],
  );

  return {
    selectedGasSpeed,
    defaultGasPriceWei,
    gasOptions,
    gasLoading,
    onGasSpeedChange,
    refreshDefaultGasPrice,
  };
}
