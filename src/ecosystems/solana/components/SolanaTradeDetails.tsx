import { useEffect, useState } from 'preact/hooks';
import '../../../styles/dialog-extras.css';
import { SwapTradeDetailsView, type SwapTradeDetailsRowView } from '../../../shared/components/swap';
import { formatDisplayNumber, formatUsdAmount } from '../../../shared/format/number';
import { t } from '../../../shared/i18n';
import { formatSolanaUnits } from '../domains/amount';
import type { SolanaQuoteRoutePlanStep, SolanaToken, SolanaTrade } from '../domains/types';
import { SolanaRouteArrowIcon } from './SolanaRouteArrowIcon';
import { formatSolanaPriceImpactPercent, solanaTokenSymbol } from './solana-trade-display';

interface SolanaTradeDetailsProps {
  trade?: SolanaTrade;
  tokenIn?: SolanaToken;
  tokenOut?: SolanaToken;
  tokens?: SolanaToken[];
  slippageBps: number;
  slippageAuto?: boolean;
  token2022FeeHint?: string;
  onEditSlippage?: () => void;
  onOpenRouteDetails?: () => void;
}

type PriceSide = 'out' | 'in';

function formatPercentFromBps(bps: number): string {
  const value = bps / 100;
  return `${Number.isInteger(value) ? value.toFixed(0) : value.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}%`;
}

function parsePositive(value: string | undefined, decimals: number | undefined): number | undefined {
  if (!value || decimals === undefined) return undefined;
  const number = Number(formatSolanaUnits(BigInt(value), decimals));
  return Number.isFinite(number) && number > 0 ? number : undefined;
}

function formatTokenAmount(value: string | undefined, token: SolanaToken | undefined): string | undefined {
  if (!value || !token) return undefined;
  return `${formatDisplayNumber(formatSolanaUnits(BigInt(value), token.decimals), 6) ?? formatSolanaUnits(BigInt(value), token.decimals)} ${token.symbol}`;
}

function RouteStepArrow() {
  return (
    <span class="solana-route-hop" aria-hidden="true">
      <SolanaRouteArrowIcon />
    </span>
  );
}

function buildLinearRouteSymbols(
  routePlan: SolanaQuoteRoutePlanStep[] | undefined,
  tokenIn: SolanaToken | undefined,
  tokenOut: SolanaToken | undefined,
  tokens: SolanaToken[],
): string[] {
  const fallbackSymbols = [tokenIn?.symbol, tokenOut?.symbol].filter(Boolean) as string[];
  if (!routePlan?.length) return fallbackSymbols;
  const firstInput = routePlan[0]?.swapInfo?.inputMint;
  const outputMints = routePlan.map((step) => step.swapInfo?.outputMint).filter(Boolean) as string[];
  const mints = [firstInput, ...outputMints].filter(Boolean) as string[];
  if (!mints.length) return fallbackSymbols;
  const symbols = mints.map((mint) => solanaTokenSymbol(tokens, mint)).filter(Boolean) as string[];
  return symbols.length ? symbols : fallbackSymbols;
}

function SolanaRoutePath(props: {
  routePlan: SolanaQuoteRoutePlanStep[] | undefined;
  tokenIn?: SolanaToken;
  tokenOut?: SolanaToken;
  tokens?: SolanaToken[];
}) {
  const routeTokens = [props.tokenIn, props.tokenOut, ...(props.tokens ?? [])].filter(Boolean) as SolanaToken[];
  const symbols = buildLinearRouteSymbols(props.routePlan, props.tokenIn, props.tokenOut, routeTokens);
  if (symbols.length < 2) return <>{symbols[0] ?? t('Best route')}</>;

  return (
    <span class="solana-route-path">
      {symbols.map((symbol, index) => (
        <span class="solana-route-path-segment" key={`${symbol}-${index}`}>
          {index > 0 ? <RouteStepArrow /> : null}
          <span class="solana-route-token" title={symbol}>{symbol}</span>
        </span>
      ))}
    </span>
  );
}

export function SolanaTradeDetails(props: SolanaTradeDetailsProps) {
  const [priceSide, setPriceSide] = useState<PriceSide>('out');
  const { trade, tokenIn, tokenOut } = props;
  const priceToken = priceSide === 'in' ? tokenIn : tokenOut;
  const quoteToken = priceSide === 'in' ? tokenOut : tokenIn;
  const inputAmount = parsePositive(trade?.inputAmount, tokenIn?.decimals);
  const outputAmount = parsePositive(trade?.outputAmount, tokenOut?.decimals);
  const ratio = inputAmount && outputAmount
    ? priceSide === 'out'
      ? inputAmount / outputAmount
      : outputAmount / inputAmount
    : undefined;
  const priceText = ratio && quoteToken ? `${formatDisplayNumber(ratio, 6) ?? ratio} ${quoteToken.symbol}` : '--';
  const rows: SwapTradeDetailsRowView[] = [];
  const minimumReceived = formatTokenAmount(trade?.minimumAmount, tokenOut);

  if (minimumReceived) rows.push({ id: 'minimum-received', label: t('Minimum received'), value: minimumReceived });
  const priceImpactText = formatSolanaPriceImpactPercent(trade?.priceImpactPct);
  if (priceImpactText) rows.push({ id: 'price-impact', label: t('Price impact'), value: priceImpactText });
  if (trade?.swapUsdValue) rows.push({ id: 'swap-usd-value', label: t('Swap value'), value: formatUsdAmount(Number(trade.swapUsdValue)) });
  if (props.token2022FeeHint) rows.push({ id: 'token2022-fee', label: t('Transfer fee'), value: props.token2022FeeHint });

  useEffect(() => {
    setPriceSide('out');
  }, [tokenIn?.mint, tokenOut?.mint]);

  return (
    <SwapTradeDetailsView
      priceText={priceToken ? `1 ${priceToken.symbol} = ${priceText}` : '--'}
      slippageText={formatPercentFromBps(props.slippageBps)}
      slippageAuto={props.slippageAuto}
      expanded={Boolean(trade)}
      rows={rows}
      route={
        trade
          ? {
              label: t('Swap path'),
              content: <SolanaRoutePath routePlan={trade.routePlan} tokenIn={tokenIn} tokenOut={tokenOut} tokens={props.tokens} />,
              valueClassName: 'solana-detail-route-value',
              onOpenDetails: trade.routePlan?.length ? props.onOpenRouteDetails : undefined,
            }
          : undefined
      }
      onSwitchPrice={() => setPriceSide((side) => (side === 'out' ? 'in' : 'out'))}
      onEditSlippage={props.onEditSlippage}
    />
  );
}
