import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n';
import type { Token } from '../routefi/types';
import type { WalletState } from '../wallet/wallet-types';
import { loadLiquidityAdapter } from './adapters/liquidity-adapter-registry';
import { parsePositiveIntegerList } from './liquidity-page-helpers';
import type { LiquidityDexType, LiquidityFeeTier, LiquidityPoolStatus, LiquidityUserPositionResult } from './types';

export interface LiquidityPositionLookupState {
  loading: boolean;
  result?: LiquidityUserPositionResult;
  error?: string;
}

interface UseLiquidityPositionLookupOptions {
  activeTab: 'manage' | 'add';
  binTokenIdsInput: string;
  chainId: number;
  currentQueryKey: string;
  dexType: LiquidityDexType | '';
  feeTier: string;
  poolAddress?: string;
  poolStatus?: LiquidityPoolStatus;
  queryKey: string;
  selectedFeeTier?: LiquidityFeeTier;
  selectedPositionId: string;
  tokenA?: Token;
  tokenB?: Token;
  wallet?: WalletState;
}

export function useLiquidityPositionLookup(options: UseLiquidityPositionLookupOptions) {
  const [positionLookup, setPositionLookup] = useState<LiquidityPositionLookupState>({ loading: false });
  // 手动刷新 nonce 用于交易成功后按当前钱包、池子和仓位条件重新读取仓位。
  const [refreshNonce, setRefreshNonce] = useState(0);
  const account = options.wallet?.account;
  const tokenAAddress = options.tokenA?.address;
  const tokenBAddress = options.tokenB?.address;
  const reloadPosition = () => setRefreshNonce((value) => value + 1);

  useEffect(() => {
    let ignore = false;
    if (
      options.activeTab !== 'manage' ||
      !options.queryKey ||
      options.queryKey !== options.currentQueryKey ||
      !account ||
      !options.dexType ||
      !options.tokenA ||
      !options.tokenB ||
      options.poolStatus !== 'exists'
    ) {
      setPositionLookup({ loading: false });
      return () => {
        ignore = true;
      };
    }
    const dexType = options.dexType;
    const tokenA = options.tokenA;
    const tokenB = options.tokenB;
    const parsedBinIds = parsePositiveIntegerList(options.binTokenIdsInput);
    // V3 会先扫描仓位 ID，再带选中的 ID 刷新详情；刷新期间保留旧结果，避免撤出表单闪烁消失。
    // V4 CL / Bin 也允许空 ID 进入 adapter，由协议层自动发现候选仓位；手动输入只作为兜底条件参与刷新。
    setPositionLookup((current) => ({ loading: true, result: current.result, error: undefined }));
    loadLiquidityAdapter(dexType, options.chainId)
      .then((adapter) =>
        adapter.getUserPosition({
          chainId: options.chainId,
          dexType,
          tokenA,
          tokenB,
          fee: options.selectedFeeTier?.fee,
          poolKind: options.selectedFeeTier?.poolKind,
          account,
          positionId: options.selectedPositionId.trim() || undefined,
          binIds: options.selectedFeeTier?.poolKind === 'Bin' && parsedBinIds.length ? parsedBinIds : undefined,
        }),
      )
      .then((result) => {
        if (!ignore) setPositionLookup({ loading: false, result });
      })
      .catch(() => {
        if (!ignore) setPositionLookup({ loading: false, error: t('liquidity.positionUnavailable') });
      });

    return () => {
      ignore = true;
    };
  }, [
    options.activeTab,
    options.binTokenIdsInput,
    options.chainId,
    options.currentQueryKey,
    options.dexType,
    options.feeTier,
    options.poolAddress,
    options.poolStatus,
    account,
    options.queryKey,
    options.selectedPositionId,
    options.selectedFeeTier?.poolKind,
    tokenAAddress,
    tokenBAddress,
    refreshNonce,
  ]);

  return { positionLookup, reloadPosition };
}
