import { useEffect, useState } from 'preact/hooks';
import { SwapTradeDetailsView, type SwapTradeDetailsRowView } from '../../../shared/components/swap';
import { formatDisplayNumber, formatUsdAmount } from '../../../shared/format/number';
import { t } from '../../../shared/i18n';
import { formatSolanaUnits } from '../domains/amount';
import type { SolanaQuoteRoutePlanStep, SolanaToken, SolanaTrade } from '../domains/types';

interface SolanaTradeDetailsProps {
  trade?: SolanaTrade;
  tokenIn?: SolanaToken;
  tokenOut?: SolanaToken;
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

function routeLabel(routePlan: SolanaQuoteRoutePlanStep[] | undefined): string {
  const labels = routePlan?.map((step) => step.swapInfo?.label).filter(Boolean) as string[] | undefined;
  return labels?.length ? Array.from(new Set(labels)).join(' -> ') : t('Best route');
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
  if (trade?.priceImpactPct) rows.push({ id: 'price-impact', label: t('Price impact'), value: `${trade.priceImpactPct}%` });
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
              content: routeLabel(trade.routePlan),
              onOpenDetails: trade.routePlan?.length ? props.onOpenRouteDetails : undefined,
            }
          : undefined
      }
      onSwitchPrice={() => setPriceSide((side) => (side === 'out' ? 'in' : 'out'))}
      onEditSlippage={props.onEditSlippage}
    />
  );
}
