import { SwapTaxDetailsView } from '../../../shared/components/swap/SwapTaxDetailsView';
import { formatPercentFromBps } from '../../../shared/format/percent';
import type { Address, PreviewQuote, Token } from '../domains/trading/types';
import '../../../shared/components/swap/swap-trade-details.css';
import './quote-details.css';
import {
  type InternalQuoteDetails,
  type QuoteResult,
} from '../domains/quotes/quote-source';
import type { HandlerTaxResult } from '../domains/handler/handler-tax';
import { dynamicSlippageSnapshot, type DynamicSlippageResolutionView } from '../domains/quotes/dynamic-slippage';
import type { AutoSlippageState } from '../features/swap/page/auto-slippage';
import { formatDisplayNumber, formatUsdAmount } from '../../../shared/format/number';
import { useEffect, useRef, useState } from 'preact/hooks';
import { unitsToDecimal } from '../../../shared/amount';
import { RoutePath } from './RoutePath';
import { PriceRefreshProgress } from './PriceRefreshProgress';
import { LoadingInline } from '../../../shared/components/LoadingInline';
import { t } from '../../../shared/i18n';
import { SwapTradeDetailsView, type SwapTradeDetailsRowView } from '../../../shared/components/swap';
import { computeExactInputAmountOutMin } from '../domains/quotes/exact-input-min-receive';
import { resolveAdditionalTokenTaxBps } from './additional-token-tax';
import {
  buildTaxBreakdownView,
  resolveAutomaticTaxSource,
  resolveTotalTaxBps,
} from './trade-tax-breakdown';
import { useTradeTransferTaxes } from './use-trade-transfer-taxes';
import { resolveThirdPartyTokenTaxBps } from '../domains/risk/risk-tax';
import { resolveInternalTradeTax } from '../domains/quotes/internal/internal-trade-tax';
import { useTaxBreakdownCache } from './use-tax-breakdown-cache';
import type { TokenRiskSummary } from '../domains/risk/token-risk-model';
import { getChainRefreshIntervalMs } from '../config/chains';
import { formatEvmTokenBalance } from '../domains/wallet/format-token-balance';

interface QuoteDetailsProps {
  chainId?: number;
  preview?: PreviewQuote;
  tokenIn?: Token;
  tokenOut?: Token;
  tokens?: Token[];
  prices?: Record<string, number>;
  priceRefreshIntervalMs?: number;
  priceRefreshKey?: number;
  slippageBps: number;
  slippageAuto?: boolean;
  slippageAutoFailed?: boolean;
  tradeState?: {
    contextKey?: string;
    tokenTaxContextKey?: string;
    exactInput: boolean;
    loading: boolean;
    baseTax?: AutoSlippageState;
    accountOutput?: DynamicSlippageResolutionView;
    account?: Address;
    tokenInRisk?: TokenRiskSummary;
    tokenOutRisk?: TokenRiskSummary;
  };
  internalDetails?: InternalQuoteDetails;
  taxDetails?: HandlerTaxResult | null;
  taxLoading?: boolean;
  quoteResult?: QuoteResult;
  onEditSlippage?: () => void;
  onOpenRouteDetails?: () => void;
}

function resolveThirdPartyTaxView(risk: TokenRiskSummary | undefined) {
  const buyTaxBps = resolveThirdPartyTokenTaxBps(risk, 'buy');
  const sellTaxBps = resolveThirdPartyTokenTaxBps(risk, 'sell');
  return buyTaxBps === undefined && sellTaxBps === undefined
    ? undefined
    : { buyTaxBps, sellTaxBps };
}

function formatUsdTokenPrice(price: number | null | undefined): string | undefined {
  if (typeof price !== 'number' || !Number.isFinite(price)) return undefined;
  return formatUsdAmount(price);
}

function parsePositiveDecimal(value: string | undefined, decimals: number): number | undefined {
  if (!value) return undefined;
  const numeric = Number.parseFloat(unitsToDecimal(value, decimals));
  return Number.isFinite(numeric) && numeric > 0 ? numeric : undefined;
}

function formatQuoteRatePrice(
  quoteResult: QuoteResult | undefined,
  priceSide: 'in' | 'out',
  tokenIn: Token | undefined,
  tokenOut: Token | undefined,
): string | undefined {
  if (!quoteResult || !tokenIn || !tokenOut) return undefined;
  const inputAmount = parsePositiveDecimal(quoteResult.inputAmount, tokenIn.decimals);
  const outputAmount = parsePositiveDecimal(quoteResult.outputAmount, tokenOut.decimals);
  if (!inputAmount || !outputAmount) return undefined;
  const ratio = priceSide === 'out' ? inputAmount / outputAmount : outputAmount / inputAmount;
  const quoteToken = priceSide === 'out' ? tokenIn : tokenOut;
  const formatted = formatDisplayNumber(ratio, 6);
  return formatted ? `${formatted} ${quoteToken.symbol}` : undefined;
}

function normalizeProgressPercent(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined;
  // 不同 quote source 可能返回比例或百分比；展示前统一成百分比。
  const percent = value > 0 && value <= 1 ? value * 100 : value;
  return Math.max(0, Math.min(100, percent));
}

function findToken(tokens: Token[] | undefined, address: string | undefined, tokenIn?: Token, tokenOut?: Token): Token | undefined {
  if (!address) return undefined;
  const normalized = address.toLowerCase();
  return [tokenIn, tokenOut, ...(tokens ?? [])].find((token) => token?.address.toLowerCase() === normalized);
}

function formatTokenUnits(value: string | undefined, token: Token | undefined, fallbackSymbol?: string): string | undefined {
  if (!value) return undefined;
  const decimal = unitsToDecimal(value, token?.decimals ?? 18);
  const formatted = formatEvmTokenBalance(decimal);
  if (!formatted) return undefined;
  return `${formatted} ${token?.symbol ?? fallbackSymbol ?? ''}`.trim();
}

function formatProtectedTokenUnits(value: string, token: Token): string {
  return `${formatEvmTokenBalance(unitsToDecimal(value, token.decimals), { rounding: 'truncate' }) ?? '0'} ${token.symbol}`;
}

function hasOnchainRouteDetails(quoteResult: QuoteResult | undefined, preview: PreviewQuote | undefined): boolean {
  return quoteResult?.presentation?.market === 'ordinary'
    && Array.isArray(preview?.route?.legs)
    && preview.route.legs.length > 0;
}

export function QuoteDetails(props: QuoteDetailsProps) {
  const { tokenIn, tokenOut } = props;
  let { preview } = props;
  if (
    preview
    && props.quoteResult?.presentation?.slippageOutputBasis !== undefined
  ) {
    try {
      preview = {
        ...preview,
        amountOutMin: computeExactInputAmountOutMin(
          BigInt(props.quoteResult.presentation.slippageOutputBasis),
          props.slippageBps,
        ).toString(),
      };
    } catch {
      // Keep the source preview when the raw quote is malformed.
    }
  }
  const [priceSide, setPriceSide] = useState<'in' | 'out'>('out');
  const minReceived =
    preview?.amountOutMin && tokenOut
      ? formatProtectedTokenUnits(preview.amountOutMin, tokenOut)
      : '--';
  const maxSpent =
    preview?.maxAmountIn && tokenIn
      ? formatProtectedTokenUnits(preview.maxAmountIn, tokenIn)
      : '--';
  const fixedSpent =
    preview?.requiredAmountIn && tokenIn
      ? formatProtectedTokenUnits(preview.requiredAmountIn, tokenIn)
      : '--';
  const onchain = Boolean(props.tradeState);
  const quoteSide = preview?.quoteSide ?? (props.tradeState?.exactInput === false ? 'EXACT_OUTPUT' : 'EXACT_INPUT');
  const onchainLoading = Boolean(props.tradeState?.loading);
  const compensatedExactOutput = quoteSide === 'EXACT_OUTPUT'
    && Boolean(preview?.requiredAmountIn);
  const limitValue = quoteSide === 'EXACT_OUTPUT'
    ? compensatedExactOutput ? fixedSpent : maxSpent
    : minReceived;
  const limitRow = preview || onchain
    ? {
        label: quoteSide === 'EXACT_OUTPUT'
          ? compensatedExactOutput ? t('Fixed payment') : t('Maximum paid')
          : t('Minimum received'),
        value: limitValue !== '--'
          ? limitValue
          : onchainLoading
            ? <LoadingInline />
            : '--',
      }
    : undefined;
  const showHandlerTax = Boolean(onchain || props.taxLoading || props.taxDetails);
  const tokenTaxScopeIdentity = props.tradeState?.tokenTaxContextKey
    ?? [props.chainId, props.tradeState?.account?.toLowerCase(),
      ...[tokenIn?.address.toLowerCase(), tokenOut?.address.toLowerCase()].sort()].join(':');
  const presentationRef = useRef({ contextKey: tokenTaxScopeIdentity, presentation: props.quoteResult?.presentation });
  if (presentationRef.current.contextKey !== tokenTaxScopeIdentity) {
    presentationRef.current = { contextKey: tokenTaxScopeIdentity, presentation: props.quoteResult?.presentation };
  }
  if (props.quoteResult?.presentation) presentationRef.current.presentation = props.quoteResult.presentation;
  // 重报价短暂无结果时仍记住市场归属，不能把已确认内盘的主币切回第三方来源。
  const presentation = presentationRef.current.presentation;
  const internal = presentation?.market === 'internal' || Boolean(props.internalDetails);
  const internalTax = internal ? resolveInternalTradeTax({
    details: props.internalDetails,
    tokenIn, tokenOut,
    tokenInRisk: props.tradeState?.tokenInRisk,
    tokenOutRisk: props.tradeState?.tokenOutRisk,
  }) : undefined;
  const totalTaxEligible = Boolean(tokenIn && tokenOut
    && presentation?.market !== 'wrap'
    && props.quoteResult?.sourceId !== 'native-wrap' && preview?.source !== 'native-wrap'
    && (onchain || preview || internal));
  const additionalTokenTaxBps = props.tradeState?.baseTax && props.tradeState.accountOutput
    ? resolveAdditionalTokenTaxBps({
        legacyAuto: props.tradeState.baseTax,
        accountOutput: props.tradeState.accountOutput,
      })
    : undefined;
  // 展开是用户的界面选择；报价金额、路线和测税状态刷新只使数据失效。
  const taxViewIdentity = [
    props.chainId,
    tokenIn?.address.toLowerCase(),
    tokenOut?.address.toLowerCase(),
    props.tradeState?.account?.toLowerCase(),
  ].join(':');
  const taxScopeIdentity = props.tradeState?.contextKey
    ?? [taxViewIdentity, quoteSide, internal ? 'internal' : 'ordinary'].join(':');
  const [taxBreakdownState, setTaxBreakdownState] = useState({
    identity: taxViewIdentity,
    expanded: false,
  });
  const taxBreakdownExpanded = taxBreakdownState.identity === taxViewIdentity
    && taxBreakdownState.expanded;
  useEffect(() => {
    setTaxBreakdownState((current) => current.identity === taxViewIdentity
      ? current
      : { identity: taxViewIdentity, expanded: false });
  }, [taxViewIdentity]);
  const transferTaxes = useTradeTransferTaxes({
    enabled: totalTaxEligible && taxBreakdownExpanded && !internal,
    chainId: props.chainId,
    account: props.tradeState?.account,
    presentation,
    scopeIdentity: tokenTaxScopeIdentity,
    tokenIn,
    tokenOut,
  });
  const baseEvidence = props.tradeState?.baseTax?.evidence
    ?? (internalTax?.totalTaxBps !== undefined ? { bps: internalTax.totalTaxBps, source: 'internal' as const }
      : !internal && props.taxDetails?.freshness !== 'stale' && props.taxDetails?.buyTaxBps != null
        ? { bps: props.taxDetails.buyTaxBps, source: 'path-simulation' as const } : undefined);
  const taxBreakdown = useTaxBreakdownCache({
    contextKey: taxScopeIdentity,
    tokenContextKey: tokenTaxScopeIdentity,
    tokenInAddress: tokenIn?.address,
    tokenOutAddress: tokenOut?.address,
    executionKey: presentation
      ? [presentation.market, presentation.revision, presentation.approvalSpender ?? ''].join(':') : undefined,
    blocked: props.tradeState?.accountOutput?.status === 'blocked',
    breakdown: buildTaxBreakdownView({
      totalTaxBps: resolveTotalTaxBps({
        baseEvidence,
        accountOutput: props.tradeState?.accountOutput,
      }),
      pathTaxBps: baseEvidence?.source === 'path-simulation' ? baseEvidence.bps : props.taxDetails?.trustedBuyTaxBps
        ?? props.taxDetails?.buyTaxBps
        ?? undefined,
      additionalTokenTaxBps,
      tokenInGoPlus: internal
        ? (internalTax?.mainSide === 'in' ? internalTax.main : internalTax?.raised)
        : resolveThirdPartyTaxView(props.tradeState?.tokenInRisk),
      tokenOutGoPlus: internal
        ? (internalTax?.mainSide === 'out' ? internalTax.main : internalTax?.raised)
        : resolveThirdPartyTaxView(props.tradeState?.tokenOutRisk),
      tokenInTransfer: internal ? undefined : transferTaxes.tokenIn,
      tokenOutTransfer: internal ? undefined : transferTaxes.tokenOut,
    }),
  });
  const visibleAdditionalTokenTaxBps = taxBreakdown.additionalTokenTaxBps;
  const additionalTokenTaxLoading = visibleAdditionalTokenTaxBps === undefined
    && props.tradeState?.accountOutput?.status === 'pending';
  const showAdditionalTokenTax = visibleAdditionalTokenTaxBps !== undefined || additionalTokenTaxLoading || totalTaxEligible;
  const simulatorTaxBps = props.taxDetails?.freshness === 'stale'
    ? undefined
    : props.taxDetails?.trustedBuyTaxBps ?? props.taxDetails?.buyTaxBps ?? undefined;
  const automaticTaxSource = resolveAutomaticTaxSource({
    baseEvidence,
    autoActive: Boolean(props.slippageAuto || props.slippageAutoFailed),
    legacyAvailable: props.tradeState?.baseTax?.available,
    accountOutput: props.tradeState?.accountOutput,
    simulatorAvailable: !internal && (baseEvidence?.source === 'path-simulation'
      || (props.taxDetails?.status === 'success' && simulatorTaxBps !== undefined)),
    internalAvailable: internal && baseEvidence?.source === 'internal',
  });
  const pathTaxLabel = `${tokenIn?.symbol ?? 'A'} → ${tokenOut?.symbol ?? 'B'}`;
  const hasTradeDetails = Boolean(preview || props.internalDetails);
  const hasExpandedDetails = Boolean(
    onchain
    || hasTradeDetails
    || showHandlerTax
    || internal
    || showAdditionalTokenTax,
  );
  const routePathHasProtocolBadges = Boolean(preview?.route?.protocols?.length && preview?.route?.path?.length);
  const isNativeWrapQuote = props.quoteResult?.sourceId === 'native-wrap' || preview?.source === 'native-wrap';
  const routePathProtocols = routePathHasProtocolBadges ? preview?.route?.protocols : undefined;
  const priceToken = priceSide === 'in' ? tokenIn : tokenOut;
  const priceRefreshIntervalMs = props.priceRefreshIntervalMs
    ?? (props.chainId !== undefined ? getChainRefreshIntervalMs(props.chainId) : undefined);
  const usdPriceText = priceToken ? formatUsdTokenPrice(props.prices?.[priceToken.address.toLowerCase()]) : undefined;
  const priceText =
    usdPriceText ?? formatQuoteRatePrice(props.quoteResult, priceSide, tokenIn, tokenOut) ?? '--';
  const priceValue = priceText === '--' && onchainLoading ? <LoadingInline /> : priceText;
  const progressPercent = normalizeProgressPercent(props.internalDetails?.progressRate);
  const availableToken = findToken(props.tokens, props.internalDetails?.availableTokenAddress, tokenIn, tokenOut);
  const raisedToken = findToken(props.tokens, props.internalDetails?.raisedTokenAddress, tokenIn, tokenOut);
  const availableText = formatTokenUnits(
    props.internalDetails?.availableAmount,
    availableToken,
    props.internalDetails?.availableSymbol,
  );
  const raisedText = formatTokenUnits(props.internalDetails?.raisedAmount, raisedToken, props.internalDetails?.raisedSymbol);
  const saleRaisedText = formatTokenUnits(
    props.internalDetails?.saleRaisedAmount,
    raisedToken,
    props.internalDetails?.raisedSymbol,
  );
  const showRouteDetails = Boolean(props.onOpenRouteDetails && hasOnchainRouteDetails(props.quoteResult, preview));
  const hasRoutePath = Boolean(preview?.route?.path?.length);
  const detailRows: SwapTradeDetailsRowView[] = [];
  if (availableText) {
    detailRows.push({ id: 'available-for-sale', label: t('Available for sale'), value: availableText });
  }
  if (raisedText) {
    detailRows.push({
      id: 'raised-amount',
      label: t('Raised amount'),
      value: saleRaisedText ? `${raisedText} / ${saleRaisedText}` : raisedText,
    });
  }
  if (limitRow) {
    detailRows.push({ id: 'quote-limit', label: limitRow.label, value: limitRow.value });
  }
  const inputCostBps = props.tradeState?.accountOutput ? dynamicSlippageSnapshot(props.tradeState.accountOutput)?.inputCostBps : undefined;
  if (inputCostBps !== undefined) {
    detailRows.push({ id: 'input-cost', label: t('Additional input cost'), value: formatPercentFromBps(inputCostBps) });
  }
  const taxRows = <SwapTaxDetailsView
    showPathTax={!internal}
    showHandlerTax={showHandlerTax}
    showAdditionalTokenTax={showAdditionalTokenTax}
    totalTaxVisible={totalTaxEligible}
    breakdown={taxBreakdown}
    source={automaticTaxSource}
    tokenInSymbol={tokenIn?.symbol}
    tokenOutSymbol={tokenOut?.symbol}
    pathLabel={pathTaxLabel}
    taxBreakdownExpanded={taxBreakdownExpanded}
    onToggle={() => setTaxBreakdownState({ identity: taxViewIdentity, expanded: !taxBreakdownExpanded })}
    taxLoading={props.taxLoading}
    taxDetails={props.taxDetails}
    additionalTaxBps={visibleAdditionalTokenTaxBps}
    additionalTokenTaxLoading={additionalTokenTaxLoading}
    onchain={onchain}
    onchainLoading={onchainLoading}
  />;

  useEffect(() => {
    setPriceSide('out');
  }, [tokenIn?.address, tokenOut?.address]);

  return (
    <SwapTradeDetailsView
      priceText={priceToken ? <>1 {priceToken.symbol} = {priceValue}</> : onchainLoading ? <LoadingInline /> : '--'}
      priceRefresh={
        priceRefreshIntervalMs && priceToken ? (
          <PriceRefreshProgress key={props.priceRefreshKey ?? 0} intervalMs={priceRefreshIntervalMs} />
        ) : undefined
      }
      slippageText={formatPercentFromBps(props.slippageBps)}
      showSlippage={!isNativeWrapQuote}
      slippageAuto={props.slippageAuto}
      slippageAutoFailed={props.slippageAutoFailed}
      expanded={hasExpandedDetails}
      taxRows={taxRows}
      progress={
        progressPercent !== undefined
          ? { label: t('Progress'), text: `${formatDisplayNumber(progressPercent, 2)}%`, percent: progressPercent }
          : undefined
      }
      rows={detailRows}
      route={
        onchain || hasTradeDetails
          ? {
              label: t('Swap path'),
              content: hasRoutePath || !onchain
                ? (
                    <RoutePath
                      chainId={props.chainId}
                      path={preview?.route?.path}
                      protocols={routePathProtocols}
                      tokenIn={tokenIn}
                      tokenOut={tokenOut}
                      tokens={props.tokens}
                    />
                  )
                : onchainLoading
                  ? <LoadingInline />
                  : '--',
              onOpenDetails: showRouteDetails ? props.onOpenRouteDetails : undefined,
            }
          : undefined
      }
      onSwitchPrice={() => setPriceSide((side) => (side === 'out' ? 'in' : 'out'))}
      onEditSlippage={isNativeWrapQuote ? undefined : props.onEditSlippage}
    />
  );
}
