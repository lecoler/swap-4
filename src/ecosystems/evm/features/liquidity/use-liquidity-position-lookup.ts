import { useEffect, useState } from 'preact/hooks';
import { t } from '../../../../shared/i18n';
import type { Token } from '../../domains/trading/types';
import type { WalletState } from '../../domains/wallet/wallet-types';
import { loadLiquidityAdapter } from './adapters/liquidity-adapter-registry';
import type { LiquidityDexType, LiquidityFeeTier, LiquidityPoolStatus, LiquidityUserPositionResult } from './types';

export interface LiquidityPositionLookupState {
  loading: boolean;
  result?: LiquidityUserPositionResult;
  error?: string;
}

interface UseLiquidityPositionLookupOptions {
  activeTab: 'manage' | 'add';
  chainId: number;
  currentQueryKey: string;
  dexType: LiquidityDexType | '';
  enabled?: boolean;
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

function preserveKnownV3PositionIds(
  result: LiquidityUserPositionResult,
  knownPositionIds: readonly string[] | undefined,
  selectedPositionId: string,
): LiquidityUserPositionResult {
  if (!selectedPositionId || !knownPositionIds?.includes(selectedPositionId)) return result;
  const mergedPositionIds = [...knownPositionIds];
  for (const id of result.positionIds ?? []) {
    if (!mergedPositionIds.includes(id)) mergedPositionIds.push(id);
  }
  return { ...result, positionIds: mergedPositionIds };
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
    const lookupEnabled = options.enabled ?? options.activeTab === 'manage';
    const lookupKey = options.activeTab === 'add' ? options.currentQueryKey : options.queryKey;
    if (
      !lookupEnabled ||
      !lookupKey ||
      lookupKey !== options.currentQueryKey ||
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
    // V3 添加页也需要读取 positionId，供“追加已有仓位”模式选择；V2 仍只在管理页读取。
    // V3 会先扫描仓位 ID，再带选中的 ID 刷新详情；刷新期间保留当前结果，避免撤出表单闪烁消失。
    setPositionLookup((current) => ({ loading: true, result: current.result, error: undefined }));
    loadLiquidityAdapter(dexType, options.chainId)
      .then((adapter) =>
        adapter.getUserPosition({
          chainId: options.chainId,
          dexType,
          tokenA,
          tokenB,
          fee: options.selectedFeeTier?.fee,
          account,
          positionId: options.selectedPositionId.trim() || undefined,
        }),
      )
      .then((result) => {
        if (ignore) return;
        const selectedPositionId = options.selectedPositionId.trim();
        setPositionLookup((current) => ({
          loading: false,
          result: selectedPositionId
            ? preserveKnownV3PositionIds(result, current.result?.positionIds, selectedPositionId)
            : result,
        }));
      })
      .catch(() => {
        if (!ignore) setPositionLookup({ loading: false, error: t('Unable to read position right now.') });
      });

    return () => {
      ignore = true;
    };
  }, [
    options.activeTab,
    options.chainId,
    options.currentQueryKey,
    options.dexType,
    options.enabled,
    options.feeTier,
    options.poolAddress,
    options.poolStatus,
    account,
    options.queryKey,
    options.selectedPositionId,
    tokenAAddress,
    tokenBAddress,
    refreshNonce,
  ]);

  return { positionLookup, reloadPosition };
}
