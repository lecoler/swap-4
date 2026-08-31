import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { TradeRecord } from '../../../domains/history/trade-history';
import { BrandLoader } from '../../../../../shared/components/BrandLoader';
import { SelectControl } from '../../../../../shared/components/SelectControl';
import { formatDisplayNumber } from '../../../../../shared/format/number';
import { useTokenPricePolling } from '../../../hooks/useTokenPricePolling';
import { getLoadedEvmCoreProfile } from '../../../config/chain-feature-profiles';
import { deriveChainRefreshIntervalMs } from '../../../config/chains';
import { t } from '../../../../../shared/i18n';
import { isAmountGreaterThanBalance } from '../amount-guard';
import { getFullRangeTicks, priceToUsableTick, tickToHumanPrice } from '../math/tick-price';
import {
  V3_RECOMMENDED_RANGE_PERCENT,
  V3_RANGE_PRESET_PERCENTS,
  deriveToken1PerToken0PriceFromUsd,
  deriveV3CurrentTickFromPrice,
  getDefaultV3RangeMode,
  type V3RangeMode,
} from '../v3-simple-add-flow';
import { useLiquidityDexSelection } from '../use-liquidity-dex-selection';
import { useLiquidityPoolLookup } from '../use-liquidity-pool-lookup';
import { useLiquidityPositionLookup } from '../use-liquidity-position-lookup';
import { useLiquidityTokenRegistry } from '../use-liquidity-token-registry';
import { useLiquidityTokenBalances } from '../use-liquidity-token-balances';
import { useLiquiditySubmit } from '../use-liquidity-submit';
import { LiquidityPairSelector } from '../components/LiquidityPairSelector';
import { SettingsIcon } from '../../../../../shared/components/SettingsIcon';
import {
  calculateInitialPrice,
  calculateV2CounterAmount,
  formatPercentTokenAmount,
  formatPoolTradingFee,
  formatRawTokenAmount,
  formatTokenAmount,
  getAddLiquidityButtonState,
  getPoolReserveForToken,
  getPoolToken,
  getLiquidityActionFlags,
  getRemoveLiquidityState,
  isNativeToken,
  isPositiveUnits,
  normalizePercentValue,
  parseTick,
  safeDecimalToUnits,
  toPercentBps,
  trySortV3Tokens,
} from '../liquidity-page-helpers';
import { calculateUsdValuation, type ValuationResult } from '../../../domains/market/usd-valuation';
import { HandlerTokenPriceClient } from '../../../domains/handler/handler-token-price-client';
import type { Token } from '../../../domains/routefi/types';
import { percentDecimalAmount, trimDecimal, unitsToDecimal } from '../../../../../shared/amount';
import { clampSlippageBps, getStoredSlippageBps, HIGH_RISK_SLIPPAGE_BPS, storeSlippageBps } from '../../../../../shared/settings/slippage';
import type { ThemeMode } from '../../../../../shared/theme/theme';
import { useLazyComponent } from '../../../../../shared/hooks/useLazyComponent';
import type { LiquidityDexType } from '../types';
import type { WalletState } from '../../../domains/wallet/wallet-types';
import { formatEvmTokenBalance } from '../../../domains/wallet/format-token-balance';
import { useGasSpeedSettings } from '../../../domains/wallet/use-gas-speed-settings';
import { useBatchSettings } from '../../../domains/wallet/use-batch-settings';
import {
  readSwapApprovalMode,
  writeSwapApprovalMode,
  type SwapApprovalMode,
} from '../../../domains/wallet/swap-approval-mode';
import { useWalletWatchAsset } from '../../../domains/wallet/use-wallet-watch-asset';
import { useLiquidityFormState, type LiquidityTokenSide } from './use-liquidity-form-state';
import { useLiquidityV3RangeState } from './use-liquidity-v3-range-state';
import {
  useLiquidityActionHandlers,
  type PendingAddLiquidityApproval,
} from './use-liquidity-action-handlers';
import '../liquidity.css';

interface LiquidityPageProps {
  chainId: number;
  wallet?: WalletState;
  themeMode?: ThemeMode;
  onThemeChange?: (mode: ThemeMode) => void;
  onChainActionRecorded?: (record: TradeRecord) => void;
  onBlockingModalChange?: (open: boolean) => void;
}

type LiquidityTab = 'manage' | 'add';

const handlerPriceClient = new HandlerTokenPriceClient();
const loadTokenSelector = () =>
  import('../../../components/TokenSelectorWithBalances').then((module) => module.TokenSelectorWithBalances);
const loadSwapSettingsDialog = () => import('../../../components/SwapSettingsDialog').then((module) => module.SwapSettingsDialog);
const loadApprovalManagementDialog = () => import('../../approval-management/ApprovalManagementDialog')
  .then((module) => module.ApprovalManagementDialog);
// 添加面板包含 V3 区间与金额联动逻辑，进入添加 tab 后再加载，避免拖慢流动性页首屏。
const loadAddLiquidityPanel = () => import('../components/AddLiquidityPanel').then((module) => module.AddLiquidityPanel);
const loadManageLiquidityPanel = () =>
  import('../components/ManageLiquidityPanel').then((module) => module.ManageLiquidityPanel);
const loadRemoveLiquidityCard = () =>
  import('../components/RemoveLiquidityCard').then((module) => module.RemoveLiquidityCard);

function formatRangePriceInput(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '';
  const text =
    value >= 1
      ? value.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 10 })
      : value.toPrecision(8);
  return trimDecimal(text.includes('e') ? value.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 12 }) : text, 10);
}

function parsePositivePriceInput(value: string): number | undefined {
  const parsed = Number(value.trim());
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function formatInvertedPriceInput(value: string): string {
  const parsed = parsePositivePriceInput(value);
  if (!parsed) return '';
  const inverted = 1 / parsed;
  const roundedInteger = Math.round(inverted);
  // 汇率分母切换常见于 600 <-> 0.0016666667 这类价格，接近整数时收敛展示，避免浮点尾差扰动输入框。
  if (roundedInteger > 0 && Math.abs(inverted - roundedInteger) / roundedInteger < 0.0000001) return String(roundedInteger);
  return formatRangePriceInput(inverted);
}

function parseV3RangePercentInput(value: string): number | undefined {
  const parsed = Number(value.trim());
  // 自定义快捷范围按产品要求限制在 (0, 100]，超出范围不参与推荐区间计算。
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 100) return undefined;
  return parsed;
}

function normalizePriceToken(token: Token | undefined, wrappedNative: `0x${string}` | undefined): Token | undefined {
  if (!token || !isNativeToken(token) || !wrappedNative) return token;
  return { ...token, address: wrappedNative };
}

function priceForToken(prices: Record<string, number>, token: Token | undefined, wrappedNative?: `0x${string}`): number | undefined {
  if (!token) return undefined;
  const direct = prices[token.address.toLowerCase()];
  if (direct !== undefined) return direct;
  if (isNativeToken(token) && wrappedNative) return prices[wrappedNative.toLowerCase()];
  return undefined;
}

function addNativePriceAliases(
  prices: Record<string, number>,
  tokens: Array<Token | undefined>,
  wrappedNative?: `0x${string}`,
): Record<string, number> {
  if (!wrappedNative) return prices;
  const next = { ...prices };
  for (const token of tokens) {
    if (!token || !isNativeToken(token)) continue;
    const wrappedPrice = prices[wrappedNative.toLowerCase()];
    if (wrappedPrice !== undefined) next[token.address.toLowerCase()] = wrappedPrice;
  }
  return next;
}

function formatAutoAmountInput(value: number, decimals: number): string {
  if (!Number.isFinite(value) || value <= 0) return '';
  const maxDigits = Math.min(10, Math.max(0, decimals));
  const text =
    value >= 1
      ? value.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: maxDigits })
      : value.toPrecision(Math.min(10, Math.max(4, maxDigits)));
  return trimDecimal(text.includes('e') ? value.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: maxDigits }) : text, maxDigits);
}

export function LiquidityPage(props: LiquidityPageProps) {
  const { chainId } = props;
  const walletWatchAsset = useWalletWatchAsset({ chainId, wallet: props.wallet });
  const {
    dexType,
    setDexType,
    feeTier,
    setFeeTier,
    selectedConfig,
    dexOptions,
    feeOptions,
    selectedDexOption,
    selectedFeeTier,
  } = useLiquidityDexSelection(chainId);
  const { tokens, importToken } = useLiquidityTokenRegistry(chainId);
  const {
    tokenA,
    tokenB,
    setTokenA,
    setTokenB,
    selectorSide,
    setSelectorSide,
    amountA,
    amountB,
    setAmountA,
    setAmountB,
    liquidityEditedSide,
    setLiquidityEditedSide,
    removePercent,
    setRemovePercent,
    selectedPositionId,
    setSelectedPositionId,
    selectedToken,
    selectToken,
  } = useLiquidityFormState();
  const [amountAInputIssue, setAmountAInputIssue] = useState(false);
  const [amountBInputIssue, setAmountBInputIssue] = useState(false);
  const hasAmountInputIssue = amountAInputIssue || amountBInputIssue;
  const { tokenABalance, tokenBBalance, reloadBalances } = useLiquidityTokenBalances({
    wallet: props.wallet,
    tokenA,
    tokenB,
  });
  const [prices, setPrices] = useState<Record<string, number>>({});
  const {
    v3AddMode,
    setV3AddMode,
    tickLowerInput,
    setTickLowerInput,
    tickUpperInput,
    setTickUpperInput,
    priceLowerInput,
    setPriceLowerInput,
    priceUpperInput,
    setPriceUpperInput,
    initialPriceInput,
    setInitialPriceInput,
    v3InitialPriceInverted,
    setV3InitialPriceInverted,
    v3AutoBudgetInput,
    setV3AutoBudgetInput,
    v3RangeMode,
    setV3RangeMode,
    v3RecommendedRangePercent,
    setV3RecommendedRangePercent,
    v3CustomRangePercentInput,
    setV3CustomRangePercentInput,
    v3AmountCalculationRequest,
  } = useLiquidityV3RangeState();
  const [queryKey, setQueryKey] = useState('');
  const [activeTab, setActiveTab] = useState<LiquidityTab>('manage');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [approvalManagementOpen, setApprovalManagementOpen] = useState(false);
  const blockingModalOpen = selectorSide !== null || settingsOpen || approvalManagementOpen;
  const [slippageBps, setSlippageBps] = useState(() => getStoredSlippageBps());
  const [approvalMode, setApprovalMode] = useState<SwapApprovalMode>(() => readSwapApprovalMode());
  const slippageText = `${Number((slippageBps / 100).toFixed(2))}%`;
  const [pendingAddLiquidityApproval, setPendingAddLiquidityApproval] = useState<PendingAddLiquidityApproval>();
  const {
    actionError,
    liquiditySubmitting,
    setActionError,
    resetAction,
    runLiquiditySubmit,
  } = useLiquiditySubmit({
    labels: {
      submitting: t('Submitting transaction'),
      approvingTokens: t('Approving tokens'),
      initializingPool: t('Preparing liquidity add'),
      burningEmptyPosition: t('Burning empty position'),
      submitted: t('Transaction submitted'),
      actionFailed: t('Transaction failed'),
    },
    formatError: (error, fallback) => import('../liquidity-onchain-error')
      .then((module) => module.formatLiquidityOnChainError(error, fallback)),
  });
  const TokenSelector = useLazyComponent(selectorSide !== null, loadTokenSelector);
  const SwapSettingsDialog = useLazyComponent(settingsOpen, loadSwapSettingsDialog);
  const ApprovalManagementDialog = useLazyComponent(approvalManagementOpen, loadApprovalManagementDialog);
  const AddLiquidityPanel = useLazyComponent(activeTab === 'add', loadAddLiquidityPanel);
  const ManageLiquidityPanel = useLazyComponent(activeTab === 'manage', loadManageLiquidityPanel);
  const gasSettings = useGasSpeedSettings({ chainId, wallet: props.wallet });
  const batchSettings = useBatchSettings({ wallet: props.wallet });

  useEffect(() => {
    props.onBlockingModalChange?.(blockingModalOpen);
  }, [blockingModalOpen, props.onBlockingModalChange]);

  useEffect(() => () => props.onBlockingModalChange?.(false), [props.onBlockingModalChange]);
  // V3 费率档位直接横向展示，避免下拉隐藏常用费率。
  const showFeeTierButtons = dexType.endsWith('-v3') && feeOptions.length > 0;
  const poolTradingFee = formatPoolTradingFee(selectedConfig?.swapFeeBps);
  const currentQueryKey = `${chainId}:${dexType}:${feeTier}:${tokenA?.address ?? ''}:${tokenB?.address ?? ''}`;
  const nativeMaxRequestRef = useRef(0);
  const nativeMaxContextRef = useRef(currentQueryKey);
  nativeMaxContextRef.current = currentQueryKey;
  const handleAddLiquidityConfirmed = useCallback(() => {
    setQueryKey(currentQueryKey);
    setActiveTab('manage');
  }, [currentQueryKey]);
  const lastAppliedV3DefaultKey = useRef('');
  const { poolLookup, reloadPool, setPoolLookup } = useLiquidityPoolLookup({
    activeTab,
    chainId,
    currentQueryKey,
    dexType,
    queryKey,
    selectedFeeTier,
    tokenA,
    tokenB,
  });
  const shouldLookupV3PositionsOnAdd = Boolean(
    activeTab === 'add' &&
      dexType.endsWith('-v3') &&
      props.wallet &&
      poolLookup.result?.status === 'exists',
  );
  const { positionLookup, reloadPosition } = useLiquidityPositionLookup({
    activeTab,
    chainId,
    currentQueryKey,
    dexType,
    enabled: activeTab === 'manage' || shouldLookupV3PositionsOnAdd,
    feeTier,
    poolAddress: poolLookup.result?.poolAddress,
    poolStatus: poolLookup.result?.status,
    queryKey,
    selectedFeeTier,
    selectedPositionId,
    tokenA,
    tokenB,
    wallet: props.wallet,
  });
  const liquidityPriceTokens = useMemo(
    () => [
      normalizePriceToken(tokenA, selectedConfig?.wrappedNative),
      normalizePriceToken(tokenB, selectedConfig?.wrappedNative),
    ],
    [selectedConfig?.wrappedNative, tokenA, tokenB],
  );
  const liquidityPrices = useMemo(
    () => addNativePriceAliases(prices, [tokenA, tokenB], selectedConfig?.wrappedNative),
    [prices, selectedConfig?.wrappedNative, tokenA, tokenB],
  );
  const liquidityValuation: ValuationResult | undefined = useMemo(() => {
    if (!tokenA || !tokenB) return undefined;
    return calculateUsdValuation({
      tokenIn: tokenA,
      tokenOut: tokenB,
      amountInUnits: safeDecimalToUnits(amountA, tokenA.decimals),
      amountOutUnits: safeDecimalToUnits(amountB, tokenB.decimals),
      prices: liquidityPrices,
    });
  }, [amountA, amountB, liquidityPrices, tokenA, tokenB]);
  const expectedBlockTimeMs = getLoadedEvmCoreProfile(chainId)?.expectedBlockTimeMs;
  const liquidityPricePollIntervalMs = expectedBlockTimeMs
    ? deriveChainRefreshIntervalMs(expectedBlockTimeMs)
    : 5_000;

  useTokenPricePolling({
    enabled: activeTab === 'add' && Boolean(tokenA || tokenB),
    client: handlerPriceClient,
    chainId,
    tokens: liquidityPriceTokens,
    intervalMs: liquidityPricePollIntervalMs,
    onPrices: setPrices,
  });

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
    setV3InitialPriceInverted(false);
    setTickLowerInput('');
    setTickUpperInput('');
    setPriceLowerInput('');
    setPriceUpperInput('');
    setV3AutoBudgetInput('');
    setV3RangeMode('full');
    setV3RecommendedRangePercent(V3_RECOMMENDED_RANGE_PERCENT);
    setV3CustomRangePercentInput('');
    setSelectedPositionId('');
    setV3AddMode('mint');
    setRemovePercent('100');
    setAmountA('');
    setAmountB('');
    setLiquidityEditedSide(undefined);
    v3AmountCalculationRequest.current += 1;
    resetAction();
    setPendingAddLiquidityApproval(undefined);
    setQueryKey('');
  }, [chainId, dexType, feeTier, resetAction, tokenA, tokenB]);

  useEffect(() => {
    setPendingAddLiquidityApproval(undefined);
  }, [
    amountA,
    amountB,
    approvalMode,
    initialPriceInput,
    props.wallet?.account,
    props.wallet?.chainId,
    slippageBps,
    tickLowerInput,
    tickUpperInput,
    v3AutoBudgetInput,
  ]);

  useEffect(() => {
    setPendingAddLiquidityApproval(undefined);
    resetAction();
  }, [resetAction, selectedPositionId, v3AddMode]);

  useEffect(() => {
    setTokenA(undefined);
    setTokenB(undefined);
  }, [chainId]);

  useEffect(() => {
    const positionIds = positionLookup.result?.positionIds ?? [];
    if (!positionIds.length) {
      setSelectedPositionId('');
      return;
    }
    if (!selectedPositionId || !positionIds.includes(selectedPositionId)) {
      setSelectedPositionId(positionIds[0]);
    }
  }, [positionLookup.result?.positionIds, selectedPositionId]);

  useEffect(() => {
    if (v3AddMode !== 'increase' || !positionLookup.result) return;
    if (!(positionLookup.result.positionIds ?? []).length) setV3AddMode('mint');
  }, [positionLookup.result, v3AddMode]);

  const formattedLpBalance = positionLookup.result?.lpBalance
    ? formatEvmTokenBalance(unitsToDecimal(positionLookup.result.lpBalance, 18))
    : undefined;
  const formattedShare = positionLookup.result?.shareBps !== undefined
    ? formatDisplayNumber(positionLookup.result.shareBps / 100, 4)
    : undefined;
  const {
    canBuildV2Action,
    canBuildV3Action,
    canBuildClRangeAction,
    canManageLiquidity,
    canAddLiquidity,
    v3PoolNeedsInitialization,
    v2PoolNeedsInitialization,
  } = getLiquidityActionFlags({
    selectedConfig,
    selectedFeeTier,
    dexType,
    tokenA,
    tokenB,
    poolStatus: poolLookup.result?.status,
  });
  const isV3IncreaseMode = Boolean(canBuildV3Action && v3AddMode === 'increase');
  const amountARawForSubmit = tokenA ? safeDecimalToUnits(amountA, tokenA.decimals) : undefined;
  const amountBRawForSubmit = tokenB ? safeDecimalToUnits(amountB, tokenB.decimals) : undefined;
  const hasLiquidityAmounts = Boolean(amountA.trim() && amountB.trim());
  const hasValidLiquidityAmounts = !hasAmountInputIssue
    && isPositiveUnits(amountARawForSubmit)
    && isPositiveUnits(amountBRawForSubmit);
  const hasInsufficientLiquidityBalance =
    hasValidLiquidityAmounts &&
    (isAmountGreaterThanBalance(amountA, tokenABalance, tokenA?.decimals) || isAmountGreaterThanBalance(amountB, tokenBBalance, tokenB?.decimals));
  const missingInitialPrice = Boolean(v3AddMode !== 'increase' && v3PoolNeedsInitialization && !initialPriceInput.trim());
  const derivedAddLiquidityButtonState = getAddLiquidityButtonState({
    tokenA,
    tokenB,
    dexType,
    hasLiquidityAmounts,
    hasValidLiquidityAmounts,
    hasWallet: Boolean(props.wallet),
    hasInsufficientLiquidityBalance,
    isPoolLoading: poolLookup.loading,
    canAddLiquidity,
    missingInitialPrice,
    poolStatus: poolLookup.result?.status,
    v3AddMode,
    selectedPositionId,
    positionRequiredLabel: t('No existing V3 position is available for this wallet.'),
    labels: {
      selectToken: t('Select tokens'),
      inputAmount: t('Enter liquidity amount'),
      invalidAmount: t('Enter a valid amount'),
      connectWallet: t('Connect wallet'),
      insufficientBalance: t('Insufficient balance'),
      checkingPair: t('Checking pair'),
      unavailable: t('Unavailable'),
      initialPriceRequired: t('Enter the starting price first.'),
      addNewLiquidity: t('Add New Liquidity'),
      addLiquidity: v3AddMode === 'increase' ? t('Add more liquidity') : t('Add Liquidity'),
    },
  });
  const addLiquidityButtonState = hasAmountInputIssue
    ? { disabled: true, label: t('Enter a valid amount') }
    : derivedAddLiquidityButtonState;
  const effectiveAddLiquidityButtonState = !hasAmountInputIssue && pendingAddLiquidityApproval
    ? {
        disabled: false,
        label: pendingAddLiquidityApproval.approvalsConfirmed
          ? t('Confirm Add Liquidity')
          : t('Approve {{symbols}}', { symbols: pendingAddLiquidityApproval.approvalSymbols.join(' / ') }),
      }
    : addLiquidityButtonState;
  const v3SortedTokens = canBuildV3Action ? trySortV3Tokens(tokenA, tokenB, selectedConfig?.wrappedNative) : undefined;
  const initialPriceTokens = v3PoolNeedsInitialization && v3AddMode !== 'increase' ? v3SortedTokens : undefined;
  const useInvertedV3InitialPrice = Boolean(canBuildV3Action && v3AddMode !== 'increase' && v3PoolNeedsInitialization && v3InitialPriceInverted);
  const displayedInitialPriceInput = useInvertedV3InitialPrice ? formatInvertedPriceInput(initialPriceInput) : initialPriceInput;
  const initialPriceToken0Usd = initialPriceTokens ? priceForToken(liquidityPrices, initialPriceTokens.token0, selectedConfig?.wrappedNative) : undefined;
  const initialPriceToken1Usd = initialPriceTokens ? priceForToken(liquidityPrices, initialPriceTokens.token1, selectedConfig?.wrappedNative) : undefined;
  const marketInitialPrice = deriveToken1PerToken0PriceFromUsd({
    token0PriceUsd: initialPriceToken0Usd,
    token1PriceUsd: initialPriceToken1Usd,
  });
  const marketInitialPriceInput = formatRangePriceInput(marketInitialPrice ?? 0);

  const v2InitialPriceAtoB = v2PoolNeedsInitialization ? calculateInitialPrice(amountA, amountB) : undefined;
  const v2InitialPriceBtoA = v2PoolNeedsInitialization ? calculateInitialPrice(amountB, amountA) : undefined;
  const poolToken0 = getPoolToken(poolLookup.result?.token0, tokenA, tokenB, selectedConfig?.wrappedNative);
  const poolToken1 = getPoolToken(poolLookup.result?.token1, tokenA, tokenB, selectedConfig?.wrappedNative);
  const tokenAReserve = getPoolReserveForToken(poolLookup.result, tokenA, selectedConfig?.wrappedNative);
  const tokenBReserve = getPoolReserveForToken(poolLookup.result, tokenB, selectedConfig?.wrappedNative);
  const withdrawable0 = formatTokenAmount(positionLookup.result?.withdrawable0, poolToken0);
  const withdrawable1 = formatTokenAmount(positionLookup.result?.withdrawable1, poolToken1);
  const selectedV3Position = canBuildV3Action ? positionLookup.result?.selectedPosition : undefined;
  const selectedV3PositionFeeLabel = selectedV3Position
    ? feeOptions.find((option) => option.value === selectedV3Position.fee.toString())?.label ?? `${selectedV3Position.fee / 10000}%`
    : undefined;
  // V3 适配器的 reserve0/reserve1 在仓位结果中表示 tokensOwed，可作为当前可领取收益展示；其他协议不复用该字段。
  const claimableYield0 = canBuildV3Action ? formatRawTokenAmount(positionLookup.result?.reserve0, poolToken0) : undefined;
  const claimableYield1 = canBuildV3Action ? formatRawTokenAmount(positionLookup.result?.reserve1, poolToken1) : undefined;
  const hasV3ClaimableYield = isPositiveUnits(positionLookup.result?.reserve0) || isPositiveUnits(positionLookup.result?.reserve1);
  const priceRangeLabel = v3SortedTokens
    ? t('Price Range', {
        token0: v3SortedTokens.token0.symbol,
        token1: v3SortedTokens.token1.symbol,
      })
    : t('Price Range');
  const v3Token0PriceUsd = v3SortedTokens ? priceForToken(liquidityPrices, v3SortedTokens.token0, selectedConfig?.wrappedNative) : undefined;
  const v3Token1PriceUsd = v3SortedTokens ? priceForToken(liquidityPrices, v3SortedTokens.token1, selectedConfig?.wrappedNative) : undefined;
  const v3MarketPrice = deriveToken1PerToken0PriceFromUsd({
    token0PriceUsd: v3Token0PriceUsd,
    token1PriceUsd: v3Token1PriceUsd,
  });
  const v3InitialPriceForRange = v3PoolNeedsInitialization ? parsePositivePriceInput(initialPriceInput) : undefined;
  const v3PoolCurrentPrice =
    canBuildV3Action && v3SortedTokens && typeof poolLookup.result?.currentTick === 'number'
      ? tickToHumanPrice({
          tick: poolLookup.result.currentTick,
          token0Decimals: v3SortedTokens.token0.decimals,
          token1Decimals: v3SortedTokens.token1.decimals,
        })
      : undefined;
  const canUseV3MarketFallbackPrice = canBuildV3Action && poolLookup.result?.status === 'exists';
  const v3RangeCurrentPrice = v3PoolNeedsInitialization
    ? v3InitialPriceForRange
    : v3PoolCurrentPrice ?? (canUseV3MarketFallbackPrice ? v3MarketPrice : undefined);
  const v3RangeControlsDisabled = Boolean(v3PoolNeedsInitialization && !v3InitialPriceForRange);
  const v3RangeCurrentTick =
    canBuildV3Action && v3SortedTokens
      ? typeof poolLookup.result?.currentTick === 'number'
        ? poolLookup.result.currentTick
        : deriveV3CurrentTickFromPrice({
            priceToken1PerToken0: v3PoolNeedsInitialization
              ? v3InitialPriceForRange
              : canUseV3MarketFallbackPrice
                ? v3MarketPrice
                : undefined,
            token0Decimals: v3SortedTokens.token0.decimals,
            token1Decimals: v3SortedTokens.token1.decimals,
          })
      : undefined;
  const parsedV3TickLower = canBuildV3Action ? parseTick(tickLowerInput) : undefined;
  const parsedV3TickUpper = canBuildV3Action ? parseTick(tickUpperInput) : undefined;
  // 追加模式的 tick 来自已选仓位 NFT，不能继续使用用户可编辑的价格区间输入。
  const effectiveV3TickLower = v3AddMode === 'increase' ? selectedV3Position?.tickLower : parsedV3TickLower;
  const effectiveV3TickUpper = v3AddMode === 'increase' ? selectedV3Position?.tickUpper : parsedV3TickUpper;
  const canUseV3AutoBudget = Boolean(
    canBuildV3Action &&
      v3SortedTokens &&
      v3RangeCurrentTick !== undefined &&
      effectiveV3TickLower !== undefined &&
      effectiveV3TickUpper !== undefined &&
      v3Token0PriceUsd &&
      v3Token1PriceUsd,
  );
  const canUseV3LinkedTokenAmounts = Boolean(
    canBuildV3Action &&
      v3SortedTokens &&
      v3RangeCurrentTick !== undefined &&
      effectiveV3TickLower !== undefined &&
      effectiveV3TickUpper !== undefined,
  );

  useEffect(() => {
    if (!canBuildV2Action || poolLookup.result?.status !== 'exists' || !tokenA || !tokenB || !liquidityEditedSide) return;
    try {
      if (liquidityEditedSide === 'tokenA') {
        const nextAmountB = calculateV2CounterAmount({
          value: amountA,
          inputToken: tokenA,
          outputToken: tokenB,
          inputReserve: tokenAReserve,
          outputReserve: tokenBReserve,
        });
        if (nextAmountB !== undefined && nextAmountB !== amountB) setAmountB(nextAmountB);
        return;
      }
      const nextAmountA = calculateV2CounterAmount({
        value: amountB,
        inputToken: tokenB,
        outputToken: tokenA,
        inputReserve: tokenBReserve,
        outputReserve: tokenAReserve,
      });
      if (nextAmountA !== undefined && nextAmountA !== amountA) setAmountA(nextAmountA);
    } catch {
      // 输入中间态交给按钮校验展示，不在自动配比阶段打断用户输入。
    }
  }, [
    amountA,
    amountB,
    canBuildV2Action,
    liquidityEditedSide,
    poolLookup.result,
    tokenA,
    tokenAReserve,
    tokenB,
    tokenBReserve,
  ]);
  const removePercentValue = normalizePercentValue(removePercent);
  const removePercentBps = toPercentBps(removePercent);
  const hasValidRemovePercent = removePercentBps > 0;
  const removeReceiveAmount0 = formatPercentTokenAmount(positionLookup.result?.withdrawable0, poolToken0, removePercentBps);
  const removeReceiveAmount1 = formatPercentTokenAmount(positionLookup.result?.withdrawable1, poolToken1, removePercentBps);
  // V3 管理区固定展示预计获得框，避免撤出按钮上方布局跳动。
  const shouldShowRemoveReceiveCard = Boolean(removeReceiveAmount0 || removeReceiveAmount1 || canBuildV3Action);
  const hasExistingPosition = Boolean(positionLookup.result?.hasPosition);
  // 已有仓位结果刷新详情时保留摘要展示，只在首次读取且没有结果时显示整块 loading，避免 V3 二段查询闪烁。
  const isInitialPositionLoading = positionLookup.loading && !positionLookup.result;
  const isRefreshingPosition = positionLookup.loading && Boolean(positionLookup.result);
  const connectedCollectFeesLabel = canBuildV3Action ? t('Collect Yield') : t('Collect Fees');
  const collectFeesLabel = props.wallet ? connectedCollectFeesLabel : t('Connect wallet first');
  const {
    showRemoveLiquidityCard,
    showAddLiquidityShortcut,
    buttonState: removeLiquidityButtonState,
  } = getRemoveLiquidityState({
    tokenA,
    tokenB,
    dexType,
    hasWallet: Boolean(props.wallet),
    isPoolLoading: poolLookup.loading,
    isPositionLoading: positionLookup.loading,
    positionError: positionLookup.error,
    canManageLiquidity,
    canBuildV3Action,
    poolStatus: poolLookup.result?.status,
    hasPosition: hasExistingPosition,
    hasValidRemovePercent,
    selectedPositionId,
    labels: {
      selectToken: t('Select tokens'),
      connectWallet: t('Connect wallet'),
      checkingPair: t('Checking pair'),
      checkingPosition: t('Reading position'),
      unavailable: t('Unavailable'),
      removeNoPosition: t('No removable position'),
      removeInvalidPercent: t('Select remove percent'),
      removeSelectPosition: t('Select position'),
      removeLiquidity: t('Remove Liquidity'),
    },
  });
  const {
    addLiquiditySubmitting,
    removeLiquiditySubmitting,
    collectFeesSubmitting,
    submitAddLiquidity,
    submitRemoveLiquidity,
    submitCollectFees,
  } = useLiquidityActionHandlers({
    approvalMode,
    amountA,
    amountB,
    batchGasSavingEnabled: batchSettings.gasSavingEnabled,
    canBuildClRangeAction,
    canBuildV3Action,
    chainId,
    gasPriceWei: gasSettings.gasPriceWei,
    gasPriceBlocked: gasSettings.gasPriceBlocked,
    refreshDefaultGasPrice: gasSettings.refreshDefaultGasPrice,
    dexType,
    hasInsufficientLiquidityBalance,
    hasV3ClaimableYield,
    initialPriceInput,
    initialPriceTokens,
    liquiditySubmitting,
    onAddLiquidityConfirmed: handleAddLiquidityConfirmed,
    onChainActionRecorded: props.onChainActionRecorded,
    pendingAddLiquidityApproval,
    poolResult: poolLookup.result,
    positionResult: positionLookup.result,
    reloadBalances,
    reloadPool,
    reloadPosition,
    removeLiquidityButtonState,
    removePercent,
    runLiquiditySubmit,
    selectedConfig,
    selectedFeeTier,
    selectedGasSpeed: gasSettings.selectedGasSpeed,
    selectedPositionId,
    setActionError,
    setPendingAddLiquidityApproval,
    slippageBps,
    tickLowerInput,
    tickUpperInput,
    tokenA,
    tokenB,
    v3AddMode,
    v3PoolNeedsInitialization,
    wallet: props.wallet,
  });
  const RemoveLiquidityCard = useLazyComponent(showRemoveLiquidityCard, loadRemoveLiquidityCard);
  const canQueryPair = Boolean(dexType && tokenA && tokenB && tokenA.address.toLowerCase() !== tokenB.address.toLowerCase());
  const hasQueryState = Boolean(activeTab === 'manage' && queryKey && queryKey === currentQueryKey && (poolLookup.loading || poolLookup.result || poolLookup.error));

  const openIncreaseLiquidityForSelectedPosition = () => {
    if (!selectedPositionId && positionLookup.result?.positionIds?.[0]) {
      setSelectedPositionId(positionLookup.result.positionIds[0]);
    }
    setV3AddMode('increase');
    setActiveTab('add');
  };

  const updateLiquidityAmount = (side: LiquidityTokenSide, value: string) => {
    if (canUseV3LinkedTokenAmounts) {
      void applyV3LinkedTokenAmount(side, value);
      return;
    }
    v3AmountCalculationRequest.current += 1;
    setLiquidityEditedSide(side);
    setV3AutoBudgetInput('');
    if (side === 'tokenA') setAmountA(value);
    if (side === 'tokenB') setAmountB(value);
  };

  const queryPair = () => {
    resetAction();
    if (!dexType || !tokenA || !tokenB) {
      setPoolLookup({ loading: false, error: t('Select a DEX type and two tokens first.') });
      return;
    }
    if (tokenA.address.toLowerCase() === tokenB.address.toLowerCase()) {
      setPoolLookup({ loading: false, error: t('Select two different tokens.') });
      return;
    }
    setQueryKey(currentQueryKey);
  };

  const quickLiquidityAmount = async (side: LiquidityTokenSide, percent: number) => {
    const token = side === 'tokenA' ? tokenA : tokenB;
    const balance = side === 'tokenA' ? tokenABalance : tokenBBalance;
    if (!token || !balance || Number(balance) <= 0) return;
    const requestId = nativeMaxRequestRef.current + 1;
    nativeMaxRequestRef.current = requestId;
    if (percent === 100 && isNativeToken(token)) {
      const contextKey = nativeMaxContextRef.current;
      const gasPriceWei = gasSettings.gasPriceWei ?? await gasSettings.refreshDefaultGasPrice().catch(() => undefined);
      if (requestId !== nativeMaxRequestRef.current || contextKey !== nativeMaxContextRef.current) return;
      if (!gasPriceWei) {
        setActionError(t('Gas price is unavailable. Try again.'));
        return;
      }
      const resolved = await import('../native-max-amount')
        .then(({ resolveLiquidityNativeMaxAmount }) => resolveLiquidityNativeMaxAmount({
          balance,
          decimals: token.decimals,
          gasPriceWei,
          mode: canBuildV3Action ? 'v3' : 'v2',
        }))
        .catch(() => undefined);
      if (requestId !== nativeMaxRequestRef.current || contextKey !== nativeMaxContextRef.current) return;
      if (!resolved?.amount) {
        setActionError(t('Insufficient {{symbol}} balance for the value and gas. Try again.', { symbol: token.symbol }));
        return;
      }
      setActionError('');
      updateLiquidityAmount(side, resolved.amount);
      return;
    }
    const nextAmount = percentDecimalAmount(balance, token.decimals, percent);
    updateLiquidityAmount(side, nextAmount);
  };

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

  const applyV3RangeMode = (
    mode: V3RangeMode,
    recommendedRangePercent = v3RecommendedRangePercent,
    source: 'preset' | 'custom' = 'preset',
  ) => {
    setV3RangeMode(mode);
    if (mode === 'recommended') {
      setV3RecommendedRangePercent(recommendedRangePercent);
      if (source === 'preset') setV3CustomRangePercentInput('');
    }
    if (mode === 'manual') return;
    if (!selectedFeeTier?.tickSpacing) return;
    if (mode === 'full' || !v3RangeCurrentPrice) {
      const fullRange = getFullRangeTicks(selectedFeeTier.tickSpacing);
      setPriceLowerInput('');
      setPriceUpperInput('');
      setTickLowerInput(String(fullRange.tickLower));
      setTickUpperInput(String(fullRange.tickUpper));
      return;
    }
    // 快捷比例按钮只影响推荐区间宽度，仍复用价格到 tick 的统一转换。
    const normalizedPercent = parseV3RangePercentInput(String(recommendedRangePercent)) ?? V3_RECOMMENDED_RANGE_PERCENT;
    if (normalizedPercent === 100) {
      const fullRange = getFullRangeTicks(selectedFeeTier.tickSpacing);
      // 100% 的下边界是 0，不能继续走价格到 tick 的正数转换，直接固定到协议最小 tick。
      setPriceLowerInput('0');
      setTickLowerInput(String(fullRange.tickLower));
      syncV3PriceTick('upper', formatRangePriceInput(v3RangeCurrentPrice * 2));
      return;
    }
    const ratio = normalizedPercent / 100;
    syncV3PriceTick('lower', formatRangePriceInput(v3RangeCurrentPrice * (1 - ratio)));
    syncV3PriceTick('upper', formatRangePriceInput(v3RangeCurrentPrice * (1 + ratio)));
  };

  const applyV3CustomRangePercentInput = (value: string) => {
    const parsed = Number(value.trim());
    // 大于 100 的输入即时收敛到上限，0 和负数保留原文等待用户继续编辑。
    const nextValue = Number.isFinite(parsed) && parsed > 100 ? '100' : value;
    setV3CustomRangePercentInput(nextValue);
    const percent = parseV3RangePercentInput(nextValue);
    if (percent === undefined) return;
    applyV3RangeMode('recommended', percent, 'custom');
  };

  const applyInitialPriceInput = (value: string) => {
    if (!useInvertedV3InitialPrice) {
      setInitialPriceInput(value);
      return;
    }
    // 用户切到反向分母时输入的是 1 token1 = ? token0，提交前需要倒回协议固定的 1 token0 = ? token1。
    setInitialPriceInput(formatInvertedPriceInput(value));
  };

  useEffect(() => {
    if (!canBuildV3Action) {
      lastAppliedV3DefaultKey.current = '';
      return;
    }
    if (v3RangeMode === 'manual') return;
    const priceKey = v3PoolNeedsInitialization ? 'initializing' : v3RangeCurrentPrice ?? 'none';
    const nextKey = `${currentQueryKey}:${poolLookup.result?.status ?? 'none'}:${priceKey}`;
    if (nextKey === lastAppliedV3DefaultKey.current) return;
    lastAppliedV3DefaultKey.current = nextKey;
    applyV3RangeMode(
      getDefaultV3RangeMode({
        canBuildV3Action,
        hasCurrentPrice: Boolean(v3RangeCurrentPrice),
        poolNeedsInitialization: v3PoolNeedsInitialization,
      }),
    );
  }, [canBuildV3Action, currentQueryKey, poolLookup.result?.status, selectedFeeTier?.tickSpacing, v3PoolNeedsInitialization, v3RangeCurrentPrice, v3RangeMode, v3RecommendedRangePercent]);

  const applyV3AutoBudget = async (value: string) => {
    setV3AutoBudgetInput(value);
    const requestId = v3AmountCalculationRequest.current + 1;
    v3AmountCalculationRequest.current = requestId;
    if (!canUseV3AutoBudget || !v3SortedTokens || v3RangeCurrentTick === undefined) return;
    const tickLower = effectiveV3TickLower;
    const tickUpper = effectiveV3TickUpper;
    if (tickLower === undefined || tickUpper === undefined || !tokenA || !tokenB) return;
    const { calculateV3AutoAmounts } = await import('../math/v3-auto-amounts');
    if (requestId !== v3AmountCalculationRequest.current) return;
    const result = calculateV3AutoAmounts({
      source: 'budget',
      value,
      tickCurrent: v3RangeCurrentTick,
      tickLower,
      tickUpper,
      token0PriceUsd: v3Token0PriceUsd,
      token1PriceUsd: v3Token1PriceUsd,
      token0Decimals: v3SortedTokens.token0.decimals,
      token1Decimals: v3SortedTokens.token1.decimals,
    });
    if (!result) return;
    const tokenAIsToken0 = v3SortedTokens.token0.address.toLowerCase() === tokenA.address.toLowerCase();
    const nextAmountA = tokenAIsToken0 ? result.amount0 : result.amount1;
    const nextAmountB = tokenAIsToken0 ? result.amount1 : result.amount0;
    // 总预算模式主动接管两个代币数量，避免 V2 单边联动逻辑继续覆盖输入。
    setLiquidityEditedSide(undefined);
    setAmountA(formatAutoAmountInput(nextAmountA, tokenA.decimals));
    setAmountB(formatAutoAmountInput(nextAmountB, tokenB.decimals));
  };

  const applyV3LinkedTokenAmount = async (side: LiquidityTokenSide, value: string) => {
    const requestId = v3AmountCalculationRequest.current + 1;
    v3AmountCalculationRequest.current = requestId;
    setV3AutoBudgetInput('');
    if (side === 'tokenA') setAmountA(value);
    if (side === 'tokenB') setAmountB(value);
    if (!v3SortedTokens || v3RangeCurrentTick === undefined || !tokenA || !tokenB) {
      return;
    }
    const tickLower = effectiveV3TickLower;
    const tickUpper = effectiveV3TickUpper;
    if (tickLower === undefined || tickUpper === undefined) {
      return;
    }
    const tokenAIsToken0 = v3SortedTokens.token0.address.toLowerCase() === tokenA.address.toLowerCase();
    const source = side === 'tokenA' ? (tokenAIsToken0 ? 'token0' : 'token1') : tokenAIsToken0 ? 'token1' : 'token0';
    const { calculateV3AutoAmounts } = await import('../math/v3-auto-amounts');
    if (requestId !== v3AmountCalculationRequest.current) return;
    const result = calculateV3AutoAmounts({
      source,
      value,
      tickCurrent: v3RangeCurrentTick,
      tickLower,
      tickUpper,
      token0PriceUsd: v3Token0PriceUsd,
      token1PriceUsd: v3Token1PriceUsd,
      token0Decimals: v3SortedTokens.token0.decimals,
      token1Decimals: v3SortedTokens.token1.decimals,
    });
    if (!result) {
      return;
    }
    const nextAmountA = tokenAIsToken0 ? result.amount0 : result.amount1;
    const nextAmountB = tokenAIsToken0 ? result.amount1 : result.amount0;
    // 官方式三方联动：总金额、tokenA、tokenB 任一变化，另外两个都按同一份 V3 liquidity 重算。
    setLiquidityEditedSide(undefined);
    setV3AutoBudgetInput(result.totalUsd === undefined ? '' : formatAutoAmountInput(result.totalUsd, 6));
    setAmountA(formatAutoAmountInput(nextAmountA, tokenA.decimals));
    setAmountB(formatAutoAmountInput(nextAmountB, tokenB.decimals));
  };

  function updateSlippageBps(bps: number): void {
    const nextBps = clampSlippageBps(bps);
    setSlippageBps(nextBps);
    storeSlippageBps(nextBps);
  }

  function updateApprovalMode(enabled: boolean): void {
    const nextMode: SwapApprovalMode = enabled ? 'exact' : 'unlimited';
    if (nextMode === approvalMode) return;
    setApprovalMode(nextMode);
    writeSwapApprovalMode(nextMode);
    setPendingAddLiquidityApproval(undefined);
    resetAction();
  }

  return (
    <section class="liquidity-page" aria-label={t('Liquidity')}>
      <div class="liquidity-tabs-row">
        <div class="liquidity-tabs" role="tablist" aria-label={t('Liquidity')}>
          <button
            class={`liquidity-tab${activeTab === 'manage' ? ' active' : ''}`}
            type="button"
            role="tab"
            aria-selected={activeTab === 'manage'}
            onClick={() => setActiveTab('manage')}
          >
            {t('Manage Liquidity')}
          </button>
          <button
            class={`liquidity-tab${activeTab === 'add' ? ' active' : ''}`}
            type="button"
            role="tab"
            aria-selected={activeTab === 'add'}
            onClick={() => setActiveTab('add')}
          >
            {t('Add Liquidity')}
          </button>
        </div>
        <button class="icon-button liquidity-settings-button" type="button" aria-label={t('Settings')} onClick={() => setSettingsOpen(true)}>
          <SettingsIcon />
        </button>
      </div>
      <div class={`liquidity-panel w-panel${activeTab === 'add' && canBuildV3Action ? ' simple-v3-add' : ''}`}>
        <div class="liquidity-heading w-row-between">
          <div>
            <h1>{t('Liquidity')}</h1>
            <p>{t('Choose a DEX type and token pair before checking and managing the pool.')}</p>
          </div>
          <div class="liquidity-heading-dex">
            <SelectControl
              ariaLabel={t('DEX Type')}
              value={dexType}
              onChange={(value) => setDexType(value as LiquidityDexType)}
              options={dexOptions}
            />
          </div>
        </div>

        <div class="liquidity-form-grid w-stack">
          <LiquidityPairSelector
            tokenPairLabel={t('Token Pair')}
            selectTokenLabel={t('Select Token')}
            tokenA={tokenA}
            tokenB={tokenB}
            disabled={isV3IncreaseMode}
            onSelectTokenA={() => setSelectorSide('tokenA')}
            onSelectTokenB={() => setSelectorSide('tokenB')}
          />
          {feeOptions.length ? showFeeTierButtons ? (
            <div class="liquidity-field liquidity-fee-field w-field">
              <span class="w-label">{t('Fee Tier')}</span>
              <div class="liquidity-fee-pills w-cluster" role="group" aria-label={t('Fee Tier')}>
                {feeOptions.map((option) => (
                  <button
                    key={option.value}
                    class={`liquidity-fee-pill${feeTier === option.value ? ' active' : ''}`}
                    type="button"
                    disabled={isV3IncreaseMode}
                    aria-pressed={feeTier === option.value}
                    onClick={() => setFeeTier(option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <label class="liquidity-field w-field">
              <span class="w-label">{t('Fee Tier')}</span>
              <SelectControl
                ariaLabel={t('Fee Tier')}
                value={feeTier}
                onChange={setFeeTier}
                options={feeOptions}
              />
            </label>
          ) : null}
          {poolTradingFee ? (
            <div class="liquidity-field liquidity-fee-field w-field">
              <span class="w-label">{t('Pool trading fee')}</span>
              <strong>{poolTradingFee}</strong>
            </div>
          ) : null}
        </div>

        {activeTab === 'add' && AddLiquidityPanel ? (
          <AddLiquidityPanel
            tokenA={tokenA}
            tokenB={tokenB}
            dexType={dexType}
            poolLoading={poolLookup.loading}
            poolError={poolLookup.error}
            canBuildClRangeAction={canBuildClRangeAction}
            canBuildV3Action={canBuildV3Action}
            initialPriceTokens={initialPriceTokens}
            initialPriceInput={displayedInitialPriceInput}
            initialPriceInverted={useInvertedV3InitialPrice}
            canUseMarketInitialPrice={Boolean(marketInitialPriceInput)}
            priceRangeLabel={priceRangeLabel}
            priceLowerInput={priceLowerInput}
            priceUpperInput={priceUpperInput}
            v3RangeCurrentPrice={v3RangeCurrentPrice}
            v3RangeCurrentPriceLabel={v3PoolNeedsInitialization ? t('Initial Price') : undefined}
            v3RangeMode={v3RangeMode}
            v3RecommendedRangePercent={v3RecommendedRangePercent}
            v3RecommendedRangePercents={V3_RANGE_PRESET_PERCENTS}
            v3CustomRangePercentInput={v3CustomRangePercentInput}
            v3RecommendedDisabled={!v3RangeCurrentPrice}
            v3RangeControlsDisabled={v3RangeControlsDisabled}
            v3AddMode={v3AddMode}
            v3PositionIds={positionLookup.result?.positionIds}
            selectedPositionId={selectedPositionId}
            v3IncreasePositionSummary={{
              feeLabel: selectedV3PositionFeeLabel,
              tickLower: selectedV3Position?.tickLower,
              tickUpper: selectedV3Position?.tickUpper,
            }}
            autoBudgetInput={v3AutoBudgetInput}
            canUseAutoBudget={canUseV3AutoBudget}
            autoBudgetDisabledReason={canBuildV3Action && !canUseV3AutoBudget ? t('No reliable price is available for automatic splitting.') : undefined}
            tickLowerInput={tickLowerInput}
            tickUpperInput={tickUpperInput}
            amountA={amountA}
            amountB={amountB}
            tokenABalance={tokenABalance}
            tokenBBalance={tokenBBalance}
            tokenABalanceAction={walletWatchAsset.actionFor(tokenA)}
            tokenBBalanceAction={walletWatchAsset.actionFor(tokenB)}
            amountAUsd={liquidityValuation?.amountInUsd}
            amountBUsd={liquidityValuation?.amountOutUsd}
            v2InitialPriceAtoB={v2InitialPriceAtoB}
            v2InitialPriceBtoA={v2InitialPriceBtoA}
            tokenSelectionDisabled={isV3IncreaseMode}
            buttonState={effectiveAddLiquidityButtonState}
            liquiditySubmitting={addLiquiditySubmitting}
            actionError={actionError}
            slippageText={slippageText}
            slippageHighRisk={slippageBps > HIGH_RISK_SLIPPAGE_BPS}
            onAmountA={(value) => updateLiquidityAmount('tokenA', value)}
            onAmountB={(value) => updateLiquidityAmount('tokenB', value)}
            onAmountAInputIssue={setAmountAInputIssue}
            onAmountBInputIssue={setAmountBInputIssue}
            onSelectTokenA={() => setSelectorSide('tokenA')}
            onSelectTokenB={() => setSelectorSide('tokenB')}
            onQuickTokenA={(percent) => quickLiquidityAmount('tokenA', percent)}
            onQuickTokenB={(percent) => quickLiquidityAmount('tokenB', percent)}
            onInitialPriceInput={applyInitialPriceInput}
            onInitialPriceDirectionToggle={() => setV3InitialPriceInverted((value) => !value)}
            onUseMarketInitialPrice={() => {
              if (marketInitialPriceInput) setInitialPriceInput(marketInitialPriceInput);
            }}
            onAutoBudgetInput={(value) => void applyV3AutoBudget(value)}
            onV3AddMode={(mode) => {
              setV3AddMode(mode);
              if (mode === 'increase' && !selectedPositionId && positionLookup.result?.positionIds?.[0]) {
                setSelectedPositionId(positionLookup.result.positionIds[0]);
              }
            }}
            onSelectedPositionId={setSelectedPositionId}
            onPriceLowerInput={(value) => syncV3PriceTick('lower', value)}
            onPriceUpperInput={(value) => syncV3PriceTick('upper', value)}
            onV3RangeMode={applyV3RangeMode}
            onV3CustomRangePercentInput={applyV3CustomRangePercentInput}
            onTickLowerInput={(value) => {
              setPriceLowerInput('');
              setTickLowerInput(value);
            }}
            onTickUpperInput={(value) => {
              setPriceUpperInput('');
              setTickUpperInput(value);
            }}
            onEditSlippage={() => setSettingsOpen(true)}
            onSubmit={() => void submitAddLiquidity()}
          />
        ) : activeTab === 'add' ? (
          <div class="route-loading">
            <BrandLoader size={64} ariaLabel={t('Loading')} />
          </div>
        ) : ManageLiquidityPanel ? (
          <ManageLiquidityPanel
            canQueryPair={canQueryPair}
            poolLoading={poolLookup.loading}
            hasQueryState={hasQueryState}
            poolError={poolLookup.error}
            poolStatus={poolLookup.result?.status}
            selectedConfig={selectedConfig}
            selectedDexOption={selectedDexOption}
            hasWallet={Boolean(props.wallet)}
            isInitialPositionLoading={isInitialPositionLoading}
            isRefreshingPosition={isRefreshingPosition}
            positionError={positionLookup.error}
            hasPosition={Boolean(positionLookup.result?.hasPosition)}
            formattedLpBalance={formattedLpBalance}
            formattedShare={formattedShare}
            withdrawable0={withdrawable0}
            withdrawable1={withdrawable1}
            poolToken0={poolToken0}
            poolToken1={poolToken1}
            showAddLiquidityShortcut={showAddLiquidityShortcut}
            showRemoveLiquidityCard={showRemoveLiquidityCard}
            RemoveLiquidityCard={RemoveLiquidityCard}
            removeLiquidityCardProps={{
              canBuildV3Action,
              hasWallet: Boolean(props.wallet),
              liquiditySubmitting,
              collectFeesSubmitting,
              removeLiquiditySubmitting,
              hasV3ClaimableYield,
              shouldShowRemoveReceiveCard,
              selectedPositionId,
              positionIds: positionLookup.result?.positionIds,
              poolToken0,
              poolToken1,
              claimableYield0,
              claimableYield1,
              removeReceiveAmount0,
              removeReceiveAmount1,
              removePercent,
              removePercentValue,
              collectFeesLabel,
              increaseLiquidityLabel: t('Add more liquidity'),
              removeLiquidityButtonState,
              actionError,
              onSelectedPositionId: setSelectedPositionId,
              onIncreaseLiquidity: openIncreaseLiquidityForSelectedPosition,
              onRemovePercent: setRemovePercent,
              onCollectFees: () => void submitCollectFees(),
              onRemoveLiquidity: () => void submitRemoveLiquidity(),
            }}
            onQueryPair={queryPair}
            onAddLiquidityShortcut={() => setActiveTab('add')}
          />
        ) : (
          <div class="route-loading">
            <BrandLoader size={64} ariaLabel={t('Loading')} />
          </div>
        )}
      </div>
      {TokenSelector && selectorSide ? (
        <TokenSelector
          title={selectorSide === 'tokenA' ? t('Select Token A') : t('Select Token B')}
          chainId={chainId}
          walletAccount={props.wallet?.account}
          selectedToken={selectedToken}
          tokens={tokens}
          open={Boolean(selectorSide)}
          onClose={() => setSelectorSide(null)}
          onSelect={selectToken}
          onImportToken={importToken}
          onManage={() => setSelectorSide(null)}
        />
      ) : null}
      {SwapSettingsDialog ? (
        <SwapSettingsDialog
          open={settingsOpen}
          themeMode={props.themeMode ?? 'light'}
          slippageBps={slippageBps}
          gasOptions={gasSettings.gasOptions}
          selectedGasSpeed={gasSettings.selectedGasSpeed}
          gasLoading={gasSettings.gasLoading}
          gasSavingEnabled={batchSettings.gasSavingEnabled}
          gasSavingDisabled={batchSettings.gasSavingDisabled}
          gasSavingUnsupported={batchSettings.gasSavingDisabled && !batchSettings.gasSavingChecking}
          preciseApprovalEnabled={approvalMode === 'exact'}
          preciseApprovalDisabled={liquiditySubmitting}
          approvalManagementDisabled={!props.wallet}
          onClose={() => setSettingsOpen(false)}
          onThemeChange={props.onThemeChange ?? (() => undefined)}
          onSlippage={updateSlippageBps}
          onGasSpeedChange={gasSettings.onGasSpeedChange}
          onGasSavingChange={batchSettings.onGasSavingChange}
          onPreciseApprovalChange={updateApprovalMode}
          onOpenApprovalManagement={() => {
            if (!props.wallet) return;
            setSettingsOpen(false);
            setApprovalManagementOpen(true);
          }}
        />
      ) : null}
      {ApprovalManagementDialog && props.wallet ? (
        <ApprovalManagementDialog
          open={approvalManagementOpen}
          chainId={chainId}
          wallet={props.wallet}
          gasOverrides={gasSettings.gasPriceWei ? { gasPrice: gasSettings.gasPriceWei } : undefined}
          onClose={() => setApprovalManagementOpen(false)}
          onBack={() => {
            setApprovalManagementOpen(false);
            setSettingsOpen(true);
          }}
          onTradeRecorded={props.onChainActionRecorded}
        />
      ) : null}
    </section>
  );
}

export default LiquidityPage;
