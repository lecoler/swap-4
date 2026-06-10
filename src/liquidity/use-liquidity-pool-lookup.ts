import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n';
import type { Token } from '../routefi/types';
import { loadLiquidityAdapter } from './adapters/liquidity-adapter-registry';
import type { LiquidityDexType, LiquidityFeeTier, LiquidityPoolLookupResult } from './types';

export interface LiquidityPoolLookupState {
  loading: boolean;
  result?: LiquidityPoolLookupResult;
  error?: string;
}

interface UseLiquidityPoolLookupOptions {
  activeTab: 'manage' | 'add';
  chainId: number;
  currentQueryKey: string;
  dexType: LiquidityDexType | '';
  queryKey: string;
  selectedFeeTier?: LiquidityFeeTier;
  tokenA?: Token;
  tokenB?: Token;
}

export function useLiquidityPoolLookup(options: UseLiquidityPoolLookupOptions) {
  const [poolLookup, setPoolLookup] = useState<LiquidityPoolLookupState>({ loading: false });
  // 手动刷新 nonce 用于链上交易成功后按当前查询条件重新读取池子。
  const [refreshNonce, setRefreshNonce] = useState(0);
  const reloadPool = () => setRefreshNonce((value) => value + 1);

  useEffect(() => {
    let ignore = false;
    const lookupKey = options.activeTab === 'add' ? options.currentQueryKey : options.queryKey;
    if (!lookupKey || lookupKey !== options.currentQueryKey || !options.dexType || !options.tokenA || !options.tokenB) {
      setPoolLookup({ loading: false });
      return () => {
        ignore = true;
      };
    }
    if (options.tokenA.address.toLowerCase() === options.tokenB.address.toLowerCase()) {
      setPoolLookup({ loading: false, error: t('liquidity.sameToken') });
      return () => {
        ignore = true;
      };
    }

    const dexType = options.dexType;
    const tokenA = options.tokenA;
    const tokenB = options.tokenB;
    setPoolLookup({ loading: true });
    loadLiquidityAdapter(dexType, options.chainId)
      .then((adapter) =>
        adapter.getPool({
          chainId: options.chainId,
          dexType,
          tokenA,
          tokenB,
          fee: options.selectedFeeTier?.fee,
          poolKind: options.selectedFeeTier?.poolKind,
        }),
      )
      .then((result) => {
        if (!ignore) setPoolLookup({ loading: false, result });
      })
      .catch(() => {
        if (!ignore) setPoolLookup({ loading: false, error: t('liquidity.adapterUnavailable') });
      });

    return () => {
      ignore = true;
    };
  }, [
    options.activeTab,
    options.chainId,
    options.currentQueryKey,
    options.dexType,
    options.queryKey,
    options.selectedFeeTier?.fee,
    options.selectedFeeTier?.poolKind,
    options.tokenA,
    options.tokenB,
    refreshNonce,
  ]);

  return { poolLookup, reloadPool, setPoolLookup };
}
