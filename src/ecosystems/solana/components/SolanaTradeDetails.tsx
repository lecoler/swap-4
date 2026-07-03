import { useEffect, useState } from 'preact/hooks';
import { SwapTradeDetailsView, type SwapTradeDetailsRowView } from '../../../shared/components/swap';
import { formatDisplayNumber, formatUsdAmount } from '../../../shared/format/number';
import { t } from '../../../shared/i18n';
import { formatSolanaUnits } from '../domains/amount';
import type { SolanaQuoteRoutePlanStep, SolanaToken, SolanaTrade } from '../domains/types';
import { formatSolanaPriceImpactPercent, routePlanLabel, solanaTokenByMint } from './solana-trade-display';
import { SolanaTokenAvatar } from './solana-ui-adapters';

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
      <span class="solana-route-hop-line" />
    </span>
  );
}

function buildLinearRouteMints(
  routePlan: SolanaQuoteRoutePlanStep[] | undefined,
  tokenIn: SolanaToken | undefined,
  tokenOut: SolanaToken | undefined,
): string[] {
  if (!routePlan?.length) return [tokenIn?.mint, tokenOut?.mint].filter(Boolean) as string[];
  const firstInput = routePlan[0]?.swapInfo?.inputMint;
  const outputMints = routePlan.map((step) => step.swapInfo?.outputMint).filter(Boolean) as string[];
  const mints = [firstInput, ...outputMints].filter(Boolean) as string[];
  if (!mints.length) return [tokenIn?.mint, tokenOut?.mint].filter(Boolean) as string[];
  return mints;
}

function SolanaRouteTokenNode(props: { mint: string; tokens: SolanaToken[] }) {
  const token = solanaTokenByMint(props.tokens, props.mint);
  const label = token?.symbol ?? t('Unknown token');
  return (
    <span class="solana-route-token-node" title={label} aria-label={label}>
      <SolanaTokenAvatar token={token} size="sm" />
      {token?.symbol ? <span class="solana-route-token-symbol">{token.symbol}</span> : null}
    </span>
  );
}

function SolanaRoutePath(props: {
  routePlan: SolanaQuoteRoutePlanStep[] | undefined;
  tokenIn?: SolanaToken;
  tokenOut?: SolanaToken;
  tokens?: SolanaToken[];
}) {
  const mints = buildLinearRouteMints(props.routePlan, props.tokenIn, props.tokenOut);
  const routeTokens = [props.tokenIn, props.tokenOut, ...(props.tokens ?? [])].filter(Boolean) as SolanaToken[];
  if (mints.length < 2) return <>{routePlanLabel(props.routePlan) || t('Best route')}</>;

  return (
    <span class="solana-route-path">
      {mints.map((mint, index) => (
        <span class="solana-route-path-segment" key={`${mint}-${index}`}>
          {index > 0 ? <RouteStepArrow /> : null}
          <SolanaRouteTokenNode mint={mint} tokens={routeTokens} />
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
              onOpenDetails: trade.routePlan?.length ? props.onOpenRouteDetails : undefined,
            }
          : undefined
      }
      onSwitchPrice={() => setPriceSide((side) => (side === 'out' ? 'in' : 'out'))}
      onEditSlippage={props.onEditSlippage}
    />
  );
}
