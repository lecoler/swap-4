import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import { requestDelayedRefreshIdleCallback } from '../../../../shared/scheduler/global-refresh-scheduler';
import { FIRST_SCREEN_IDLE_MIN_DELAY_MS } from '../../../../shared/scheduler/idle-timing';
import { getLoadedEvmFeatureProfiles } from '../../config/chain-feature-profiles';
import { getCachedWalletGasPriceWei, loadWalletGasPriceWei } from './wallet-gas-price';
import { getCachedWalletBaseFeeWei, loadWalletBaseFeeWei } from './wallet-base-fee';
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
  const gasProfile = getLoadedEvmFeatureProfiles(input.chainId).gas;
  const requiresMinimumGasPrice = gasProfile?.fixedPriceMinimum === 'latest-block-base-fee';
  const [minimumGasPriceWei, setMinimumGasPriceWei] = useState<string | undefined>(() =>
    requiresMinimumGasPrice ? getCachedWalletBaseFeeWei(input.wallet) : undefined,
  );

  const refreshDefaultGasPrice = useCallback(async (): Promise<string | undefined> => {
    setGasLoading(true);
    try {
      const gasPriceWei = input.wallet ? await loadWalletGasPriceWei(input.wallet) : undefined;
      if (input.wallet && requiresMinimumGasPrice) {
        try {
          setMinimumGasPriceWei(await loadWalletBaseFeeWei(input.wallet));
        } catch {
          setMinimumGasPriceWei(undefined);
        }
      }
      setDefaultGasPriceWei(gasPriceWei);
      return gasPriceWei;
    } catch {
      // 节点 gas 查询失败时不阻断设置弹层；选择默认会回退为不主动传 gas 参数。
      setDefaultGasPriceWei(undefined);
      return undefined;
    } finally {
      setGasLoading(false);
    }
  }, [input.chainId, input.wallet, requiresMinimumGasPrice]);

  useEffect(() => {
    setSelectedGasSpeed(getStoredGasSpeedKey(input.chainId, input.storage));
    setDefaultGasPriceWei(getCachedWalletGasPriceWei(input.wallet));
    setMinimumGasPriceWei(
      requiresMinimumGasPrice ? getCachedWalletBaseFeeWei(input.wallet) : undefined,
    );
  }, [input.chainId, input.storage, input.wallet, requiresMinimumGasPrice]);

  useEffect(() => {
    if (!input.wallet) {
      setDefaultGasPriceWei(undefined);
      setMinimumGasPriceWei(undefined);
      setGasLoading(false);
      return;
    }

    const wallet = input.wallet;
    let active = true;
    const refresh = async () => {
      setGasLoading(true);
      try {
        const [gasPriceResult, baseFeeResult] = await Promise.allSettled([
          loadWalletGasPriceWei(wallet),
          requiresMinimumGasPrice ? loadWalletBaseFeeWei(wallet) : Promise.resolve(undefined),
        ]);
        if (active) {
          setDefaultGasPriceWei(
            gasPriceResult.status === 'fulfilled' ? gasPriceResult.value : undefined,
          );
          setMinimumGasPriceWei(
            baseFeeResult.status === 'fulfilled' ? baseFeeResult.value : undefined,
          );
        }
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
  }, [input.chainId, input.wallet, requiresMinimumGasPrice]);

  const onGasSpeedChange = useCallback((key: GasSpeedKey) => {
    setSelectedGasSpeed(key);
    storeGasSpeedKey(input.chainId, key, input.storage);
  }, [input.chainId, input.storage]);

  const gasOptions = useMemo(
    () => getGasSpeedOptions(input.chainId, defaultGasPriceWei, minimumGasPriceWei),
    [defaultGasPriceWei, input.chainId, minimumGasPriceWei],
  );
  const selectedGasOption = gasOptions.find((option) => option.key === selectedGasSpeed);
  const gasPriceBlocked = Boolean(selectedGasOption?.disabled);
  const gasPriceWei = useMemo(
    () => gasPriceBlocked
      ? undefined
      : resolveGasPriceWei({ chainId: input.chainId, selectedGasSpeed, defaultGasPriceWei }),
    [defaultGasPriceWei, gasPriceBlocked, input.chainId, selectedGasSpeed],
  );

  return {
    selectedGasSpeed,
    defaultGasPriceWei,
    minimumGasPriceWei,
    gasOptions,
    gasLoading,
    gasPriceWei,
    gasPriceReady: Boolean(gasPriceWei),
    gasPriceBlocked,
    onGasSpeedChange,
    refreshDefaultGasPrice,
  };
}
