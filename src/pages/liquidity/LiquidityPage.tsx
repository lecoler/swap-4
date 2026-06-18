import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { getChain } from '../../config/chains';
import { getEnv } from '../../config/env';
import { formatOnChainError } from '../../errors/onchain-error';
import type { TradeRecord, TxHistoryType } from '../../history/trade-history';
import { SelectControl } from '../../components/SelectControl';
import { TokenAvatar } from '../../components/TokenAvatar';
import { Button } from '../../components/Button';
import { ErrorBanner } from '../../components/ErrorBanner';
import { LoadingInline } from '../../components/LoadingInline';
import { formatDisplayNumber } from '../../format/number';
import { useTokenPricePolling, PRICE_ACTIVE_POLL_INTERVAL_MS, PRICE_IDLE_POLL_INTERVAL_MS } from '../../hooks/useTokenPricePolling';
import { t } from '../../i18n';
import { loadLiquidityAdapter } from '../../liquidity/adapters/liquidity-adapter-registry';
import { isAmountGreaterThanBalance } from '../../liquidity/amount-guard';
import { getFullRangeTicks, priceToUsableTick, tickToHumanPrice } from '../../liquidity/math/tick-price';
import { encodeInitialSqrtPriceX96 } from '../../liquidity/math/v3-price';
import {
  V3_RECOMMENDED_RANGE_PERCENT,
  V3_RANGE_PRESET_PERCENTS,
  deriveToken1PerToken0PriceFromUsd,
  deriveV3CurrentTickFromPrice,
  getDefaultV3RangeMode,
  type V3RangeMode,
} from '../../liquidity/v3-simple-add-flow';
import { useLiquidityDexSelection } from '../../liquidity/use-liquidity-dex-selection';
import { useLiquidityPoolLookup } from '../../liquidity/use-liquidity-pool-lookup';
import { useLiquidityPositionLookup } from '../../liquidity/use-liquidity-position-lookup';
import { useLiquidityTokenRegistry } from '../../liquidity/use-liquidity-token-registry';
import { useLiquidityTokenBalances } from '../../liquidity/use-liquidity-token-balances';
import { useLiquiditySubmit } from '../../liquidity/use-liquidity-submit';
import { LiquidityPairSelector } from '../../liquidity/components/LiquidityPairSelector';
import { SettingsIcon } from '../../components/SettingsIcon';
import {
  calculateInitialPrice,
  calculateV2CounterAmount,
  formatPercentTokenAmount,
  formatPercentValue,
  formatRawTokenAmount,
  formatTokenAmount,
  getAddLiquidityButtonState,
  getPoolReserveForToken,
  getPoolToken,
  getLiquidityActionFlags,
  getRemoveLiquidityState,
  getV4PositionManager,
  isNativeToken,
  isPositiveUnits,
  normalizePercentValue,
  percentOf,
  parsePositiveInteger,
  parseTick,
  safeDecimalToUnits,
  toPercentBps,
  trySortInfinityTokens,
  trySortV3Tokens,
  uniqueApprovalSymbols,
} from '../../liquidity/liquidity-page-helpers';
import { GeckoTerminalClient } from '../../market/geckoterminal';
import { calculateUsdValuation, type ValuationResult } from '../../market/usd-valuation';
import { RouteFiClient } from '../../routefi/client';
import type { Token } from '../../routefi/types';
import { decimalToUnits, percentDecimalAmount, trimDecimal, unitsToDecimal } from '../../swap/amount';
import { clampSlippageBps, getStoredSlippageBps, storeSlippageBps } from '../../swap/slippage';
import type { ThemeMode } from '../../theme/theme';
import { compactAddress } from '../../tokens/address-format';
import { applyTokenPairSelection } from '../../tokens/token-pair-selection';
import { useLazyComponent } from '../../hooks/useLazyComponent';
import type { LiquidityDexType, LiquidityTxPlan } from '../../liquidity/types';
import type { LiquidityApprovalRequest } from '../../liquidity/liquidity-transactions';
import type { WalletState } from '../../wallet/wallet-types';
import { useGasSpeedSettings } from '../../wallet/use-gas-speed-settings';
import { useBatchSettings } from '../../wallet/use-batch-settings';
import { resolveGasSpeedOverrides } from '../../wallet/gas-overrides';
import { notifyTxSubmitted } from '../../tx/tx-notifications';

interface LiquidityPageProps {
  chainId: number;
  wallet?: WalletState;
  themeMode?: ThemeMode;
  onThemeChange?: (mode: ThemeMode) => void;
  onChainActionRecorded?: (record: TradeRecord) => void;
}

type LiquidityTokenSide = 'tokenA' | 'tokenB';
type LiquidityTab = 'manage' | 'add';
type LiquiditySubmittingAction = 'add' | 'remove' | 'collect' | 'burn';

interface PendingAddLiquidityApproval {
  tx: LiquidityTxPlan;
  approvalTxs: LiquidityTxPlan[];
  approvalSymbols: string[];
  approvalsConfirmed: boolean;
}

const env = getEnv();
const routeFi = new RouteFiClient(env.routeFiBaseUrl);
const gecko = new GeckoTerminalClient(env.geckoTerminalBaseUrl);
const loadLiquidityBackendTokens = (chainId: number) => routeFi.getTokens(chainId);
const loadTokenSelector = () => import('../../components/TokenSelector').then((module) => module.TokenSelector);
const loadSwapSettingsDialog = () => import('../../components/SwapSettingsDialog').then((module) => module.SwapSettingsDialog);
// 添加面板包含 V3 区间与金额联动逻辑，进入添加 tab 后再加载，避免拖慢流动性页首屏。
const loadAddLiquidityPanel = () => import('../../liquidity/components/AddLiquidityPanel').then((module) => module.AddLiquidityPanel);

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
  const {
    dexConfigs,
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
  const { tokens, importToken } = useLiquidityTokenRegistry(chainId, loadLiquidityBackendTokens);
  const [tokenA, setTokenA] = useState<Token>();
  const [tokenB, setTokenB] = useState<Token>();
  const { tokenABalance, tokenBBalance, reloadBalances } = useLiquidityTokenBalances({
    wallet: props.wallet,
    tokenA,
    tokenB,
  });
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [selectorSide, setSelectorSide] = useState<LiquidityTokenSide | null>(null);
  const [amountA, setAmountA] = useState('');
  const [amountB, setAmountB] = useState('');
  const [liquidityEditedSide, setLiquidityEditedSide] = useState<LiquidityTokenSide>();
  const [removePercent, setRemovePercent] = useState('100');
  const [selectedPositionId, setSelectedPositionId] = useState('');
  const [tickLowerInput, setTickLowerInput] = useState('');
  const [tickUpperInput, setTickUpperInput] = useState('');
  const [priceLowerInput, setPriceLowerInput] = useState('');
  const [priceUpperInput, setPriceUpperInput] = useState('');
  const [initialPriceInput, setInitialPriceInput] = useState('');
  const [v3InitialPriceInverted, setV3InitialPriceInverted] = useState(false);
  const [v3AutoBudgetInput, setV3AutoBudgetInput] = useState('');
  const [v3RangeMode, setV3RangeMode] = useState<V3RangeMode>('full');
  const [v3RecommendedRangePercent, setV3RecommendedRangePercent] = useState(V3_RECOMMENDED_RANGE_PERCENT);
  const [v3CustomRangePercentInput, setV3CustomRangePercentInput] = useState('');
  const [binCountXInput, setBinCountXInput] = useState('2');
  const [binCountYInput, setBinCountYInput] = useState('2');
  const [binIdSlippageInput, setBinIdSlippageInput] = useState('0');
  const [binInitialActiveIdInput, setBinInitialActiveIdInput] = useState('8388608');
  const [binTokenIdsInput, setBinTokenIdsInput] = useState('');
  const [queryKey, setQueryKey] = useState('');
  const [activeTab, setActiveTab] = useState<LiquidityTab>('manage');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [slippageBps, setSlippageBps] = useState(() => getStoredSlippageBps());
  const [pendingAddLiquidityApproval, setPendingAddLiquidityApproval] = useState<PendingAddLiquidityApproval>();
  const [submittingLiquidityAction, setSubmittingLiquidityAction] = useState<LiquiditySubmittingAction>();
  const {
    actionStatus,
    actionError,
    actionHash,
    liquiditySubmitting,
    shouldShowActionStatus,
    setActionStatus,
    setActionError,
    setActionHash,
    resetAction,
    runLiquiditySubmit,
  } = useLiquiditySubmit({
    labels: {
      submitting: t('liquidity.submitting'),
      approvingTokens: t('liquidity.approvingTokens'),
      initializingPool: t('liquidity.initializingPool'),
      burningEmptyPosition: t('liquidity.burningEmptyPosition'),
      submitted: t('liquidity.submitted'),
      actionFailed: t('liquidity.actionFailed'),
    },
    formatError: formatOnChainError,
  });
  const TokenSelector = useLazyComponent(selectorSide !== null, loadTokenSelector);
  const SwapSettingsDialog = useLazyComponent(settingsOpen, loadSwapSettingsDialog);
  const AddLiquidityPanel = useLazyComponent(activeTab === 'add', loadAddLiquidityPanel);
  const gasSettings = useGasSpeedSettings({ chainId, wallet: props.wallet });
  const batchSettings = useBatchSettings({ wallet: props.wallet });
  // V3 费率档位数量固定且需要快速横向比较，按产品要求外置为椭圆按钮；V4 保留下拉以容纳 CL/Bin 分组。
  const showV3FeeTierButtons = (dexType === 'pancake-v3' || dexType === 'uniswap-v3') && feeOptions.length > 0;
  const currentQueryKey = `${chainId}:${dexType}:${feeTier}:${tokenA?.address ?? ''}:${tokenB?.address ?? ''}`;
  const lastAppliedV3DefaultKey = useRef('');
  // V3 金额联动走动态 import，使用序号防止旧计算覆盖最新输入。
  const v3AmountCalculationRequest = useRef(0);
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
  const { positionLookup, reloadPosition } = useLiquidityPositionLookup({
    activeTab,
    binTokenIdsInput,
    chainId,
    currentQueryKey,
    dexType,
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
  const hasLiquidityAmount = Boolean((amountA && Number(amountA) > 0) || (amountB && Number(amountB) > 0));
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
  const liquidityPricePollIntervalMs = hasLiquidityAmount ? PRICE_ACTIVE_POLL_INTERVAL_MS : PRICE_IDLE_POLL_INTERVAL_MS;

  useTokenPricePolling({
    enabled: activeTab === 'add' && Boolean(tokenA || tokenB),
    client: gecko,
    network: getChain(chainId).geckoNetwork,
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
    setBinCountXInput('10');
    setBinCountYInput('10');
    setBinInitialActiveIdInput('8388608');
    setBinIdSlippageInput('5');
    setBinTokenIdsInput('');
    setSelectedPositionId('');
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
    initialPriceInput,
    tickLowerInput,
    tickUpperInput,
    binCountXInput,
    binCountYInput,
    binInitialActiveIdInput,
    binIdSlippageInput,
    v3AutoBudgetInput,
  ]);

  useEffect(() => {
    setTokenA(undefined);
    setTokenB(undefined);
  }, [chainId]);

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
  const {
    canBuildV2Action,
    canBuildV3Action,
    canBuildV4Action,
    canBuildPancakeV4Action,
    canBuildV4ClAction,
    canBuildPancakeV4ClAction,
    canBuildClRangeAction,
    canBuildBinAction,
    canManageLiquidity,
    canAddLiquidity,
    v3PoolNeedsInitialization,
    v4PoolNeedsInitialization,
    v2PoolNeedsInitialization,
  } = getLiquidityActionFlags({
    selectedConfig,
    selectedFeeTier,
    dexType,
    tokenA,
    tokenB,
    poolStatus: poolLookup.result?.status,
  });
  const amountARawForSubmit = tokenA ? safeDecimalToUnits(amountA, tokenA.decimals) : undefined;
  const amountBRawForSubmit = tokenB ? safeDecimalToUnits(amountB, tokenB.decimals) : undefined;
  const hasLiquidityAmounts = Boolean(amountA.trim() && amountB.trim());
  const hasValidLiquidityAmounts = isPositiveUnits(amountARawForSubmit) && isPositiveUnits(amountBRawForSubmit);
  const hasInsufficientLiquidityBalance =
    hasValidLiquidityAmounts &&
    (isAmountGreaterThanBalance(amountA, tokenABalance, tokenA?.decimals) || isAmountGreaterThanBalance(amountB, tokenBBalance, tokenB?.decimals));
  const missingInitialPrice = Boolean((v3PoolNeedsInitialization || (v4PoolNeedsInitialization && canBuildV4ClAction)) && !initialPriceInput.trim());
  const addLiquidityButtonState = getAddLiquidityButtonState({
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
    labels: {
      selectToken: t('liquidity.submitSelectToken'),
      inputAmount: t('liquidity.submitInputAmount'),
      invalidAmount: t('liquidity.submitInvalidAmount'),
      connectWallet: t('liquidity.submitConnectWallet'),
      insufficientBalance: t('liquidity.submitInsufficientBalance'),
      checkingPair: t('liquidity.checkingPair'),
      unavailable: t('liquidity.unavailable'),
      initialPriceRequired: t('liquidity.initialPriceRequired'),
      addNewLiquidity: t('liquidity.addNewLiquidity'),
      addLiquidity: t('liquidity.addLiquidity'),
    },
  });
  const effectiveAddLiquidityButtonState = pendingAddLiquidityApproval
    ? {
        disabled: false,
        label: pendingAddLiquidityApproval.approvalsConfirmed
          ? t('liquidity.confirmAddLiquidity')
          : t('liquidity.approveTokens', { symbols: pendingAddLiquidityApproval.approvalSymbols.join(' / ') }),
      }
    : addLiquidityButtonState;
  const v4PositionManager = getV4PositionManager(selectedConfig, selectedFeeTier);
  const approvalSpender = canBuildV4Action
    ? v4PositionManager
    : canBuildV3Action
      ? selectedConfig?.positionManager
      : selectedConfig?.router;
  const buildAddLiquidityApprovals = (): LiquidityApprovalRequest[] => {
    if (!tokenA || !tokenB || !approvalSpender) return [];
    const approvals: LiquidityApprovalRequest[] = [];
    const permit2 = canBuildV4Action ? selectedConfig?.pancakeInfinity?.permit2 ?? selectedConfig?.permit2 : undefined;
    if (!isNativeToken(tokenA)) {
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
    if (!isNativeToken(tokenB)) {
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
    return approvals;
  };
  const v3SortedTokens = canBuildV3Action ? trySortV3Tokens(tokenA, tokenB, selectedConfig?.wrappedNative) : undefined;
  const v4SortedTokens = canBuildV4Action ? trySortInfinityTokens(tokenA, tokenB) : undefined;
  const initialPriceTokens = v3PoolNeedsInitialization ? v3SortedTokens : canBuildV4ClAction && v4PoolNeedsInitialization ? v4SortedTokens : undefined;
  const useInvertedV3InitialPrice = Boolean(canBuildV3Action && v3PoolNeedsInitialization && v3InitialPriceInverted);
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
  // V3 适配器的 reserve0/reserve1 在仓位结果中表示 tokensOwed，可作为当前可领取收益展示；其他协议不复用该字段。
  const claimableYield0 = canBuildV3Action ? formatRawTokenAmount(positionLookup.result?.reserve0, poolToken0) : undefined;
  const claimableYield1 = canBuildV3Action ? formatRawTokenAmount(positionLookup.result?.reserve1, poolToken1) : undefined;
  const hasV3ClaimableYield = isPositiveUnits(positionLookup.result?.reserve0) || isPositiveUnits(positionLookup.result?.reserve1);
  const priceRangeLabel = v3SortedTokens
    ? t('liquidity.v3PriceRangeLabel', {
        token0: v3SortedTokens.token0.symbol,
        token1: v3SortedTokens.token1.symbol,
      })
    : t('liquidity.v3PriceRange');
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
  const canUseV3AutoBudget = Boolean(
    canBuildV3Action &&
      v3SortedTokens &&
      v3RangeCurrentTick !== undefined &&
      parsedV3TickLower !== undefined &&
      parsedV3TickUpper !== undefined &&
      v3Token0PriceUsd &&
      v3Token1PriceUsd,
  );
  const canUseV3LinkedTokenAmounts = Boolean(
    canBuildV3Action &&
      v3SortedTokens &&
      v3RangeCurrentTick !== undefined &&
      parsedV3TickLower !== undefined &&
      parsedV3TickUpper !== undefined,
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
  // V3/V4 管理区固定展示预计获得框；V4 暂无可撤出数量估算时使用占位，避免撤出按钮上方布局跳动。
  const shouldShowRemoveReceiveCard = Boolean(removeReceiveAmount0 || removeReceiveAmount1 || canBuildV3Action || canBuildV4Action);
  const hasExistingPosition = Boolean(positionLookup.result?.hasPosition);
  // 已有仓位结果刷新详情时保留摘要展示，只在首次读取且没有结果时显示整块 loading，避免 V3 二段查询闪烁。
  const isInitialPositionLoading = positionLookup.loading && !positionLookup.result;
  const isRefreshingPosition = positionLookup.loading && Boolean(positionLookup.result);
  // 区分当前提交动作，避免领取收益时误触发撤出或添加按钮的 loading。
  const addLiquiditySubmitting = liquiditySubmitting && submittingLiquidityAction === 'add';
  const removeLiquiditySubmitting = liquiditySubmitting && submittingLiquidityAction === 'remove';
  const collectFeesSubmitting = liquiditySubmitting && submittingLiquidityAction === 'collect';
  const connectedCollectFeesLabel = canBuildV3Action ? t('liquidity.collectFeesShort') : t('liquidity.collectFees');
  const collectFeesLabel = props.wallet ? connectedCollectFeesLabel : t('swap.submitConnectWallet');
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
    canBuildV4ClAction,
    canBuildBinAction,
    canBuildPancakeV4Action,
    poolKind: selectedFeeTier?.poolKind,
    poolStatus: poolLookup.result?.status,
    hasPosition: hasExistingPosition,
    hasValidRemovePercent,
    selectedPositionId,
    binAmounts: positionLookup.result?.binAmounts,
    labels: {
      selectToken: t('liquidity.submitSelectToken'),
      connectWallet: t('liquidity.submitConnectWallet'),
      checkingPair: t('liquidity.checkingPair'),
      checkingPosition: t('liquidity.checkingPosition'),
      unavailable: t('liquidity.unavailable'),
      removeNoPosition: t('liquidity.removeNoPosition'),
      removeInvalidPercent: t('liquidity.removeInvalidPercent'),
      removeSelectPosition: t('liquidity.removeSelectPosition'),
      removeInputBinTokenIds: t('liquidity.removeInputBinTokenIds'),
      removeLiquidity: t('liquidity.removeLiquidity'),
    },
  });
  const canQueryPair = Boolean(dexType && tokenA && tokenB && tokenA.address.toLowerCase() !== tokenB.address.toLowerCase());
  const hasQueryState = Boolean(activeTab === 'manage' && queryKey && queryKey === currentQueryKey && (poolLookup.loading || poolLookup.result || poolLookup.error));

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
      setPoolLookup({ loading: false, error: t('liquidity.queryMissingInput') });
      return;
    }
    if (tokenA.address.toLowerCase() === tokenB.address.toLowerCase()) {
      setPoolLookup({ loading: false, error: t('liquidity.sameToken') });
      return;
    }
    setQueryKey(currentQueryKey);
  };

  const quickLiquidityAmount = (side: LiquidityTokenSide, percent: number) => {
    const token = side === 'tokenA' ? tokenA : tokenB;
    const balance = side === 'tokenA' ? tokenABalance : tokenBBalance;
    if (!token || !balance || Number(balance) <= 0) return;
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
    const tickLower = parseTick(tickLowerInput);
    const tickUpper = parseTick(tickUpperInput);
    if (tickLower === undefined || tickUpper === undefined || !tokenA || !tokenB) return;
    const { calculateV3AutoAmounts } = await import('../../liquidity/math/v3-auto-amounts');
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
    const tickLower = parseTick(tickLowerInput);
    const tickUpper = parseTick(tickUpperInput);
    if (tickLower === undefined || tickUpper === undefined) {
      return;
    }
    const tokenAIsToken0 = v3SortedTokens.token0.address.toLowerCase() === tokenA.address.toLowerCase();
    const source = side === 'tokenA' ? (tokenAIsToken0 ? 'token0' : 'token1') : tokenAIsToken0 ? 'token1' : 'token0';
    const { calculateV3AutoAmounts } = await import('../../liquidity/math/v3-auto-amounts');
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

  const runTrackedLiquiditySubmit = async (
    action: LiquiditySubmittingAction,
    task: Parameters<typeof runLiquiditySubmit>[0],
  ) => {
    setSubmittingLiquidityAction(action);
    try {
      const result = await runLiquiditySubmit(task);
      if (result?.hash) {
        const title = liquidityTxTitle(action);
        notifyTxSubmitted({
          chainId,
          title,
          txHash: result.hash as `0x${string}`,
        });
        if (props.wallet) {
          props.onChainActionRecorded?.({
            id: `${Date.now()}-${result.hash}`,
            chainId,
            wallet: props.wallet.account,
            type: liquidityTxHistoryType(action),
            status: 'submitted',
            title,
            txHash: result.hash as `0x${string}`,
            createdAt: Date.now(),
          });
        }
      }
      return result;
    } finally {
      setSubmittingLiquidityAction(undefined);
    }
  };

  const liquidityTxTitle = (action: LiquiditySubmittingAction): string => {
    if (action === 'add') return t('txToast.addLiquidityTitle');
    if (action === 'remove') return t('txToast.removeLiquidityTitle');
    if (action === 'collect') return t('txToast.collectYieldTitle');
    return t('txToast.burnPositionTitle');
  };

  const liquidityTxHistoryType = (action: LiquiditySubmittingAction): TxHistoryType => {
    if (action === 'add') return 'add-liquidity';
    if (action === 'remove') return 'remove-liquidity';
    if (action === 'collect') return 'collect-yield';
    return 'burn-position';
  };

  const refreshLiquidityView = async () => {
    // 链上操作成功后重新读取当前页面数据，避免继续展示旧余额、旧仓位或旧收益。
    await Promise.allSettled([
      reloadPool(),
      reloadPosition(),
      reloadBalances(),
    ]);
  };

  const submitAddLiquidity = async () => {
    if (!props.wallet || !tokenA || !tokenB || !dexType || !amountA || !amountB) {
      setActionError(t('liquidity.actionMissingInput'));
      return;
    }
    if (hasInsufficientLiquidityBalance) {
      setActionError(t('liquidity.submitInsufficientBalance'));
      return;
    }
    const wallet = props.wallet;
    if (pendingAddLiquidityApproval) {
      await runTrackedLiquiditySubmit('add', async ({ setStatus, labels }) => {
        const gasOverrides = currentGasOverrides();
        const { submitLiquidityApprovalTxs, submitLiquidityTx } = await import('../../liquidity/liquidity-transactions');
        if (!pendingAddLiquidityApproval.approvalsConfirmed) {
          setStatus(labels.approvingTokens);
          await submitLiquidityApprovalTxs(wallet, pendingAddLiquidityApproval.approvalTxs, { gasOverrides });
          setPendingAddLiquidityApproval({
            ...pendingAddLiquidityApproval,
            approvalsConfirmed: true,
          });
          return { status: '' };
        }
        setStatus(labels.submitting);
        const txHash = await submitLiquidityTx(wallet, pendingAddLiquidityApproval.tx, { gasOverrides });
        setPendingAddLiquidityApproval(undefined);
        await refreshLiquidityView();
        return { hash: txHash };
      });
      return;
    }
    await runTrackedLiquiditySubmit('add', async ({ setStatus, setError, labels }) => {
      const gasOverrides = currentGasOverrides();
      const adapter = await loadLiquidityAdapter(dexType, chainId);
      const tickLower = canBuildClRangeAction ? parseTick(tickLowerInput) : undefined;
      const tickUpper = canBuildClRangeAction ? parseTick(tickUpperInput) : undefined;
      let initialSqrtPriceX96: string | undefined;
      if (v3PoolNeedsInitialization || (v4PoolNeedsInitialization && canBuildV4ClAction)) {
        if (!initialPriceTokens || !initialPriceInput.trim()) {
          setError(t('liquidity.initialPriceRequired'));
          return { status: '' };
        }
        initialSqrtPriceX96 = encodeInitialSqrtPriceX96(
          initialPriceInput,
          initialPriceTokens.token0,
          initialPriceTokens.token1,
        ).toString();
      }
      const { resolveLiquidityApprovalTxs, submitLiquidityTx, submitLiquidityTxAndWait } = await import('../../liquidity/liquidity-transactions');
      if (v4PoolNeedsInitialization) {
        const initTx = await adapter.buildInitializePoolTx?.({
          chainId,
          dexType,
          tokenA,
          tokenB,
          fee: selectedFeeTier?.fee,
          poolKind: selectedFeeTier?.poolKind,
          account: wallet.account,
          initialSqrtPriceX96,
          activeId: selectedFeeTier?.poolKind === 'Bin' ? parsePositiveInteger(binInitialActiveIdInput) : undefined,
        });
        if (!initTx) throw new Error(t('liquidity.adapterUnavailable'));
        setStatus(labels.initializingPool);
        await submitLiquidityTxAndWait(wallet, initTx, { gasOverrides });
        const initializedPool = await adapter.getPool({
          chainId,
          dexType,
          tokenA,
          tokenB,
          fee: selectedFeeTier?.fee,
          poolKind: selectedFeeTier?.poolKind,
        });
        setPoolLookup({ loading: false, result: initializedPool });
        setStatus(labels.submitting);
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
        account: wallet.account,
        amountA,
        amountB,
        slippageBps,
        initialSqrtPriceX96,
        binCountX: canBuildBinAction ? parsePositiveInteger(binCountXInput) : undefined,
        binCountY: canBuildBinAction ? parsePositiveInteger(binCountYInput) : undefined,
        idSlippage: canBuildBinAction ? parsePositiveInteger(binIdSlippageInput) ?? 0 : undefined,
      });
      const approvals = buildAddLiquidityApprovals();
      const approvalTxs = await resolveLiquidityApprovalTxs(wallet, approvals);
      if (approvalTxs.length) {
        const { submitAtomicBatchIfAvailable } = await import('../../wallet/tx-batch');
        const batchResult = await submitAtomicBatchIfAvailable(wallet, [...approvalTxs, tx], {
          allowBatch: batchSettings.gasSavingEnabled,
          gasOverrides,
        });
        if (batchResult.submitted) {
          await refreshLiquidityView();
          return { hash: batchResult.txHash, status: labels.submitted };
        }
        setPendingAddLiquidityApproval({
          tx,
          approvalTxs,
          approvalSymbols: uniqueApprovalSymbols(approvals, tokenA, tokenB),
          approvalsConfirmed: false,
        });
        return { status: '' };
      }
      const txHash = await submitLiquidityTx(wallet, tx, { gasOverrides });
      await refreshLiquidityView();
      return { hash: txHash };
    });
  };

  const submitRemoveLiquidity = async () => {
    if (removeLiquidityButtonState.disabled) {
      setActionError(removeLiquidityButtonState.label);
      return;
    }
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
    const wallet = props.wallet;
    await runTrackedLiquiditySubmit('remove', async ({ setStatus, setHash, labels }) => {
      const gasOverrides = currentGasOverrides();
      const percentBps = toPercentBps(removePercent);
      const adapter = await loadLiquidityAdapter(dexType, chainId);
      const tx = await adapter.buildRemoveLiquidityTx({
        chainId,
        dexType,
        tokenA,
        tokenB,
        fee: selectedFeeTier?.fee,
        poolKind: selectedFeeTier?.poolKind,
        account: wallet.account,
        positionId: selectedPositionId || undefined,
        percentBps,
        slippageBps,
        liquidityRaw: canBuildV4Action ? positionLookup.result?.lpBalance : undefined,
        binIds: canBuildBinAction ? positionLookup.result?.binIds : undefined,
        binAmounts: canBuildBinAction ? positionLookup.result?.binAmounts : undefined,
      });
      const { submitLiquidityTx, submitLiquidityTxWithApprovals, submitLiquidityTxWithApprovalsAndWait } = await import('../../liquidity/liquidity-transactions');
      const lpBalance = BigInt(positionLookup.result?.lpBalance ?? '0');
      const approvals = selectedConfig?.router && poolLookup.result?.poolAddress
        ? [{ token: poolLookup.result.poolAddress, spender: selectedConfig.router, amount: percentOf(lpBalance, percentBps) }]
        : [];
      const shouldAutoBurnEmptyPosition = percentBps === 10_000 && Boolean(selectedPositionId) && (canBuildV3Action || canBuildV4ClAction);
      const result = shouldAutoBurnEmptyPosition
        ? await submitLiquidityTxWithApprovalsAndWait(wallet, tx, approvals, { gasOverrides })
        : await submitLiquidityTxWithApprovals(wallet, tx, approvals, { gasOverrides });
      let finalHash = result.txHash;
      setHash(finalHash);
      if (shouldAutoBurnEmptyPosition) {
        try {
          const burnTx = await adapter.buildBurnPositionTx?.({
            chainId,
            dexType,
            tokenA,
            tokenB,
            fee: selectedFeeTier?.fee,
            poolKind: selectedFeeTier?.poolKind,
            account: wallet.account,
            positionId: selectedPositionId,
          });
          if (burnTx) {
            setStatus(labels.burningEmptyPosition);
            const burnHash = await submitLiquidityTx(wallet, burnTx, { gasOverrides });
            finalHash = burnHash;
            setHash(finalHash);
          }
        } catch {
          // 撤出 100% 已经成功时，空仓位清理只是附加动作，失败不覆盖主流程结果。
        }
      }
      await refreshLiquidityView();
      return { hash: finalHash, status: labels.submitted };
    });
  };

  const submitCollectFees = async () => {
    if (!props.wallet || !tokenA || !tokenB || !dexType || !selectedPositionId) {
      setActionError(t('liquidity.positionIdRequired'));
      return;
    }
    if (canBuildV3Action && !hasV3ClaimableYield) {
      return;
    }
    const wallet = props.wallet;
    await runTrackedLiquiditySubmit('collect', async () => {
      const gasOverrides = currentGasOverrides();
      const adapter = await loadLiquidityAdapter(dexType, chainId);
      const tx = await adapter.buildCollectFeesTx?.({
        chainId,
        dexType,
        tokenA,
        tokenB,
        fee: selectedFeeTier?.fee,
        poolKind: selectedFeeTier?.poolKind,
        account: wallet.account,
        positionId: selectedPositionId,
      });
      if (!tx) throw new Error(t('liquidity.adapterUnavailable'));
      const { submitLiquidityTx } = await import('../../liquidity/liquidity-transactions');
      const result = await submitLiquidityTx(wallet, tx, { gasOverrides });
      await refreshLiquidityView();
      return { hash: result };
    });
  };

  const submitBurnPosition = async () => {
    if (!props.wallet || !tokenA || !tokenB || !dexType || !selectedPositionId) {
      setActionError(t('liquidity.positionIdRequired'));
      return;
    }
    const wallet = props.wallet;
    await runTrackedLiquiditySubmit('burn', async () => {
      const gasOverrides = currentGasOverrides();
      const adapter = await loadLiquidityAdapter(dexType, chainId);
      const tx = await adapter.buildBurnPositionTx?.({
        chainId,
        dexType,
        tokenA,
        tokenB,
        fee: selectedFeeTier?.fee,
        poolKind: selectedFeeTier?.poolKind,
        account: wallet.account,
        positionId: selectedPositionId,
      });
      if (!tx) throw new Error(t('liquidity.adapterUnavailable'));
      const { submitLiquidityTx } = await import('../../liquidity/liquidity-transactions');
      const result = await submitLiquidityTx(wallet, tx, { gasOverrides });
      await refreshLiquidityView();
      return { hash: result };
    });
  };

  const selectedToken = selectorSide === 'tokenA' ? tokenA : tokenB;
  const selectToken = (token: Token) => {
    if (selectorSide === 'tokenA') {
      const nextPair = applyTokenPairSelection({ first: tokenA, second: tokenB }, 'first', token);
      setTokenA(nextPair.first);
      setTokenB(nextPair.second);
    }
    if (selectorSide === 'tokenB') {
      const nextPair = applyTokenPairSelection({ first: tokenA, second: tokenB }, 'second', token);
      setTokenA(nextPair.first);
      setTokenB(nextPair.second);
    }
    setSelectorSide(null);
  };

  function updateSlippageBps(bps: number): void {
    const nextBps = clampSlippageBps(bps);
    setSlippageBps(nextBps);
    storeSlippageBps(nextBps);
  }

  function currentGasOverrides() {
    return resolveGasSpeedOverrides({
      chainId,
      selectedGasSpeed: gasSettings.selectedGasSpeed,
      defaultGasPriceWei: gasSettings.defaultGasPriceWei,
    });
  }

  return (
    <section class="liquidity-page" aria-label={t('liquidity.title')}>
      <div class="liquidity-tabs-row">
        <div class="liquidity-tabs" role="tablist" aria-label={t('liquidity.title')}>
          <button
            class={`liquidity-tab${activeTab === 'manage' ? ' active' : ''}`}
            type="button"
            role="tab"
            aria-selected={activeTab === 'manage'}
            onClick={() => setActiveTab('manage')}
          >
            {t('liquidity.manageTab')}
          </button>
          <button
            class={`liquidity-tab${activeTab === 'add' ? ' active' : ''}`}
            type="button"
            role="tab"
            aria-selected={activeTab === 'add'}
            onClick={() => setActiveTab('add')}
          >
            {t('liquidity.addTab')}
          </button>
        </div>
        <button class="icon-button liquidity-settings-button" type="button" aria-label={t('swap.settings')} onClick={() => setSettingsOpen(true)}>
          <SettingsIcon />
        </button>
      </div>
      <div class={`liquidity-panel${activeTab === 'add' && canBuildV3Action ? ' simple-v3-add' : ''}`}>
        <div class="liquidity-heading">
          <div>
            <h1>{t('liquidity.title')}</h1>
            <p>{t('liquidity.subtitle')}</p>
          </div>
          <div class="liquidity-heading-dex">
            <SelectControl
              ariaLabel={t('liquidity.dexType')}
              value={dexType}
              onChange={(value) => setDexType(value as LiquidityDexType)}
              options={dexOptions}
            />
          </div>
        </div>

        <div class="liquidity-form-grid">
          <LiquidityPairSelector
            tokenPairLabel={t('liquidity.tokenPair')}
            selectTokenLabel={t('liquidity.selectToken')}
            tokenA={tokenA}
            tokenB={tokenB}
            onSelectTokenA={() => setSelectorSide('tokenA')}
            onSelectTokenB={() => setSelectorSide('tokenB')}
          />
          {feeOptions.length ? showV3FeeTierButtons ? (
            <div class="liquidity-field liquidity-fee-field">
              <span>{t('liquidity.feeTier')}</span>
              <div class="liquidity-fee-pills" role="group" aria-label={t('liquidity.feeTier')}>
                {feeOptions.map((option) => (
                  <button
                    key={option.value}
                    class={`liquidity-fee-pill${feeTier === option.value ? ' active' : ''}`}
                    type="button"
                    aria-pressed={feeTier === option.value}
                    onClick={() => setFeeTier(option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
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

        {activeTab === 'add' && AddLiquidityPanel ? (
          <AddLiquidityPanel
            tokenA={tokenA}
            tokenB={tokenB}
            dexType={dexType}
            poolLoading={poolLookup.loading}
            poolError={poolLookup.error}
            canBuildClRangeAction={canBuildClRangeAction}
            canBuildBinAction={canBuildBinAction}
            canBuildV3Action={canBuildV3Action}
            canBuildV4ClAction={canBuildV4ClAction}
            v4PoolNeedsInitialization={v4PoolNeedsInitialization}
            initialPriceTokens={initialPriceTokens}
            initialPriceInput={displayedInitialPriceInput}
            initialPriceInverted={useInvertedV3InitialPrice}
            canUseMarketInitialPrice={Boolean(marketInitialPriceInput)}
            priceRangeLabel={priceRangeLabel}
            priceLowerInput={priceLowerInput}
            priceUpperInput={priceUpperInput}
            v3RangeCurrentPrice={v3RangeCurrentPrice}
            v3RangeCurrentPriceLabel={v3PoolNeedsInitialization ? t('liquidity.initialPriceReference') : undefined}
            v3RangeMode={v3RangeMode}
            v3RecommendedRangePercent={v3RecommendedRangePercent}
            v3RecommendedRangePercents={V3_RANGE_PRESET_PERCENTS}
            v3CustomRangePercentInput={v3CustomRangePercentInput}
            v3RecommendedDisabled={!v3RangeCurrentPrice}
            v3RangeControlsDisabled={v3RangeControlsDisabled}
            autoBudgetInput={v3AutoBudgetInput}
            canUseAutoBudget={canUseV3AutoBudget}
            autoBudgetDisabledReason={canBuildV3Action && !canUseV3AutoBudget ? t('liquidity.autoBudgetUnavailable') : undefined}
            tickLowerInput={tickLowerInput}
            tickUpperInput={tickUpperInput}
            binCountXInput={binCountXInput}
            binCountYInput={binCountYInput}
            binInitialActiveIdInput={binInitialActiveIdInput}
            binIdSlippageInput={binIdSlippageInput}
            amountA={amountA}
            amountB={amountB}
            tokenABalance={tokenABalance}
            tokenBBalance={tokenBBalance}
            amountAUsd={liquidityValuation?.amountInUsd}
            amountBUsd={liquidityValuation?.amountOutUsd}
            v2InitialPriceAtoB={v2InitialPriceAtoB}
            v2InitialPriceBtoA={v2InitialPriceBtoA}
            buttonState={effectiveAddLiquidityButtonState}
            liquiditySubmitting={addLiquiditySubmitting}
            shouldShowActionStatus={shouldShowActionStatus}
            actionStatus={actionStatus}
            actionHash={actionHash}
            actionError={actionError}
            onAmountA={(value) => updateLiquidityAmount('tokenA', value)}
            onAmountB={(value) => updateLiquidityAmount('tokenB', value)}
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
            onBinCountXInput={setBinCountXInput}
            onBinCountYInput={setBinCountYInput}
            onBinInitialActiveIdInput={setBinInitialActiveIdInput}
            onBinIdSlippageInput={setBinIdSlippageInput}
            onSubmit={() => void submitAddLiquidity()}
          />
        ) : activeTab === 'add' ? (
          <div class="route-loading">{t('common.loading')}</div>
        ) : (
          <>
            <Button
              className="liquidity-query-button"
              variant="primary"
              block
              disabled={!canQueryPair || poolLookup.loading}
              loading={poolLookup.loading}
              onClick={queryPair}
            >
              {poolLookup.loading ? t('liquidity.checkingPair') : t('liquidity.queryPair')}
            </Button>

            <div class="liquidity-result-card">
              {selectedConfig ? (
                <>
                  <div class="liquidity-current-dex-row">
                    <span class="detail-label">{t('liquidity.currentDex')}</span>
                    <strong class="liquidity-current-dex-value">
                      {selectedDexOption?.iconSrc ? (
                        <img class="select-control-icon" src={selectedDexOption.iconSrc} alt={selectedDexOption.iconAlt ?? ''} />
                      ) : null}
                      <span>{selectedDexOption?.label ?? selectedConfig.label}</span>
                    </strong>
                  </div>
                  {!hasQueryState ? (
                    <p>{selectedConfig.enabled ? t('liquidity.waitingForPair') : selectedConfig.disabledReason}</p>
                  ) : poolLookup.loading ? (
                    <p class="liquidity-status-line">
                      <LoadingInline label={t('liquidity.checkingPair')} />
                      <span>{t('liquidity.checkingPair')}</span>
                    </p>
                  ) : poolLookup.error ? (
                    <p>{poolLookup.error}</p>
                  ) : props.wallet && poolLookup.result?.status === 'exists' ? (
                    <div class="liquidity-position-summary">
                      {isInitialPositionLoading ? (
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
                              <span>{t('liquidity.withdrawableA', { symbol: poolToken0?.symbol ?? 'A' })}</span>
                              <strong>{withdrawable0}</strong>
                            </span>
                          ) : null}
                          {withdrawable1 ? (
                            <span>
                              <span>{t('liquidity.withdrawableB', { symbol: poolToken1?.symbol ?? 'B' })}</span>
                              <strong>{withdrawable1}</strong>
                            </span>
                          ) : null}
                          {isRefreshingPosition ? (
                            <p class="liquidity-status-line">
                              <LoadingInline label={t('liquidity.checkingPosition')} />
                              <span>{t('liquidity.checkingPosition')}</span>
                            </p>
                          ) : null}
                        </>
                      ) : (
                        <p>{t('liquidity.noPosition')}</p>
                      )}
                    </div>
                  ) : props.wallet ? (
                    <p>{t('liquidity.noPosition')}</p>
                  ) : (
                    <p>{t('liquidity.connectWalletForPosition')}</p>
                  )}
                </>
              ) : (
                <p>{t('liquidity.noDexConfig')}</p>
              )}
            </div>
            {showAddLiquidityShortcut ? (
              <div class="liquidity-action-card">
                <div class="liquidity-action-section">
                  <Button variant="primary" block onClick={() => setActiveTab('add')}>
                    {t('liquidity.addLiquidity')}
                  </Button>
                </div>
              </div>
            ) : null}
            {showRemoveLiquidityCard ? (
              <div class="liquidity-action-card">
                <div class="liquidity-action-section">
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
                    <div class="liquidity-position-field-row">
                      <label class="liquidity-percent-field liquidity-position-field">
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
                    </div>
                  ) : null}
                  {canBuildV3Action ? (
                    <div class="liquidity-remove-receive liquidity-claimable-card">
                      <div class="liquidity-claimable-header">
                        <span class="liquidity-remove-receive-title">{t('liquidity.claimableYieldTitle')}</span>
                        <Button
                          className="liquidity-collect-fees-button"
                          variant="secondary"
                          disabled={!props.wallet || liquiditySubmitting || !hasV3ClaimableYield}
                          loading={collectFeesSubmitting}
                          onClick={() => void submitCollectFees()}
                        >
                          {collectFeesLabel}
                        </Button>
                      </div>
                      {poolToken0 ? (
                        <div class="liquidity-remove-receive-row">
                          <span class="liquidity-remove-receive-token">
                            <TokenAvatar token={poolToken0} size="sm" className="liquidity-remove-receive-avatar" />
                            <strong>{poolToken0.symbol}</strong>
                          </span>
                          <strong class="liquidity-remove-receive-amount">{claimableYield0 ?? '--'}</strong>
                        </div>
                      ) : null}
                      {poolToken1 ? (
                        <div class="liquidity-remove-receive-row">
                          <span class="liquidity-remove-receive-token">
                            <TokenAvatar token={poolToken1} size="sm" className="liquidity-remove-receive-avatar" />
                            <strong>{poolToken1.symbol}</strong>
                          </span>
                          <strong class="liquidity-remove-receive-amount">{claimableYield1 ?? '--'}</strong>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  <div class="liquidity-remove-percent">
                    <div class="liquidity-remove-percent-header">
                      <span>{t('liquidity.removePercent')}</span>
                      <strong>{formatPercentValue(removePercent)}</strong>
                    </div>
                    <input
                      aria-label={t('liquidity.removePercent')}
                      class="liquidity-remove-slider"
                      type="range"
                      min="0"
                      max="100"
                      step="1"
                      value={removePercentValue}
                      style={`--liquidity-remove-percent: ${removePercentValue}%`}
                      onInput={(event) => setRemovePercent(event.currentTarget.value)}
                    />
                    <div class="liquidity-remove-shortcuts">
                      {[25, 50, 75, 100].map((percent) => (
                        <button
                          class={removePercentValue === percent ? 'active' : ''}
                          key={percent}
                          type="button"
                          onClick={() => setRemovePercent(String(percent))}
                        >
                          {percent === 100 ? 'MAX' : `${percent}%`}
                        </button>
                      ))}
                    </div>
                  </div>
                  {shouldShowRemoveReceiveCard ? (
                    <div class="liquidity-remove-receive">
                      <span class="liquidity-remove-receive-title">{t('liquidity.removeReceiveTitle')}</span>
                      {poolToken0 ? (
                        <div class="liquidity-remove-receive-row">
                          <span class="liquidity-remove-receive-token">
                            <TokenAvatar token={poolToken0} size="sm" className="liquidity-remove-receive-avatar" />
                            <strong>{poolToken0.symbol}</strong>
                          </span>
                          <strong class="liquidity-remove-receive-amount">{removeReceiveAmount0 ?? '--'}</strong>
                        </div>
                      ) : null}
                      {poolToken1 ? (
                        <div class="liquidity-remove-receive-row">
                          <span class="liquidity-remove-receive-token">
                            <TokenAvatar token={poolToken1} size="sm" className="liquidity-remove-receive-avatar" />
                            <strong>{poolToken1.symbol}</strong>
                          </span>
                          <strong class="liquidity-remove-receive-amount">{removeReceiveAmount1 ?? '--'}</strong>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  <Button
                    variant="secondary"
                    block
                    disabled={removeLiquidityButtonState.disabled || liquiditySubmitting}
                    loading={removeLiquiditySubmitting}
                    onClick={() => void submitRemoveLiquidity()}
                  >
                    {removeLiquidityButtonState.label}
                  </Button>
                  {canBuildV4ClAction ? (
                    <Button
                      variant="secondary"
                      disabled={!props.wallet || liquiditySubmitting}
                      loading={collectFeesSubmitting}
                      onClick={() => void submitCollectFees()}
                    >
                      {collectFeesLabel}
                    </Button>
                  ) : null}
                </div>
                {shouldShowActionStatus ? <p class="liquidity-action-status">{actionStatus}</p> : null}
                {actionHash ? <p class="liquidity-action-status">{compactAddress(actionHash)}</p> : null}
                <ErrorBanner message={actionError} />
              </div>
            ) : null}
          </>
        )}
      </div>
      {TokenSelector && selectorSide ? (
        <TokenSelector
          title={selectorSide === 'tokenA' ? t('liquidity.selectTokenA') : t('liquidity.selectTokenB')}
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
          onClose={() => setSettingsOpen(false)}
          onThemeChange={props.onThemeChange ?? (() => undefined)}
          onSlippage={updateSlippageBps}
          onGasSpeedChange={gasSettings.onGasSpeedChange}
          onGasSavingChange={batchSettings.onGasSavingChange}
        />
      ) : null}
    </section>
  );
}
