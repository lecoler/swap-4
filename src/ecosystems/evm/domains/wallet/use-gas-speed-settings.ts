import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import { requestDelayedRefreshIdleCallback } from '../../../../shared/scheduler/global-refresh-scheduler';
import { FIRST_SCREEN_IDLE_MIN_DELAY_MS } from '../../../../shared/scheduler/idle-timing';
import { getCachedWalletGasPriceWei, loadWalletGasPriceWei } from './wallet-gas-price';
import {
  type GasSpeedKey,
  getGasSpeedOptions,
  getStoredGasSpeedKey,
  storeGasSpeedKey,
} from './gas-speed';
import type { WalletState } from './wallet-types';
import { resolveGasPriceWei } from './gas-overrides';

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
    getCachedWalletGasPriceWei(input.wallet),
  );
  const [gasLoading, setGasLoading] = useState(false);

  const refreshDefaultGasPrice = useCallback(async (): Promise<string | undefined> => {
    setGasLoading(true);
    try {
      const gasPriceWei = input.wallet ? await loadWalletGasPriceWei(input.wallet) : undefined;
      setDefaultGasPriceWei(gasPriceWei);
      return gasPriceWei;
    } catch {
      // 节点 gas 查询失败时不阻断设置弹层；选择默认会回退为不主动传 gas 参数。
      setDefaultGasPriceWei(undefined);
      return undefined;
    } finally {
      setGasLoading(false);
    }
  }, [input.chainId, input.wallet]);

  useEffect(() => {
    setSelectedGasSpeed(getStoredGasSpeedKey(input.chainId, input.storage));
    setDefaultGasPriceWei(getCachedWalletGasPriceWei(input.wallet));
  }, [input.chainId, input.storage, input.wallet]);

  useEffect(() => {
    if (!input.wallet) {
      setDefaultGasPriceWei(undefined);
      setGasLoading(false);
      return;
    }

    const wallet = input.wallet;
    let active = true;
    const refresh = async () => {
      setGasLoading(true);
      try {
        const gasPriceWei = await loadWalletGasPriceWei(wallet);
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
  const gasPriceWei = useMemo(
    () => resolveGasPriceWei({ chainId: input.chainId, selectedGasSpeed, defaultGasPriceWei }),
    [defaultGasPriceWei, input.chainId, selectedGasSpeed],
  );

  return {
    selectedGasSpeed,
    defaultGasPriceWei,
    gasOptions,
    gasLoading,
    gasPriceWei,
    gasPriceReady: Boolean(gasPriceWei),
    onGasSpeedChange,
    refreshDefaultGasPrice,
  };
}
