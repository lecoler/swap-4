import { useEffect, useMemo, useState } from 'preact/hooks';
import { getPoolAsset } from '../../assets/asset-manifest';
import { getChain, ZERO_ADDRESS } from '../../config/chains';
import { getEnv } from '../../config/env';
import { formatOnChainError } from '../../errors/onchain-error';
import { SelectControl } from '../../components/SelectControl';
import { TokenSelectButton } from '../../components/TokenSelectButton';
import { TokenAvatar } from '../../components/TokenAvatar';
import { AmountBox } from '../../components/AmountBox';
import { Button } from '../../components/Button';
import { ErrorBanner } from '../../components/ErrorBanner';
import { LoadingInline } from '../../components/LoadingInline';
import { formatDisplayNumber } from '../../format/number';
import { useTokenPricePolling, PRICE_ACTIVE_POLL_INTERVAL_MS, PRICE_IDLE_POLL_INTERVAL_MS } from '../../hooks/useTokenPricePolling';
import { t } from '../../i18n';
import { loadLiquidityAdapter } from '../../liquidity/adapters/liquidity-adapter-registry';
import { getLiquidityDexConfigs } from '../../liquidity/config/dex-config';
import { isAmountGreaterThanBalance } from '../../liquidity/amount-guard';
import { getFullRangeTicks, priceToUsableTick } from '../../liquidity/math/ticks';
import { encodeInitialSqrtPriceX96, sortV3Tokens } from '../../liquidity/math/v3-price';
import { GeckoTerminalClient } from '../../market/geckoterminal';
import { calculateUsdValuation, type ValuationResult } from '../../market/usd-valuation';
import { RouteFiClient } from '../../routefi/client';
import type { Token } from '../../routefi/types';
import { decimalToUnits, limitDecimalPlaces, percentDecimalAmount, unitsToDecimal } from '../../swap/amount';
import { compactAddress } from '../../tokens/address-format';
import { getCommonTokens } from '../../tokens/common-tokens';
import { getCustomTokens, saveCustomToken } from '../../tokens/custom-tokens';
import { loadTokenList } from '../../tokens/load-token-list';
import { applyTokenPairSelection } from '../../tokens/token-pair-selection';
import { getCachedBackendTokens } from '../../tokens/token-list-cache';
import { buildTokenRegistry } from '../../tokens/token-registry';
import { useLazyComponent } from '../../hooks/useLazyComponent';
import type { LiquidityDexType, LiquidityFeeTier, LiquidityPoolLookupResult, LiquidityTxPlan, LiquidityUserPositionResult } from '../../liquidity/types';
import type { LiquidityApprovalRequest } from '../../liquidity/liquidity-transactions';
import type { WalletState } from '../../wallet/wallet-types';

interface LiquidityPageProps {
  chainId: number;
  wallet?: WalletState;
}

type LiquidityTokenSide = 'tokenA' | 'tokenB';
type LiquidityTab = 'manage' | 'add';

interface PendingAddLiquidityApproval {
  tx: LiquidityTxPlan;
  approvalTxs: LiquidityTxPlan[];
  approvalSymbols: string[];
  approvalsConfirmed: boolean;
}

const env = getEnv();
const routeFi = new RouteFiClient(env.routeFiBaseUrl);
const gecko = new GeckoTerminalClient(env.geckoTerminalBaseUrl);
const loadTokenSelector = () => import('../../components/TokenSelector').then((module) => module.TokenSelector);

function isNativeToken(token: Token): boolean {
  return token.address.toLowerCase() === ZERO_ADDRESS;
}

function toPercentBps(value: string): number {
  const percent = Number(value);
  return Math.round(Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0)) * 100);
}

function normalizePercentValue(value: string): number {
  const percent = Number(value);
  if (!Number.isFinite(percent)) return 0;
  return Math.max(0, Math.min(100, percent));
}

function formatPercentValue(value: string): string {
  const percent = normalizePercentValue(value);
  return `${Number.isInteger(percent) ? percent.toString() : formatDisplayNumber(percent, 2)}%`;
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

function safeDecimalToUnits(value: string, decimals: number): string | undefined {
  if (!value.trim()) return undefined;
  try {
    return decimalToUnits(value, decimals);
  } catch {
    return undefined;
  }
}

function isPositiveUnits(value: string | undefined): boolean {
  if (!value) return false;
  try {
    return BigInt(value) > 0n;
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

function formatRawTokenAmount(rawAmount: string | undefined, token: Token | undefined): string | undefined {
  if (!rawAmount || !token) return undefined;
  return formatDisplayNumber(unitsToDecimal(rawAmount, token.decimals), 6);
}

function formatTokenAmount(rawAmount: string | undefined, token: Token | undefined): string | undefined {
  const amount = formatRawTokenAmount(rawAmount, token);
  if (!amount || !token) return undefined;
  return `${amount} ${token.symbol}`;
}

function formatPercentTokenAmount(rawAmount: string | undefined, token: Token | undefined, percentBps: number): string | undefined {
  if (!rawAmount || !token) return undefined;
  const amount = percentOf(BigInt(rawAmount), percentBps).toString();
  return formatDisplayNumber(unitsToDecimal(amount, token.decimals), 6);
}

function getPoolReserveForToken(
  pool: LiquidityPoolLookupResult | undefined,
  token: Token | undefined,
  wrappedNative?: string,
): string | undefined {
  if (!pool || pool.status !== 'exists' || !token) return undefined;
  if (matchesPoolAddress(token, pool.token0, wrappedNative)) return pool.reserve0;
  if (matchesPoolAddress(token, pool.token1, wrappedNative)) return pool.reserve1;
  return undefined;
}

function calculateV2CounterAmount(options: {
  value: string;
  inputToken: Token;
  outputToken: Token;
  inputReserve?: string;
  outputReserve?: string;
}): string | undefined {
  if (!options.value.trim()) return '';
  if (!options.inputReserve || !options.outputReserve) return undefined;
  const inputReserve = BigInt(options.inputReserve);
  const outputReserve = BigInt(options.outputReserve);
  if (inputReserve <= 0n || outputReserve <= 0n) return undefined;
  const inputUnits = BigInt(decimalToUnits(options.value, options.inputToken.decimals));
  const outputUnits = (inputUnits * outputReserve) / inputReserve;
  // V2 已有池子按当前储备比例补齐另一侧，避免用户误以为标准 V2 支持单边添加。
  return limitDecimalPlaces(unitsToDecimal(outputUnits.toString(), options.outputToken.decimals), options.outputToken.decimals);
}

function calculateInitialPrice(baseAmount: string, quoteAmount: string): string | undefined {
  const base = Number(baseAmount);
  const quote = Number(quoteAmount);
  if (!Number.isFinite(base) || !Number.isFinite(quote) || base <= 0 || quote <= 0) return undefined;
  return formatDisplayNumber(quote / base, 6);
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

function getDexVersionLabel(dexType: LiquidityDexType): string {
  return dexType.endsWith('-v4') ? 'V4' : dexType.endsWith('-v3') ? 'V3' : 'V2';
}

function uniqueApprovalSymbols(approvals: LiquidityApprovalRequest[], tokenA: Token, tokenB: Token): string[] {
  const symbols: string[] = [];
  for (const approval of approvals) {
    const token = [tokenA, tokenB].find((item) => item.address.toLowerCase() === approval.token.toLowerCase());
    if (token && !symbols.includes(token.symbol)) symbols.push(token.symbol);
  }
  return symbols;
}

export function LiquidityPage(props: LiquidityPageProps) {
  const { chainId } = props;
  const dexConfigs = useMemo(() => getLiquidityDexConfigs(chainId), [chainId]);
  const firstEnabled = dexConfigs.find((config) => config.enabled);
  const [dexType, setDexType] = useState<LiquidityDexType | ''>(() => firstEnabled?.dexType ?? '');
  const [feeTier, setFeeTier] = useState<string>(() => firstEnabled?.feeTiers?.[0] ? getFeeTierValue(firstEnabled.feeTiers[0]) : '');
  const [tokens, setTokens] = useState<Token[]>(() =>
    buildTokenRegistry(chainId, getCachedBackendTokens(chainId) ?? getCommonTokens(chainId), getCustomTokens(chainId)).tokens,
  );
  const [tokenA, setTokenA] = useState<Token>();
  const [tokenB, setTokenB] = useState<Token>();
  const [tokenABalance, setTokenABalance] = useState<string>();
  const [tokenBBalance, setTokenBBalance] = useState<string>();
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
  const [binCountXInput, setBinCountXInput] = useState('2');
  const [binCountYInput, setBinCountYInput] = useState('2');
  const [binIdSlippageInput, setBinIdSlippageInput] = useState('0');
  const [binInitialActiveIdInput, setBinInitialActiveIdInput] = useState('8388608');
  const [binTokenIdsInput, setBinTokenIdsInput] = useState('');
  const [actionStatus, setActionStatus] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionHash, setActionHash] = useState('');
  const [queryKey, setQueryKey] = useState('');
  const [activeTab, setActiveTab] = useState<LiquidityTab>('manage');
  const [pendingAddLiquidityApproval, setPendingAddLiquidityApproval] = useState<PendingAddLiquidityApproval>();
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
  const TokenSelector = useLazyComponent(selectorSide !== null, loadTokenSelector);
  const currentQueryKey = `${chainId}:${dexType}:${feeTier}:${tokenA?.address ?? ''}:${tokenB?.address ?? ''}`;
  const hasLiquidityAmount = Boolean((amountA && Number(amountA) > 0) || (amountB && Number(amountB) > 0));
  const liquidityValuation: ValuationResult | undefined = useMemo(() => {
    if (!tokenA || !tokenB) return undefined;
    return calculateUsdValuation({
      tokenIn: tokenA,
      tokenOut: tokenB,
      amountInUnits: safeDecimalToUnits(amountA, tokenA.decimals),
      amountOutUnits: safeDecimalToUnits(amountB, tokenB.decimals),
      prices,
    });
  }, [amountA, amountB, prices, tokenA, tokenB]);
  const liquidityPricePollIntervalMs = hasLiquidityAmount ? PRICE_ACTIVE_POLL_INTERVAL_MS : PRICE_IDLE_POLL_INTERVAL_MS;

  const dexOptions = dexConfigs.filter((config) => config.enabled).map((config) => {
    const asset = getPoolAsset(config.label);
    return {
      value: config.dexType,
      label: getDexVersionLabel(config.dexType),
      ariaLabel: config.label,
      iconAlt: asset?.label,
      iconSrc: asset?.src,
    };
  });
  const feeOptions = selectedConfig?.feeTiers?.map((tier) => ({
    value: getFeeTierValue(tier),
    label: tier.label,
  })) ?? [];
  const selectedDexOption = dexOptions.find((option) => option.value === dexType);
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

  useTokenPricePolling({
    enabled: activeTab === 'add' && Boolean(tokenA || tokenB),
    client: gecko,
    network: getChain(chainId).geckoNetwork,
    tokens: [tokenA, tokenB],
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
    setTickLowerInput('');
    setTickUpperInput('');
    setPriceLowerInput('');
    setPriceUpperInput('');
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
    setActionStatus('');
    setActionError('');
    setActionHash('');
    setPendingAddLiquidityApproval(undefined);
    setPoolLookup({ loading: false });
    setPositionLookup({ loading: false });
    setQueryKey('');
  }, [chainId, dexType, feeTier, tokenA, tokenB]);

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
  ]);

  useEffect(() => {
    let ignore = false;
    setTokens(buildTokenRegistry(chainId, getCachedBackendTokens(chainId) ?? getCommonTokens(chainId), getCustomTokens(chainId)).tokens);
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
    setTokenABalance(undefined);
    setTokenBBalance(undefined);
    if (!props.wallet?.account) {
      return () => {
        ignore = true;
      };
    }

    const loadBalances = async () => {
      try {
        const { readTokenBalance } = await import('../../wallet/balances');
        const [nextTokenABalance, nextTokenBBalance] = await Promise.all([
          tokenA ? readTokenBalance(props.wallet!.account, tokenA) : Promise.resolve(undefined),
          tokenB ? readTokenBalance(props.wallet!.account, tokenB) : Promise.resolve(undefined),
        ]);
        if (!ignore) {
          setTokenABalance(nextTokenABalance);
          setTokenBBalance(nextTokenBBalance);
        }
      } catch {
        if (!ignore) {
          setTokenABalance(undefined);
          setTokenBBalance(undefined);
        }
      }
    };

    void loadBalances();
    return () => {
      ignore = true;
    };
  }, [props.wallet, tokenA, tokenB]);

  useEffect(() => {
    let ignore = false;
    const lookupKey = activeTab === 'add' ? currentQueryKey : queryKey;
    if (!lookupKey || lookupKey !== currentQueryKey || !dexType || !tokenA || !tokenB) {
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
  }, [activeTab, chainId, currentQueryKey, dexType, feeTier, queryKey, selectedFeeTier?.fee, selectedFeeTier?.poolKind, tokenA, tokenB]);

  useEffect(() => {
    let ignore = false;
    if (activeTab !== 'manage' || !queryKey || queryKey !== currentQueryKey || !props.wallet?.account || !dexType || !tokenA || !tokenB || poolLookup.result?.status !== 'exists') {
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
  }, [activeTab, binTokenIdsInput, chainId, currentQueryKey, dexType, feeTier, poolLookup.result?.poolAddress, poolLookup.result?.status, props.wallet, queryKey, selectedPositionId, selectedFeeTier?.poolKind, tokenA, tokenB]);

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
  const canManageLiquidity = canBuildV2Action || canBuildV3Action || canBuildV4Action;
  const canAddLiquidity =
    canBuildV2Action ||
    (canBuildV3Action && (poolLookup.result?.status === 'exists' || poolLookup.result?.status === 'missing')) ||
    (canBuildV4Action && (poolLookup.result?.status === 'exists' || poolLookup.result?.status === 'missing'));
  const v3PoolNeedsInitialization = canBuildV3Action && poolLookup.result?.status === 'missing';
  const v4PoolNeedsInitialization = canBuildV4Action && poolLookup.result?.status === 'missing';
  const v2PoolNeedsInitialization = canBuildV2Action && poolLookup.result?.status === 'missing';
  const amountARawForSubmit = tokenA ? safeDecimalToUnits(amountA, tokenA.decimals) : undefined;
  const amountBRawForSubmit = tokenB ? safeDecimalToUnits(amountB, tokenB.decimals) : undefined;
  const hasLiquidityAmounts = Boolean(amountA.trim() && amountB.trim());
  const hasValidLiquidityAmounts = isPositiveUnits(amountARawForSubmit) && isPositiveUnits(amountBRawForSubmit);
  const hasInsufficientLiquidityBalance =
    hasValidLiquidityAmounts &&
    (isAmountGreaterThanBalance(amountA, tokenABalance, tokenA?.decimals) || isAmountGreaterThanBalance(amountB, tokenBBalance, tokenB?.decimals));
  const missingInitialPrice = Boolean((v3PoolNeedsInitialization || (v4PoolNeedsInitialization && canBuildV4ClAction)) && !initialPriceInput.trim());
  const addLiquidityButtonState = (() => {
    if (!tokenA || !tokenB || !dexType) return { disabled: true, label: t('liquidity.submitSelectToken') };
    if (!hasLiquidityAmounts) return { disabled: true, label: t('liquidity.submitInputAmount') };
    if (!hasValidLiquidityAmounts) return { disabled: true, label: t('liquidity.submitInvalidAmount') };
    if (!props.wallet) return { disabled: true, label: t('liquidity.submitConnectWallet') };
    if (hasInsufficientLiquidityBalance) return { disabled: true, label: t('liquidity.submitInsufficientBalance') };
    if (poolLookup.loading) return { disabled: true, label: t('liquidity.checkingPair') };
    if (!canAddLiquidity) return { disabled: true, label: t('liquidity.unavailable') };
    if (missingInitialPrice) return { disabled: true, label: t('liquidity.initialPriceRequired') };
    return {
      disabled: false,
      label: poolLookup.result?.status === 'missing' ? t('liquidity.addNewLiquidity') : t('liquidity.addLiquidity'),
    };
  })();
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
  const v2InitialPriceAtoB = v2PoolNeedsInitialization ? calculateInitialPrice(amountA, amountB) : undefined;
  const v2InitialPriceBtoA = v2PoolNeedsInitialization ? calculateInitialPrice(amountB, amountA) : undefined;
  const poolToken0 = getPoolToken(poolLookup.result?.token0, tokenA, tokenB, selectedConfig?.wrappedNative);
  const poolToken1 = getPoolToken(poolLookup.result?.token1, tokenA, tokenB, selectedConfig?.wrappedNative);
  const tokenAReserve = getPoolReserveForToken(poolLookup.result, tokenA, selectedConfig?.wrappedNative);
  const tokenBReserve = getPoolReserveForToken(poolLookup.result, tokenB, selectedConfig?.wrappedNative);
  const withdrawable0 = formatTokenAmount(positionLookup.result?.withdrawable0, poolToken0);
  const withdrawable1 = formatTokenAmount(positionLookup.result?.withdrawable1, poolToken1);
  const priceRangeLabel = v3SortedTokens
    ? t('liquidity.v3PriceRangeLabel', {
        token0: v3SortedTokens.token0.symbol,
        token1: v3SortedTokens.token1.symbol,
      })
    : t('liquidity.v3PriceRange');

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
  const liquiditySubmitting =
    actionStatus === t('liquidity.submitting') ||
    actionStatus === t('liquidity.approvingTokens') ||
    actionStatus === t('liquidity.initializingPool') ||
    actionStatus === t('liquidity.burningEmptyPosition');
  const shouldShowActionStatus = Boolean(actionStatus && !liquiditySubmitting);
  const removePercentValue = normalizePercentValue(removePercent);
  const removePercentBps = toPercentBps(removePercent);
  const hasValidRemovePercent = removePercentBps > 0;
  const removeReceiveAmount0 = formatPercentTokenAmount(positionLookup.result?.withdrawable0, poolToken0, removePercentBps);
  const removeReceiveAmount1 = formatPercentTokenAmount(positionLookup.result?.withdrawable1, poolToken1, removePercentBps);
  const hasExistingPosition = Boolean(positionLookup.result?.hasPosition);
  const needsManualPositionLookup = canBuildV4ClAction || canBuildBinAction;
  const showRemoveLiquidityCard = Boolean(poolLookup.result?.status === 'exists' && canManageLiquidity && (hasExistingPosition || needsManualPositionLookup));
  const showAddLiquidityShortcut = Boolean(
    props.wallet &&
    poolLookup.result?.status === 'exists' &&
    canManageLiquidity &&
    !needsManualPositionLookup &&
    !positionLookup.loading &&
    !positionLookup.error &&
    !hasExistingPosition,
  );
  const removeLiquidityButtonState = (() => {
    if (!tokenA || !tokenB || !dexType) return { disabled: true, label: t('liquidity.submitSelectToken') };
    if (!props.wallet) return { disabled: true, label: t('liquidity.submitConnectWallet') };
    if (poolLookup.loading) return { disabled: true, label: t('liquidity.checkingPair') };
    if (positionLookup.loading) return { disabled: true, label: t('liquidity.checkingPosition') };
    if (!canManageLiquidity || poolLookup.result?.status !== 'exists') return { disabled: true, label: t('liquidity.unavailable') };
    if (!positionLookup.result?.hasPosition) return { disabled: true, label: t('liquidity.removeNoPosition') };
    if (!hasValidRemovePercent) return { disabled: true, label: t('liquidity.removeInvalidPercent') };
    if ((canBuildV3Action || canBuildV4ClAction) && !selectedPositionId) {
      return { disabled: true, label: t('liquidity.removeSelectPosition') };
    }
    if (canBuildPancakeV4Action && selectedFeeTier?.poolKind === 'Bin' && !positionLookup.result?.binAmounts?.length) {
      return { disabled: true, label: t('liquidity.removeInputBinTokenIds') };
    }
    return { disabled: false, label: t('liquidity.removeLiquidity') };
  })();
  const canQueryPair = Boolean(dexType && tokenA && tokenB && tokenA.address.toLowerCase() !== tokenB.address.toLowerCase());
  const hasQueryState = Boolean(activeTab === 'manage' && queryKey && queryKey === currentQueryKey && (poolLookup.loading || poolLookup.result || poolLookup.error));

  const updateLiquidityAmount = (side: LiquidityTokenSide, value: string) => {
    setLiquidityEditedSide(side);
    if (side === 'tokenA') setAmountA(value);
    if (side === 'tokenB') setAmountB(value);
  };

  const queryPair = () => {
    setActionStatus('');
    setActionError('');
    setActionHash('');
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

  const submitAddLiquidity = async () => {
    if (!props.wallet || !tokenA || !tokenB || !dexType || !amountA || !amountB) {
      setActionError(t('liquidity.actionMissingInput'));
      return;
    }
    if (hasInsufficientLiquidityBalance) {
      setActionError(t('liquidity.submitInsufficientBalance'));
      return;
    }
    if (pendingAddLiquidityApproval) {
      setActionError('');
      setActionHash('');
      try {
        const { submitLiquidityApprovalTxs, submitLiquidityTx } = await import('../../liquidity/liquidity-transactions');
        if (!pendingAddLiquidityApproval.approvalsConfirmed) {
          setActionStatus(t('liquidity.approvingTokens'));
          await submitLiquidityApprovalTxs(props.wallet, pendingAddLiquidityApproval.approvalTxs);
          setPendingAddLiquidityApproval({
            ...pendingAddLiquidityApproval,
            approvalsConfirmed: true,
          });
          setActionStatus('');
          return;
        }
        setActionStatus(t('liquidity.submitting'));
        const txHash = await submitLiquidityTx(props.wallet, pendingAddLiquidityApproval.tx);
        setPendingAddLiquidityApproval(undefined);
        setActionHash(txHash);
        setActionStatus(t('liquidity.submitted'));
      } catch (error) {
        setActionStatus('');
        setActionError(formatOnChainError(error, t('liquidity.actionFailed')));
      }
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
      const { resolveLiquidityApprovalTxs, submitLiquidityTx, submitLiquidityTxAndWait } = await import('../../liquidity/liquidity-transactions');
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
      const approvals = buildAddLiquidityApprovals();
      const approvalTxs = await resolveLiquidityApprovalTxs(props.wallet, approvals);
      if (approvalTxs.length) {
        const { submitAtomicBatchIfAvailable } = await import('../../wallet/tx-batch');
        const batchResult = await submitAtomicBatchIfAvailable(props.wallet, [...approvalTxs, tx]);
        if (batchResult.submitted) {
          if (batchResult.txHash) setActionHash(batchResult.txHash);
          setActionStatus(t('liquidity.submitted'));
          return;
        }
        setPendingAddLiquidityApproval({
          tx,
          approvalTxs,
          approvalSymbols: uniqueApprovalSymbols(approvals, tokenA, tokenB),
          approvalsConfirmed: false,
        });
        setActionStatus('');
        return;
      }
      const txHash = await submitLiquidityTx(props.wallet, tx);
      setActionHash(txHash);
      setActionStatus(t('liquidity.submitted'));
    } catch (error) {
      setActionStatus('');
      setActionError(formatOnChainError(error, t('liquidity.actionFailed')));
    }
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
      const { submitLiquidityTx, submitLiquidityTxWithApprovals, submitLiquidityTxWithApprovalsAndWait } = await import('../../liquidity/liquidity-transactions');
      const lpBalance = BigInt(positionLookup.result?.lpBalance ?? '0');
      const approvals = selectedConfig?.router && poolLookup.result?.poolAddress
        ? [{ token: poolLookup.result.poolAddress, spender: selectedConfig.router, amount: percentOf(lpBalance, percentBps) }]
        : [];
      const shouldAutoBurnEmptyPosition = percentBps === 10_000 && Boolean(selectedPositionId) && (canBuildV3Action || canBuildV4ClAction);
      const result = shouldAutoBurnEmptyPosition
        ? await submitLiquidityTxWithApprovalsAndWait(props.wallet, tx, approvals)
        : await submitLiquidityTxWithApprovals(props.wallet, tx, approvals);
      setActionHash(result.txHash);
      if (shouldAutoBurnEmptyPosition) {
        try {
          const burnTx = await adapter.buildBurnPositionTx?.({
            chainId,
            dexType,
            tokenA,
            tokenB,
            fee: selectedFeeTier?.fee,
            poolKind: selectedFeeTier?.poolKind,
            account: props.wallet.account,
            positionId: selectedPositionId,
          });
          if (burnTx) {
            setActionStatus(t('liquidity.burningEmptyPosition'));
            const burnHash = await submitLiquidityTx(props.wallet, burnTx);
            setActionHash(burnHash);
          }
        } catch {
          // 撤出 100% 已经成功时，空仓位清理只是附加动作，失败不覆盖主流程结果。
        }
      }
      setActionStatus(t('liquidity.submitted'));
    } catch (error) {
      setActionStatus('');
      setActionError(formatOnChainError(error, t('liquidity.actionFailed')));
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
      setActionError(formatOnChainError(error, t('liquidity.actionFailed')));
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
      setActionError(formatOnChainError(error, t('liquidity.actionFailed')));
    }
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

  const importToken = (token: Token) => {
    const nextCustomTokens = saveCustomToken(token);
    const baseTokens = tokens.filter((item) => !item.imported);
    setTokens(buildTokenRegistry(chainId, baseTokens, nextCustomTokens).tokens);
  };

  return (
    <section class="liquidity-page" aria-label={t('liquidity.title')}>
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
      <div class="liquidity-panel">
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

        {activeTab === 'add' ? (
          <div class="liquidity-action-card liquidity-action-page">
            {tokenA && tokenB && dexType ? (
              <div class="liquidity-action-section">
                {poolLookup.loading ? (
                  <p class="liquidity-status-line">
                    <LoadingInline label={t('liquidity.checkingPair')} />
                    <span>{t('liquidity.checkingPair')}</span>
                  </p>
                ) : poolLookup.error ? (
                  <p class="liquidity-action-hint">{poolLookup.error}</p>
                ) : null}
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
                <div class="liquidity-amount-stack">
                  <AmountBox
                    label={tokenA.symbol}
                    amount={amountA}
                    token={tokenA}
                    balance={tokenABalance}
                    usd={liquidityValuation?.amountInUsd}
                    onAmount={(value) => updateLiquidityAmount('tokenA', value)}
                    onToken={() => setSelectorSide('tokenA')}
                    onQuick={(percent) => quickLiquidityAmount('tokenA', percent)}
                  />
                  <AmountBox
                    label={tokenB.symbol}
                    amount={amountB}
                    token={tokenB}
                    balance={tokenBBalance}
                    usd={liquidityValuation?.amountOutUsd}
                    onAmount={(value) => updateLiquidityAmount('tokenB', value)}
                    onToken={() => setSelectorSide('tokenB')}
                    onQuick={(percent) => quickLiquidityAmount('tokenB', percent)}
                  />
                </div>
                {tokenA && tokenB && v2InitialPriceAtoB && v2InitialPriceBtoA ? (
                  <div class="liquidity-initial-price-preview">
                    <span class="liquidity-initial-price-title">{t('liquidity.initialPricePreviewTitle')}</span>
                    <div class="liquidity-initial-price-row">
                      <span>{t('liquidity.initialPricePreviewLine', { base: tokenA.symbol })}</span>
                      <strong>{`${v2InitialPriceAtoB} ${tokenB.symbol}`}</strong>
                    </div>
                    <div class="liquidity-initial-price-row">
                      <span>{t('liquidity.initialPricePreviewLine', { base: tokenB.symbol })}</span>
                      <strong>{`${v2InitialPriceBtoA} ${tokenA.symbol}`}</strong>
                    </div>
                  </div>
                ) : null}
                <Button
                  variant="primary"
                  block
                  disabled={effectiveAddLiquidityButtonState.disabled}
                  loading={liquiditySubmitting}
                  onClick={() => void submitAddLiquidity()}
                >
                  {effectiveAddLiquidityButtonState.label}
                </Button>
              </div>
            ) : (
              <div class="liquidity-action-section">
                <p>{t('liquidity.queryMissingInput')}</p>
                <Button
                  variant="primary"
                  block
                  disabled={effectiveAddLiquidityButtonState.disabled}
                  loading={liquiditySubmitting}
                  onClick={() => void submitAddLiquidity()}
                >
                  {effectiveAddLiquidityButtonState.label}
                </Button>
              </div>
            )}
            {shouldShowActionStatus ? <p class="liquidity-action-status">{actionStatus}</p> : null}
            {actionHash ? <p class="liquidity-action-status">{compactAddress(actionHash)}</p> : null}
            <ErrorBanner message={actionError} />
          </div>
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
                  {removeReceiveAmount0 || removeReceiveAmount1 ? (
                    <div class="liquidity-remove-receive">
                      <span class="liquidity-remove-receive-title">{t('liquidity.removeReceiveTitle')}</span>
                      {poolToken0 && removeReceiveAmount0 ? (
                        <div class="liquidity-remove-receive-row">
                          <span class="liquidity-remove-receive-token">
                            <TokenAvatar token={poolToken0} size="sm" className="liquidity-remove-receive-avatar" />
                            <strong>{poolToken0.symbol}</strong>
                          </span>
                          <strong class="liquidity-remove-receive-amount">{removeReceiveAmount0}</strong>
                        </div>
                      ) : null}
                      {poolToken1 && removeReceiveAmount1 ? (
                        <div class="liquidity-remove-receive-row">
                          <span class="liquidity-remove-receive-token">
                            <TokenAvatar token={poolToken1} size="sm" className="liquidity-remove-receive-avatar" />
                            <strong>{poolToken1.symbol}</strong>
                          </span>
                          <strong class="liquidity-remove-receive-amount">{removeReceiveAmount1}</strong>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  <Button
                    variant="secondary"
                    block
                    disabled={removeLiquidityButtonState.disabled}
                    loading={liquiditySubmitting}
                    onClick={() => void submitRemoveLiquidity()}
                  >
                    {removeLiquidityButtonState.label}
                  </Button>
                  {canBuildV3Action || canBuildV4ClAction ? (
                    <button class="button secondary" type="button" disabled={!props.wallet} onClick={() => void submitCollectFees()}>
                      {props.wallet ? t('liquidity.collectFees') : t('swap.submitConnectWallet')}
                    </button>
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
    </section>
  );
}
