import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import { createPublicClient, custom } from 'viem';
import { getChain, toViemChain } from '../config/chains';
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

async function loadDefaultGasPriceWei(input: { chainId: number; wallet: WalletState }): Promise<string> {
  const client = createPublicClient({
    chain: toViemChain(getChain(input.chainId)),
    transport: custom(input.wallet.provider, { retryCount: 0 }),
  });
  return (await client.getGasPrice()).toString();
}

export function useGasSpeedSettings(input: UseGasSpeedSettingsInput) {
  const [selectedGasSpeed, setSelectedGasSpeed] = useState<GasSpeedKey>(() =>
    getStoredGasSpeedKey(input.chainId, input.storage),
  );
  const [defaultGasPriceWei, setDefaultGasPriceWei] = useState<string>();
  const [gasLoading, setGasLoading] = useState(false);

  const refreshDefaultGasPrice = useCallback(async () => {
    if (!input.wallet) {
      setDefaultGasPriceWei(undefined);
      setGasLoading(false);
      return;
    }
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
  }, [input.chainId, input.storage]);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      if (!input.wallet) {
        setDefaultGasPriceWei(undefined);
        setGasLoading(false);
        return;
      }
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
    void refresh();
    return () => {
      active = false;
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
