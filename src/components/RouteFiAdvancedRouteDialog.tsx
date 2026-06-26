import type { Token } from '../domains/routefi/types';
import type { RouteFiOnchainRoute } from '../domains/routefi/onchain/types';
import { buildRouteFiAdvancedRouteDetails, type RouteFiAdvancedRouteLegDetail } from '../domains/routefi/onchain/route-details';
import { t } from '../shared/i18n';
import { BaseDialog } from './BaseDialog';
import { CopyIconButton } from './CopyIconButton';

interface RouteFiAdvancedRouteDialogProps {
  open: boolean;
  route: RouteFiOnchainRoute;
  tokens?: Token[];
  tokenIn?: Token;
  tokenOut?: Token;
  onClose: () => void;
}

function shortHex(value: string): string {
  return value.length <= 14 ? value : `${value.slice(0, 6)}...${value.slice(-4)}`;
}

function tokenMap(tokens: Array<Token | undefined>): Map<string, Token> {
  const result = new Map<string, Token>();
  tokens.forEach((token) => {
    if (token) result.set(token.address.toLowerCase(), token);
  });
  return result;
}

function formatToken(address: string, tokensByAddress: Map<string, Token>): string {
  return tokensByAddress.get(address.toLowerCase())?.symbol ?? shortHex(address);
}

function CopyValue({ label, value }: { label: string; value: string }) {
  return (
    <span class="routefi-route-copy-value">
      <code title={value}>{shortHex(value)}</code>
      <CopyIconButton value={value} ariaLabel={t('swap.copyRouteValue', { label })} />
    </span>
  );
}

function Field({ label, value, copy }: { label: string; value?: string | number | boolean; copy?: boolean }) {
  if (value === undefined || value === '') return null;
  const display = typeof value === 'boolean' ? t(value ? 'risk.value.yes' : 'risk.value.no') : String(value);
  return (
    <div class="routefi-route-field">
      <span>{label}</span>
      {copy && typeof value === 'string' ? <CopyValue label={label} value={value} /> : <strong>{display}</strong>}
    </div>
  );
}

function RouteLeg({ leg, tokensByAddress }: { leg: RouteFiAdvancedRouteLegDetail; tokensByAddress: Map<string, Token> }) {
  const tokenIn = formatToken(leg.tokenIn, tokensByAddress);
  const tokenOut = formatToken(leg.tokenOut, tokensByAddress);
  return (
    <li class="routefi-route-leg">
      <div class="routefi-route-leg-header">
        <span>{t('swap.routeLeg', { index: leg.index + 1 })}</span>
        <strong>{leg.protocolLabel}</strong>
        <em>
          {tokenIn} -&gt; {tokenOut}
        </em>
      </div>
      <div class="routefi-route-field-grid">
        <Field label={t('swap.routeFee')} value={leg.fee} />
        <Field label={t('swap.poolHopCount')} value={leg.poolHops} />
        <Field label={t('swap.poolAddress')} value={leg.poolAddress} copy />
        <Field label={t('swap.poolId')} value={leg.poolId} copy />
        <Field label={t('swap.adapter')} value={leg.adapter} copy />
        {/* V4-like 池子的 hooks、tickSpacing 等只来自 adapterData 解码结果。 */}
        <Field label={t('swap.currency0')} value={leg.decoded?.currency0} copy />
        <Field label={t('swap.currency1')} value={leg.decoded?.currency1} copy />
        <Field label={t('swap.hooks')} value={leg.decoded?.hooks} copy />
        <Field label={t('swap.tickSpacing')} value={leg.decoded?.tickSpacing} />
        <Field label={t('swap.quoteEnabled')} value={leg.decoded?.quoteEnabled} />
        <Field label={t('swap.swapEnabled')} value={leg.decoded?.swapEnabled} />
        <Field label={t('swap.zeroForOne')} value={leg.decoded?.zeroForOne} />
        {leg.decodeStatus === 'error' ? <Field label={t('swap.decodeFailed')} value={leg.decodeError ?? t('swap.decodeFailed')} /> : null}
      </div>
    </li>
  );
}

export function RouteFiAdvancedRouteDialog(props: RouteFiAdvancedRouteDialogProps) {
  const details = buildRouteFiAdvancedRouteDetails(props.route);
  const tokensByAddress = tokenMap([props.tokenIn, props.tokenOut, ...(props.tokens ?? [])]);

  return (
    <BaseDialog
      open={props.open}
      title={t('swap.advancedRouteDetails')}
      panelClassName="routefi-advanced-route-dialog"
      onClose={props.onClose}
    >
      <div class="routefi-route-summary">
        <Field label={t('swap.routeHash')} value={details.routeHash} copy />
        <Field label={t('swap.poolHopCount')} value={details.poolHopCount} />
      </div>
      <ol class="routefi-route-leg-list">
        {details.legs.map((leg) => (
          <RouteLeg key={`${leg.index}-${leg.adapter}-${leg.poolId ?? leg.poolAddress ?? leg.protocolType}`} leg={leg} tokensByAddress={tokensByAddress} />
        ))}
      </ol>
    </BaseDialog>
  );
}
