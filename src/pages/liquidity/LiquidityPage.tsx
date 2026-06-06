import { useEffect, useMemo, useState } from 'preact/hooks';
import { getChain, ZERO_ADDRESS } from '../../config/chains';
import { getEnv } from '../../config/env';
import { SelectControl } from '../../components/SelectControl';
import { TokenSelectButton } from '../../components/TokenSelectButton';
import { LoadingInline } from '../../components/LoadingInline';
import { formatDisplayNumber } from '../../format/number';
import { t } from '../../i18n';
import { loadLiquidityAdapter } from '../../liquidity/adapters/liquidity-adapter-registry';
import { getLiquidityDexConfigs } from '../../liquidity/config/dex-config';
import { getFullRangeTicks, priceToUsableTick } from '../../liquidity/math/ticks';
import { encodeInitialSqrtPriceX96, sortV3Tokens } from '../../liquidity/math/v3-price';
import { RouteFiClient } from '../../routefi/client';
import type { Token } from '../../routefi/types';
import { decimalToUnits, unitsToDecimal } from '../../swap/amount';
import { compactAddress } from '../../tokens/address-format';
import { getCommonTokens } from '../../tokens/common-tokens';
import { getCustomTokens, saveCustomToken } from '../../tokens/custom-tokens';
import { loadTokenList } from '../../tokens/load-token-list';
import { buildTokenRegistry } from '../../tokens/token-registry';
import { useLazyComponent } from '../../hooks/useLazyComponent';
import type { LiquidityDexType, LiquidityFeeTier, LiquidityPoolLookupResult, LiquidityUserPositionResult } from '../../liquidity/types';
import type { LiquidityApprovalRequest } from '../../liquidity/liquidity-transactions';
import type { WalletState } from '../../wallet/wallet-types';

interface LiquidityPageProps {
  chainId: number;
  wallet?: WalletState;
}

type LiquidityTokenSide = 'tokenA' | 'tokenB';

const routeFi = new RouteFiClient(getEnv().routeFiBaseUrl);
const loadTokenSelector = () => import('../../components/TokenSelector').then((module) => module.TokenSelector);

function isNativeToken(token: Token): boolean {
  return token.address.toLowerCase() === ZERO_ADDRESS;
}

function toPercentBps(value: string): number {
  const percent = Number(value);
  return Math.round(Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0)) * 100);
}

function percentOf(amount: bigint, percentBps: number): bigint {
  return (amount * BigInt(percentBps)) / 10000n;
}

function parseTick(value: string): number | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  return Number.isInteger(parsed) ? parsed : undefined;
}

function parsePositiveInteger(value: string): number | undefined {
  const parsed = Number(value.trim());
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function parsePositiveIntegerList(value: string): string[] {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => /^\d+$/.test(item));
}

function isZeroRawAmount(value: string | undefined): boolean {
  if (!value) return false;
  try {
    return BigInt(value) === 0n;
  } catch {
    return false;
  }
}

function matchesPoolAddress(token: Token | undefined, poolAddress: string | undefined, wrappedNative?: string): boolean {
  if (!token || !poolAddress) return false;
  const normalizedPoolAddress = poolAddress.toLowerCase();
  if (token.address.toLowerCase() === normalizedPoolAddress) return true;
  return isNativeToken(token) && Boolean(wrappedNative && wrappedNative.toLowerCase() === normalizedPoolAddress);
}

function getPoolToken(poolAddress: string | undefined, tokenA: Token | undefined, tokenB: Token | undefined, wrappedNative?: string): Token | undefined {
  if (matchesPoolAddress(tokenA, poolAddress, wrappedNative)) return tokenA;
  if (matchesPoolAddress(tokenB, poolAddress, wrappedNative)) return tokenB;
  return undefined;
}

function formatTokenAmount(rawAmount: string | undefined, token: Token | undefined): string | undefined {
  if (!rawAmount || !token) return undefined;
  return `${formatDisplayNumber(unitsToDecimal(rawAmount, token.decimals), 6)} ${token.symbol}`;
}

function trySortV3Tokens(tokenA: Token | undefined, tokenB: Token | undefined, wrappedNative?: `0x${string}`) {
  if (!tokenA || !tokenB) return undefined;
  try {
    return sortV3Tokens(tokenA, tokenB, wrappedNative);
  } catch {
    return undefined;
  }
}

function trySortInfinityTokens(tokenA: Token | undefined, tokenB: Token | undefined) {
  if (!tokenA || !tokenB) return undefined;
  const addressA = isNativeToken(tokenA) ? ZERO_ADDRESS : tokenA.address.toLowerCase();
  const addressB = isNativeToken(tokenB) ? ZERO_ADDRESS : tokenB.address.toLowerCase();
  if (addressA === addressB) return undefined;
  return addressA < addressB
    ? { token0: tokenA, token1: tokenB }
    : { token0: tokenB, token1: tokenA };
}

function getV4PositionManager(config: ReturnType<typeof getLiquidityDexConfigs>[number] | undefined, feeTier: LiquidityFeeTier | undefined): `0x${string}` | undefined {
  if (!config || !config.dexType.endsWith('-v4')) return undefined;
  if (config.dexType === 'pancake-v4') {
    return feeTier?.poolKind === 'Bin'
      ? config.pancakeInfinity?.binPositionManager
      : config.pancakeInfinity?.clPositionManager;
  }
  return config.positionManager;
}

function getFeeTierValue(tier: LiquidityFeeTier): string {
  return tier.poolKind ? `${tier.poolKind}:${tier.fee}` : tier.fee.toString();
}

export function LiquidityPage(props: LiquidityPageProps) {
  const { chainId } = props;
  const dexConfigs = useMemo(() => getLiquidityDexConfigs(chainId), [chainId]);
  const firstEnabled = dexConfigs.find((config) => config.enabled);
  const [dexType, setDexType] = useState<LiquidityDexType | ''>(() => firstEnabled?.dexType ?? '');
  const [feeTier, setFeeTier] = useState<string>(() => firstEnabled?.feeTiers?.[0] ? getFeeTierValue(firstEnabled.feeTiers[0]) : '');
  const [tokens, setTokens] = useState<Token[]>(() => getCommonTokens(chainId));
  const [tokenA, setTokenA] = useState<Token>();
  const [tokenB, setTokenB] = useState<Token>();
  const [selectorSide, setSelectorSide] = useState<LiquidityTokenSide | null>(null);
  const [amountA, setAmountA] = useState('');
  const [amountB, setAmountB] = useState('');
  const [removePercent, setRemovePercent] = useState('100');
  const [selectedPositionId, setSelectedPositionId] = useState('');
  const [tickLowerInput, setTickLowerInput] = useState('');
  const [tickUpperInput, setTickUpperInput] = useState('');
  const [priceLowerInput, setPriceLowerInput] = useState('');
  const [priceUpperInput, setPriceUpperInput] = useState('');
  const [initialPriceInput, setInitialPriceInput] = useState('');
  const [binCountXInput, setBinCountXInput] = useState('2');
  const [binCountYInput, setBinCountYInput] = useState('2');
  const [binIdSlippageInput, setBinIdSlippageInput] = useState('0');
  const [binInitialActiveIdInput, setBinInitialActiveIdInput] = useState('8388608');
  const [binTokenIdsInput, setBinTokenIdsInput] = useState('');
  const [actionStatus, setActionStatus] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionHash, setActionHash] = useState('');
  const [poolLookup, setPoolLookup] = useState<{
    loading: boolean;
    result?: LiquidityPoolLookupResult;
    error?: string;
  }>({ loading: false });
  const [positionLookup, setPositionLookup] = useState<{
    loading: boolean;
    result?: LiquidityUserPositionResult;
    error?: string;
  }>({ loading: false });
  const selectedConfig = dexConfigs.find((config) => config.dexType === dexType);
  const chain = getChain(chainId);
  const TokenSelector = useLazyComponent(selectorSide !== null, loadTokenSelector);

  const dexOptions = dexConfigs.filter((config) => config.enabled).map((config) => ({
    value: config.dexType,
    label: config.label,
  }));
  const feeOptions = selectedConfig?.feeTiers?.map((tier) => ({
    value: getFeeTierValue(tier),
    label: tier.label,
  })) ?? [];
  const selectedFeeTier = selectedConfig?.feeTiers?.find((tier) => getFeeTierValue(tier) === feeTier);

  useEffect(() => {
    const nextFirstEnabled = dexConfigs.find((config) => config.enabled);
    if (!dexType || !dexConfigs.some((config) => config.dexType === dexType && config.enabled)) {
      setDexType(nextFirstEnabled?.dexType ?? '');
    }
  }, [dexConfigs, dexType]);

  useEffect(() => {
    setFeeTier(selectedConfig?.feeTiers?.[0] ? getFeeTierValue(selectedConfig.feeTiers[0]) : '');
  }, [selectedConfig]);

  useEffect(() => {
    if (!selectedFeeTier?.tickSpacing) {
      setTickLowerInput('');
      setTickUpperInput('');
      return;
    }
    const fullRange = getFullRangeTicks(selectedFeeTier.tickSpacing);
    setTickLowerInput(String(fullRange.tickLower));
    setTickUpperInput(String(fullRange.tickUpper));
    setPriceLowerInput('');
    setPriceUpperInput('');
  }, [selectedFeeTier]);

  useEffect(() => {
    setInitialPriceInput('');
  }, [chainId, dexType, feeTier, tokenA, tokenB]);

  useEffect(() => {
    let ignore = false;
    setTokens(getCommonTokens(chainId));
    setTokenA(undefined);
    setTokenB(undefined);
    loadTokenList(chainId, () => routeFi.getTokens(chainId)).then((nextTokens) => {
      if (!ignore) setTokens(nextTokens);
    });
    return () => {
      ignore = true;
    };
  }, [chainId]);

  useEffect(() => {
    let ignore = false;
    if (!dexType || !tokenA || !tokenB) {
      setPoolLookup({ loading: false });
      return () => {
        ignore = true;
      };
    }
    if (tokenA.address.toLowerCase() === tokenB.address.toLowerCase()) {
      setPoolLookup({ loading: false, error: t('liquidity.sameToken') });
      return () => {
        ignore = true;
      };
    }

    setPoolLookup({ loading: true });
    loadLiquidityAdapter(dexType, chainId)
      .then((adapter) =>
        adapter.getPool({
          chainId,
          dexType,
          tokenA,
          tokenB,
          fee: selectedFeeTier?.fee,
          poolKind: selectedFeeTier?.poolKind,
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
  }, [chainId, dexType, feeTier, tokenA, tokenB]);

  useEffect(() => {
    let ignore = false;
    if (!props.wallet?.account || !dexType || !tokenA || !tokenB || poolLookup.result?.status !== 'exists') {
      setPositionLookup({ loading: false });
      return () => {
        ignore = true;
      };
    }
    if (dexType.endsWith('-v4')) {
      if ((selectedFeeTier?.poolKind ?? 'CL') === 'CL' && !selectedPositionId.trim()) {
        setPositionLookup({ loading: false });
        return () => {
          ignore = true;
        };
      }
      if (dexType === 'pancake-v4' && selectedFeeTier?.poolKind === 'Bin' && !parsePositiveIntegerList(binTokenIdsInput).length) {
        setPositionLookup({ loading: false });
        return () => {
          ignore = true;
        };
      }
    }

    setPositionLookup({ loading: true });
    loadLiquidityAdapter(dexType, chainId)
      .then((adapter) =>
        adapter.getUserPosition({
          chainId,
          dexType,
          tokenA,
          tokenB,
          fee: selectedFeeTier?.fee,
          poolKind: selectedFeeTier?.poolKind,
          account: props.wallet!.account,
          positionId: selectedPositionId.trim() || undefined,
          binIds: selectedFeeTier?.poolKind === 'Bin' ? parsePositiveIntegerList(binTokenIdsInput) : undefined,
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
  }, [binTokenIdsInput, chainId, dexType, feeTier, poolLookup.result?.poolAddress, poolLookup.result?.status, props.wallet, selectedPositionId, selectedFeeTier?.poolKind, tokenA, tokenB]);

  useEffect(() => {
    if (dexType.endsWith('-v4')) return;
    const positionIds = positionLookup.result?.positionIds ?? [];
    if (!positionIds.length) {
      setSelectedPositionId('');
      return;
    }
    if (!selectedPositionId || !positionIds.includes(selectedPositionId)) {
      setSelectedPositionId(positionIds[0]);
    }
  }, [dexType, positionLookup.result?.positionIds, selectedPositionId]);

  const formattedLpBalance = positionLookup.result?.lpBalance
    ? formatDisplayNumber(unitsToDecimal(positionLookup.result.lpBalance, 18), 6)
    : undefined;
  const formattedShare = positionLookup.result?.shareBps !== undefined
    ? formatDisplayNumber(positionLookup.result.shareBps / 100, 4)
    : undefined;
  const canBuildV2Action = Boolean(selectedConfig?.dexType.endsWith('-v2') && tokenA && tokenB && dexType);
  const canBuildV3Action = Boolean(selectedConfig?.dexType.endsWith('-v3') && tokenA && tokenB && dexType);
  const canBuildV4Action = Boolean(selectedConfig?.dexType.endsWith('-v4') && tokenA && tokenB && dexType);
  const canBuildPancakeV4Action = Boolean(selectedConfig?.dexType === 'pancake-v4' && tokenA && tokenB && dexType);
  const canBuildV4ClAction = canBuildV4Action && (selectedFeeTier?.poolKind ?? 'CL') === 'CL';
  const canBuildPancakeV4ClAction = canBuildPancakeV4Action && selectedFeeTier?.poolKind === 'CL';
  const canBuildClRangeAction = canBuildV3Action || canBuildV4ClAction;
  const canBuildBinAction = canBuildPancakeV4Action && selectedFeeTier?.poolKind === 'Bin';
  const canBurnEmptyV4ClPosition = canBuildV4ClAction && positionLookup.result?.hasPosition && isZeroRawAmount(positionLookup.result.lpBalance);
  const canManageLiquidity = canBuildV2Action || canBuildV3Action || canBuildV4Action;
  const canAddLiquidity =
    canBuildV2Action ||
    (canBuildV3Action && (poolLookup.result?.status === 'exists' || poolLookup.result?.status === 'missing')) ||
    (canBuildV4Action && (poolLookup.result?.status === 'exists' || poolLookup.result?.status === 'missing'));
  const v3PoolNeedsInitialization = canBuildV3Action && poolLookup.result?.status === 'missing';
  const v4PoolNeedsInitialization = canBuildV4Action && poolLookup.result?.status === 'missing';
  const poolChecking = (canBuildV3Action || canBuildV4Action) && poolLookup.loading;
  const v4PositionManager = getV4PositionManager(selectedConfig, selectedFeeTier);
  const approvalSpender = canBuildV4Action
    ? v4PositionManager
    : canBuildV3Action
      ? selectedConfig?.positionManager
      : selectedConfig?.router;
  const v3SortedTokens = canBuildV3Action ? trySortV3Tokens(tokenA, tokenB, selectedConfig?.wrappedNative) : undefined;
  const v4SortedTokens = canBuildV4Action ? trySortInfinityTokens(tokenA, tokenB) : undefined;
  const initialPriceTokens = v3PoolNeedsInitialization ? v3SortedTokens : canBuildV4ClAction && v4PoolNeedsInitialization ? v4SortedTokens : undefined;
  const poolToken0 = getPoolToken(poolLookup.result?.token0, tokenA, tokenB, selectedConfig?.wrappedNative);
  const poolToken1 = getPoolToken(poolLookup.result?.token1, tokenA, tokenB, selectedConfig?.wrappedNative);
  const poolIdentifier = poolLookup.result?.poolAddress ?? poolLookup.result?.poolId;
  const poolReserve0 = formatTokenAmount(poolLookup.result?.reserve0, poolToken0);
  const poolReserve1 = formatTokenAmount(poolLookup.result?.reserve1, poolToken1);
  const poolLiquidity = poolLookup.result?.totalSupply
    ? formatDisplayNumber(unitsToDecimal(poolLookup.result.totalSupply, 18), 6)
    : undefined;
  const withdrawable0 = formatTokenAmount(positionLookup.result?.withdrawable0, poolToken0);
  const withdrawable1 = formatTokenAmount(positionLookup.result?.withdrawable1, poolToken1);
  const priceRangeLabel = v3SortedTokens
    ? t('liquidity.v3PriceRangeLabel', {
        token0: v3SortedTokens.token0.symbol,
        token1: v3SortedTokens.token1.symbol,
      })
    : t('liquidity.v3PriceRange');

  const syncV3PriceTick = (side: 'lower' | 'upper', value: string) => {
    if (side === 'lower') setPriceLowerInput(value);
    if (side === 'upper') setPriceUpperInput(value);
    if (!v3SortedTokens || !selectedFeeTier?.tickSpacing || !value.trim()) return;
    try {
      const nextTick = priceToUsableTick({
        priceToken1PerToken0: value,
        token0Decimals: v3SortedTokens.token0.decimals,
        token1Decimals: v3SortedTokens.token1.decimals,
        tickSpacing: selectedFeeTier.tickSpacing,
        direction: side === 'lower' ? 'down' : 'up',
      });
      if (side === 'lower') setTickLowerInput(String(nextTick));
      if (side === 'upper') setTickUpperInput(String(nextTick));
    } catch {
      // 用户输入中间态不打断输入，提交时仍由 tick 校验兜底。
    }
  };

  const submitAddLiquidity = async () => {
    if (!props.wallet || !tokenA || !tokenB || !dexType || !amountA || !amountB) {
      setActionError(t('liquidity.actionMissingInput'));
      return;
    }
    setActionStatus(t('liquidity.submitting'));
    setActionError('');
    setActionHash('');
    try {
      const adapter = await loadLiquidityAdapter(dexType, chainId);
      const tickLower = canBuildClRangeAction ? parseTick(tickLowerInput) : undefined;
      const tickUpper = canBuildClRangeAction ? parseTick(tickUpperInput) : undefined;
      let initialSqrtPriceX96: string | undefined;
      if (v3PoolNeedsInitialization || (v4PoolNeedsInitialization && canBuildV4ClAction)) {
        if (!initialPriceTokens || !initialPriceInput.trim()) {
          setActionStatus('');
          setActionError(t('liquidity.initialPriceRequired'));
          return;
        }
        initialSqrtPriceX96 = encodeInitialSqrtPriceX96(
          initialPriceInput,
          initialPriceTokens.token0,
          initialPriceTokens.token1,
        ).toString();
      }
      const { submitLiquidityTxAndWait, submitLiquidityTxWithApprovals } = await import('../../liquidity/liquidity-transactions');
      if (v4PoolNeedsInitialization) {
        const initTx = await adapter.buildInitializePoolTx?.({
          chainId,
          dexType,
          tokenA,
          tokenB,
          fee: selectedFeeTier?.fee,
          poolKind: selectedFeeTier?.poolKind,
          account: props.wallet.account,
          initialSqrtPriceX96,
          activeId: selectedFeeTier?.poolKind === 'Bin' ? parsePositiveInteger(binInitialActiveIdInput) : undefined,
        });
        if (!initTx) throw new Error(t('liquidity.adapterUnavailable'));
        setActionStatus(t('liquidity.initializingPool'));
        await submitLiquidityTxAndWait(props.wallet, initTx);
        const initializedPool = await adapter.getPool({
          chainId,
          dexType,
          tokenA,
          tokenB,
          fee: selectedFeeTier?.fee,
          poolKind: selectedFeeTier?.poolKind,
        });
        setPoolLookup({ loading: false, result: initializedPool });
        setActionStatus(t('liquidity.submitting'));
      }
      const tx = await adapter.buildAddLiquidityTx({
        chainId,
        dexType,
        tokenA,
        tokenB,
        fee: selectedFeeTier?.fee,
        poolKind: selectedFeeTier?.poolKind,
        tickLower,
        tickUpper,
        account: props.wallet.account,
        amountA,
        amountB,
        slippageBps: 50,
        initialSqrtPriceX96,
        binCountX: canBuildBinAction ? parsePositiveInteger(binCountXInput) : undefined,
        binCountY: canBuildBinAction ? parsePositiveInteger(binCountYInput) : undefined,
        idSlippage: canBuildBinAction ? parsePositiveInteger(binIdSlippageInput) ?? 0 : undefined,
      });
      const approvals: LiquidityApprovalRequest[] = [];
      const permit2 = canBuildV4Action ? selectedConfig?.pancakeInfinity?.permit2 ?? selectedConfig?.permit2 : undefined;
      if (approvalSpender && !isNativeToken(tokenA)) {
        const amount = BigInt(decimalToUnits(amountA, tokenA.decimals));
        approvals.push({ token: tokenA.address, spender: permit2 ?? approvalSpender, amount });
        if (permit2) {
          approvals.push({
            type: 'permit2',
            token: tokenA.address,
            permit2,
            spender: approvalSpender,
            amount,
          });
        }
      }
      if (approvalSpender && !isNativeToken(tokenB)) {
        const amount = BigInt(decimalToUnits(amountB, tokenB.decimals));
        approvals.push({ token: tokenB.address, spender: permit2 ?? approvalSpender, amount });
        if (permit2) {
          approvals.push({
            type: 'permit2',
            token: tokenB.address,
            permit2,
            spender: approvalSpender,
            amount,
          });
        }
      }
      const result = await submitLiquidityTxWithApprovals(props.wallet, tx, approvals);
      setActionHash(result.txHash);
      setActionStatus(t('liquidity.submitted'));
    } catch (error) {
      setActionStatus('');
      setActionError(error instanceof Error ? error.message : t('liquidity.actionFailed'));
    }
  };

  const submitRemoveLiquidity = async () => {
    if (!props.wallet || !tokenA || !tokenB || !dexType) {
      setActionError(t('liquidity.actionMissingInput'));
      return;
    }
    if ((canBuildV3Action || canBuildV4ClAction) && !selectedPositionId) {
      setActionError(t('liquidity.positionIdRequired'));
      return;
    }
    if (canBuildPancakeV4Action && selectedFeeTier?.poolKind === 'Bin' && !positionLookup.result?.binAmounts?.length) {
      setActionError(t('liquidity.binTokenIdsRequired'));
      return;
    }
    setActionStatus(t('liquidity.submitting'));
    setActionError('');
    setActionHash('');
    try {
      const percentBps = toPercentBps(removePercent);
      const adapter = await loadLiquidityAdapter(dexType, chainId);
      const tx = await adapter.buildRemoveLiquidityTx({
        chainId,
        dexType,
        tokenA,
        tokenB,
        fee: selectedFeeTier?.fee,
        poolKind: selectedFeeTier?.poolKind,
        account: props.wallet.account,
        positionId: selectedPositionId || undefined,
        percentBps,
        slippageBps: 50,
        liquidityRaw: canBuildV4Action ? positionLookup.result?.lpBalance : undefined,
        binIds: canBuildBinAction ? positionLookup.result?.binIds : undefined,
        binAmounts: canBuildBinAction ? positionLookup.result?.binAmounts : undefined,
      });
      const { submitLiquidityTxWithApprovals } = await import('../../liquidity/liquidity-transactions');
      const lpBalance = BigInt(positionLookup.result?.lpBalance ?? '0');
      const approvals = selectedConfig?.router && poolLookup.result?.poolAddress
        ? [{ token: poolLookup.result.poolAddress, spender: selectedConfig.router, amount: percentOf(lpBalance, percentBps) }]
        : [];
      const result = await submitLiquidityTxWithApprovals(props.wallet, tx, approvals);
      setActionHash(result.txHash);
      setActionStatus(t('liquidity.submitted'));
    } catch (error) {
      setActionStatus('');
      setActionError(error instanceof Error ? error.message : t('liquidity.actionFailed'));
    }
  };

  const submitCollectFees = async () => {
    if (!props.wallet || !tokenA || !tokenB || !dexType || !selectedPositionId) {
      setActionError(t('liquidity.positionIdRequired'));
      return;
    }
    setActionStatus(t('liquidity.submitting'));
    setActionError('');
    setActionHash('');
    try {
      const adapter = await loadLiquidityAdapter(dexType, chainId);
      const tx = await adapter.buildCollectFeesTx?.({
        chainId,
        dexType,
        tokenA,
        tokenB,
        fee: selectedFeeTier?.fee,
        poolKind: selectedFeeTier?.poolKind,
        account: props.wallet.account,
        positionId: selectedPositionId,
      });
      if (!tx) throw new Error(t('liquidity.adapterUnavailable'));
      const { submitLiquidityTx } = await import('../../liquidity/liquidity-transactions');
      const result = await submitLiquidityTx(props.wallet, tx);
      setActionHash(result);
      setActionStatus(t('liquidity.submitted'));
    } catch (error) {
      setActionStatus('');
      setActionError(error instanceof Error ? error.message : t('liquidity.actionFailed'));
    }
  };

  const submitBurnPosition = async () => {
    if (!props.wallet || !tokenA || !tokenB || !dexType || !selectedPositionId) {
      setActionError(t('liquidity.positionIdRequired'));
      return;
    }
    setActionStatus(t('liquidity.submitting'));
    setActionError('');
    setActionHash('');
    try {
      const adapter = await loadLiquidityAdapter(dexType, chainId);
      const tx = await adapter.buildBurnPositionTx?.({
        chainId,
        dexType,
        tokenA,
        tokenB,
        fee: selectedFeeTier?.fee,
        poolKind: selectedFeeTier?.poolKind,
        account: props.wallet.account,
        positionId: selectedPositionId,
      });
      if (!tx) throw new Error(t('liquidity.adapterUnavailable'));
      const { submitLiquidityTx } = await import('../../liquidity/liquidity-transactions');
      const result = await submitLiquidityTx(props.wallet, tx);
      setActionHash(result);
      setActionStatus(t('liquidity.submitted'));
    } catch (error) {
      setActionStatus('');
      setActionError(error instanceof Error ? error.message : t('liquidity.actionFailed'));
    }
  };

  const selectedToken = selectorSide === 'tokenA' ? tokenA : tokenB;
  const selectToken = (token: Token) => {
    if (selectorSide === 'tokenA') setTokenA(token);
    if (selectorSide === 'tokenB') setTokenB(token);
    setSelectorSide(null);
  };

  const importToken = (token: Token) => {
    const nextCustomTokens = saveCustomToken(token);
    const baseTokens = tokens.filter((item) => !item.imported);
    setTokens(buildTokenRegistry(chainId, baseTokens, nextCustomTokens).tokens);
  };

  return (
    <section class="liquidity-page" aria-label={t('liquidity.title')}>
      <div class="liquidity-panel">
        <div class="liquidity-heading">
          <div>
            <h1>{t('liquidity.title')}</h1>
            <p>{t('liquidity.subtitle')}</p>
          </div>
          <span class="liquidity-chain-pill">{chain.name}</span>
        </div>

        <div class="liquidity-form-grid">
          <label class="liquidity-field">
            <span>{t('liquidity.dexType')}</span>
            <SelectControl
              ariaLabel={t('liquidity.dexType')}
              value={dexType}
              onChange={(value) => setDexType(value as LiquidityDexType)}
              options={dexOptions}
            />
          </label>
          <div class="liquidity-token-placeholder">
            <span>{t('liquidity.tokenPair')}</span>
            <div class="liquidity-token-actions">
              <TokenSelectButton token={tokenA} label={t('liquidity.selectToken')} onClick={() => setSelectorSide('tokenA')} />
              <span class="liquidity-pair-plus" aria-hidden="true" />
              <TokenSelectButton token={tokenB} label={t('liquidity.selectToken')} onClick={() => setSelectorSide('tokenB')} />
            </div>
          </div>
          {feeOptions.length ? (
            <label class="liquidity-field">
              <span>{t('liquidity.feeTier')}</span>
              <SelectControl
                ariaLabel={t('liquidity.feeTier')}
                value={feeTier}
                onChange={setFeeTier}
                options={feeOptions}
              />
            </label>
          ) : null}
        </div>

        <div class="liquidity-result-card">
          {selectedConfig ? (
            <>
              <span class="detail-label">{t('liquidity.currentDex')}</span>
              <strong>{selectedConfig.label}</strong>
              {poolLookup.loading ? (
                <p class="liquidity-status-line">
                  <LoadingInline label={t('liquidity.checkingPair')} />
                  <span>{t('liquidity.checkingPair')}</span>
                </p>
              ) : poolLookup.error ? (
                <p>{poolLookup.error}</p>
              ) : poolLookup.result?.status === 'exists' && poolIdentifier ? (
                <>
                  <p>
                    {t('liquidity.pairExists')}：{compactAddress(poolIdentifier)}
                  </p>
                  <div class="liquidity-position-summary">
                    <span>
                      <span>{t('liquidity.poolAddress')}</span>
                      <strong>{compactAddress(poolIdentifier)}</strong>
                    </span>
                    {poolReserve0 ? (
                      <span>
                        <span>{t('liquidity.reserveA')}</span>
                        <strong>{poolReserve0}</strong>
                      </span>
                    ) : null}
                    {poolReserve1 ? (
                      <span>
                        <span>{t('liquidity.reserveB')}</span>
                        <strong>{poolReserve1}</strong>
                      </span>
                    ) : null}
                    {poolLiquidity ? (
                      <span>
                        <span>{t('liquidity.poolLiquidity')}</span>
                        <strong>{poolLiquidity}</strong>
                      </span>
                    ) : null}
                  </div>
                  {props.wallet ? (
                    <div class="liquidity-position-summary">
                      {positionLookup.loading ? (
                        <p class="liquidity-status-line">
                          <LoadingInline label={t('liquidity.checkingPosition')} />
                          <span>{t('liquidity.checkingPosition')}</span>
                        </p>
                      ) : positionLookup.error ? (
                        <p>{positionLookup.error}</p>
                      ) : positionLookup.result?.hasPosition ? (
                        <>
                          <span>
                            <span>{t('liquidity.lpBalance')}</span>
                            <strong>{formattedLpBalance ?? '--'}</strong>
                          </span>
                          <span>
                            <span>{t('liquidity.poolShare')}</span>
                            <strong>{formattedShare ?? '0'}%</strong>
                          </span>
                          {withdrawable0 ? (
                            <span>
                              <span>{t('liquidity.withdrawableA')}</span>
                              <strong>{withdrawable0}</strong>
                            </span>
                          ) : null}
                          {withdrawable1 ? (
                            <span>
                              <span>{t('liquidity.withdrawableB')}</span>
                              <strong>{withdrawable1}</strong>
                            </span>
                          ) : null}
                        </>
                      ) : (
                        <p>{t('liquidity.noPosition')}</p>
                      )}
                    </div>
                  ) : (
                    <p>{t('liquidity.connectWalletForPosition')}</p>
                  )}
                </>
              ) : poolLookup.result?.status === 'missing' ? (
                <>
                  <p>{t('liquidity.pairMissing')}</p>
                  <p>
                    {canBuildV2Action
                      ? t('liquidity.createPairByAdding')
                      : canBuildV4Action
                        ? t('liquidity.v4PoolInitializationUnavailable')
                        : t('liquidity.v3PoolInitializationUnavailable')}
                  </p>
                </>
              ) : (
                <p>{selectedConfig.enabled ? t('liquidity.waitingForPair') : selectedConfig.disabledReason}</p>
              )}
            </>
          ) : (
            <p>{t('liquidity.noDexConfig')}</p>
          )}
        </div>
        {tokenA && tokenB ? (
          <div class="liquidity-action-card">
            {canAddLiquidity ? (
              <>
                <div class="liquidity-action-section">
                  <strong>{t('liquidity.addLiquidity')}</strong>
                  {canBuildClRangeAction || canBuildBinAction ? (
                    <>
                      {initialPriceTokens ? (
                        <label class="liquidity-percent-field">
                          <span>
                            {t('liquidity.initialPrice', {
                              token0: initialPriceTokens.token0.symbol,
                              token1: initialPriceTokens.token1.symbol,
                            })}
                          </span>
                          <input
                            value={initialPriceInput}
                            inputMode="decimal"
                            onInput={(event) => setInitialPriceInput(event.currentTarget.value)}
                          />
                        </label>
                      ) : null}
                      {canBuildClRangeAction ? (
                        <>
                          <p class="liquidity-action-hint">
                            {canBuildV4ClAction ? t('liquidity.v4ClTickRangeHint') : t('liquidity.v3TickRangeHint')}
                          </p>
                          {canBuildV3Action ? (
                            <div class="liquidity-action-grid">
                              <label>
                                <span>{priceRangeLabel}</span>
                                <input
                                  value={priceLowerInput}
                                  inputMode="decimal"
                                  placeholder={t('liquidity.priceLower')}
                                  onInput={(event) => syncV3PriceTick('lower', event.currentTarget.value)}
                                />
                              </label>
                              <label>
                                <span>{t('liquidity.priceUpper')}</span>
                                <input
                                  value={priceUpperInput}
                                  inputMode="decimal"
                                  placeholder={t('liquidity.priceUpper')}
                                  onInput={(event) => syncV3PriceTick('upper', event.currentTarget.value)}
                                />
                              </label>
                            </div>
                          ) : null}
                          <div class="liquidity-action-grid">
                            <label>
                              <span>{t('liquidity.tickLower')}</span>
                              <input
                                value={tickLowerInput}
                                inputMode="numeric"
                                onInput={(event) => {
                                  setPriceLowerInput('');
                                  setTickLowerInput(event.currentTarget.value);
                                }}
                              />
                            </label>
                            <label>
                              <span>{t('liquidity.tickUpper')}</span>
                              <input
                                value={tickUpperInput}
                                inputMode="numeric"
                                onInput={(event) => {
                                  setPriceUpperInput('');
                                  setTickUpperInput(event.currentTarget.value);
                                }}
                              />
                            </label>
                          </div>
                        </>
                      ) : null}
                      {canBuildBinAction ? (
                        <>
                          <p class="liquidity-action-hint">{t('liquidity.v4BinRangeHint')}</p>
                          <div class="liquidity-action-grid">
                            <label>
                              <span>{t('liquidity.binCountX')}</span>
                              <input value={binCountXInput} inputMode="numeric" onInput={(event) => setBinCountXInput(event.currentTarget.value)} />
                            </label>
                            <label>
                              <span>{t('liquidity.binCountY')}</span>
                              <input value={binCountYInput} inputMode="numeric" onInput={(event) => setBinCountYInput(event.currentTarget.value)} />
                            </label>
                          </div>
                          {v4PoolNeedsInitialization ? (
                            <label class="liquidity-percent-field">
                              <span>{t('liquidity.binInitialActiveId')}</span>
                              <input
                                value={binInitialActiveIdInput}
                                inputMode="numeric"
                                onInput={(event) => setBinInitialActiveIdInput(event.currentTarget.value)}
                              />
                            </label>
                          ) : null}
                          <label class="liquidity-percent-field">
                            <span>{t('liquidity.binIdSlippage')}</span>
                            <input value={binIdSlippageInput} inputMode="numeric" onInput={(event) => setBinIdSlippageInput(event.currentTarget.value)} />
                          </label>
                        </>
                      ) : null}
                    </>
                  ) : null}
                  <div class="liquidity-action-grid">
                    <label>
                      <span>{tokenA.symbol}</span>
                      <input value={amountA} inputMode="decimal" onInput={(event) => setAmountA(event.currentTarget.value)} />
                    </label>
                    <label>
                      <span>{tokenB.symbol}</span>
                      <input value={amountB} inputMode="decimal" onInput={(event) => setAmountB(event.currentTarget.value)} />
                    </label>
                  </div>
                  <button class="button primary" type="button" disabled={!props.wallet} onClick={() => void submitAddLiquidity()}>
                    {props.wallet ? t('liquidity.addLiquidity') : t('swap.submitConnectWallet')}
                  </button>
                </div>
                {poolLookup.result?.status === 'exists' && canManageLiquidity ? (
                  <div class="liquidity-action-section">
                    <strong>{t('liquidity.removeLiquidity')}</strong>
                    {canBuildV4ClAction ? (
                      <>
                        <label class="liquidity-percent-field">
                          <span>{t('liquidity.positionId')}</span>
                          <input
                            value={selectedPositionId}
                            inputMode="text"
                            placeholder={t('liquidity.positionId')}
                            onInput={(event) => setSelectedPositionId(event.currentTarget.value)}
                          />
                        </label>
                        <p class="liquidity-action-hint">{t('liquidity.v4ClPositionIdHint')}</p>
                      </>
                    ) : canBuildBinAction ? (
                      <>
                        <label class="liquidity-percent-field">
                          <span>{t('liquidity.binTokenIds')}</span>
                          <input
                            value={binTokenIdsInput}
                            inputMode="numeric"
                            placeholder="8388607,8388608"
                            onInput={(event) => setBinTokenIdsInput(event.currentTarget.value)}
                          />
                        </label>
                        <p class="liquidity-action-hint">{t('liquidity.binTokenIdsHint')}</p>
                      </>
                    ) : canBuildV3Action && positionLookup.result?.positionIds?.length ? (
                      <label class="liquidity-percent-field">
                        <span>{t('liquidity.position')}</span>
                        <SelectControl
                          ariaLabel={t('liquidity.position')}
                          value={selectedPositionId}
                          onChange={setSelectedPositionId}
                          options={positionLookup.result.positionIds.map((id) => ({
                            value: id,
                            label: `#${id}`,
                          }))}
                        />
                      </label>
                    ) : null}
                    <label class="liquidity-percent-field">
                      <span>{t('liquidity.removePercent')}</span>
                      <input
                        value={removePercent}
                        inputMode="decimal"
                        onInput={(event) => setRemovePercent(event.currentTarget.value)}
                      />
                    </label>
                    <button class="button secondary" type="button" disabled={!props.wallet} onClick={() => void submitRemoveLiquidity()}>
                      {props.wallet ? t('liquidity.removeLiquidity') : t('swap.submitConnectWallet')}
                    </button>
                    {canBuildV3Action || canBuildV4ClAction ? (
                      <button class="button secondary" type="button" disabled={!props.wallet} onClick={() => void submitCollectFees()}>
                        {props.wallet ? t('liquidity.collectFees') : t('swap.submitConnectWallet')}
                      </button>
                    ) : null}
                    {canBuildV3Action || canBurnEmptyV4ClPosition ? (
                      <button class="button secondary" type="button" disabled={!props.wallet} onClick={() => void submitBurnPosition()}>
                        {props.wallet ? t('liquidity.burnPosition') : t('swap.submitConnectWallet')}
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </>
            ) : poolChecking ? (
              <p>{t('liquidity.checkingPair')}</p>
            ) : v4PoolNeedsInitialization ? (
              <p>{t('liquidity.v4PoolInitializationUnavailable')}</p>
            ) : v3PoolNeedsInitialization ? (
              <p>{t('liquidity.v3PoolInitializationUnavailable')}</p>
            ) : (
              <p>{t('liquidity.adapterUnavailable')}</p>
            )}
            {actionStatus ? <p class="liquidity-action-status">{actionStatus}</p> : null}
            {actionHash ? <p class="liquidity-action-status">{compactAddress(actionHash)}</p> : null}
            {actionError ? <p class="liquidity-action-error">{actionError}</p> : null}
          </div>
        ) : null}
      </div>
      {TokenSelector && selectorSide ? (
        <TokenSelector
          title={selectorSide === 'tokenA' ? t('liquidity.selectTokenA') : t('liquidity.selectTokenB')}
          chainId={chainId}
          selectedToken={selectedToken}
          tokens={tokens}
          open={Boolean(selectorSide)}
          onClose={() => setSelectorSide(null)}
          onSelect={selectToken}
          onImportToken={importToken}
          onManage={() => setSelectorSide(null)}
        />
      ) : null}
    </section>
  );
}
