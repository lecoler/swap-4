import type { Token } from '../domains/trading/types';
import '../../../styles/dialog-extras.css';
import type { AdvancedRouteDetails, AdvancedRouteLeg } from '../domains/trading/advanced-route-details';
import { t } from '../../../shared/i18n';
import { BaseDialog } from '../../../shared/components/BaseDialog';
import { CopyIconButton } from '../../../shared/components/CopyIconButton';
import { formatTokenSymbol } from '../../../shared/format/token-symbol';

interface OnchainAdvancedRouteDialogProps {
  open: boolean;
  details: AdvancedRouteDetails;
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
  const symbol = tokensByAddress.get(address.toLowerCase())?.symbol;
  return symbol === undefined ? shortHex(address) : formatTokenSymbol(symbol);
}

function CopyValue({ label, value }: { label: string; value: string }) {
  return (
    <span class="routefi-route-copy-value">
      <code title={value}>{shortHex(value)}</code>
      <CopyIconButton value={value} ariaLabel={t('Copy {{label}}', { label })} />
    </span>
  );
}

function Field({ label, value, copy }: { label: string; value?: string | number | boolean; copy?: boolean }) {
  if (value === undefined || value === '') return null;
  const display = typeof value === 'boolean' ? t(value ? 'Yes' : 'No') : String(value);
  return (
    <div class="routefi-route-field">
      <span>{label}</span>
      {copy && typeof value === 'string' ? <CopyValue label={label} value={value} /> : <strong>{display}</strong>}
    </div>
  );
}

function RouteLeg({ leg, tokensByAddress }: { leg: AdvancedRouteLeg; tokensByAddress: Map<string, Token> }) {
  const tokenIn = formatToken(leg.tokenIn, tokensByAddress);
  const tokenOut = formatToken(leg.tokenOut, tokensByAddress);
  return (
    <li class="routefi-route-leg">
      <div class="routefi-route-leg-header">
        <span>{t('#{{index}}', { index: leg.index + 1 })}</span>
        <strong>
          {leg.protocolIconSrc ? <img class="asset-icon dex-type-icon" src={leg.protocolIconSrc} alt="" /> : null}
          {leg.protocolLabel}
        </strong>
        <em>
          {tokenIn} -&gt; {tokenOut}
        </em>
      </div>
      <div class="routefi-route-field-grid">
        <Field label={t('Fee')} value={leg.fee} />
        <Field label={t('Pool hops')} value={leg.poolHops} />
        <Field label={t('Pool address')} value={leg.poolAddress} copy />
        <Field label={t('Pool ID')} value={leg.poolId} copy />
        <Field label={t('Adapter')} value={leg.adapter} copy />
        {/* 协议字段已由报价源映射；视图不读取或解码执行数据。 */}
        <Field label={t('Currency0')} value={leg.decoded?.currency0} copy />
        <Field label={t('Currency1')} value={leg.decoded?.currency1} copy />
        <Field label={t('Hooks')} value={leg.decoded?.hooks} copy />
        <Field label={t('Tick spacing')} value={leg.decoded?.tickSpacing} />
        <Field label={t('Quote enabled')} value={leg.decoded?.quoteEnabled} />
        <Field label={t('Swap enabled')} value={leg.decoded?.swapEnabled} />
        <Field label={t('zeroForOne')} value={leg.decoded?.zeroForOne} />
        {leg.decodeStatus === 'error' ? <Field label={t('Pool details decode failed')} value={leg.decodeError ?? t('Pool details decode failed')} /> : null}
      </div>
    </li>
  );
}

export function OnchainAdvancedRouteDialog(props: OnchainAdvancedRouteDialogProps) {
  const { details } = props;
  const tokensByAddress = tokenMap([props.tokenIn, props.tokenOut, ...(props.tokens ?? [])]);

  return (
    <BaseDialog
      open={props.open}
      title={t('Advanced Route Details')}
      panelClassName="routefi-advanced-route-dialog"
      mobileHeight="standard"
      onClose={props.onClose}
    >
      <div class="routefi-route-summary">
        <Field label={t('Route hash')} value={details.routeHash} copy />
        <Field label={t('Pool hops')} value={details.poolHopCount} />
      </div>
      <ol class="routefi-route-leg-list">
        {details.legs.map((leg) => (
          <RouteLeg key={`${leg.index}-${leg.adapter}-${leg.poolId ?? leg.poolAddress ?? leg.protocolType}`} leg={leg} tokensByAddress={tokensByAddress} />
        ))}
      </ol>
    </BaseDialog>
  );
}
