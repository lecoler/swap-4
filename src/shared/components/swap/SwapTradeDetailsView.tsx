import { Fragment, type ComponentChildren } from 'preact';
import { t } from '../../i18n';

export interface SwapTradeDetailsRowView {
  id: string;
  label: ComponentChildren;
  value: ComponentChildren;
  valueClassName?: string;
}

export interface SwapTradeDetailsProgressView {
  label: string;
  text: string;
  percent: number;
}

export interface SwapTradeDetailsRouteView {
  label: string;
  content: ComponentChildren;
  valueClassName?: string;
  onOpenDetails?: () => void;
}

export interface SwapTradeDetailsViewProps {
  embedded?: boolean;
  priceText?: ComponentChildren;
  priceRefresh?: ComponentChildren;
  slippageText: string;
  showSlippage?: boolean;
  slippageAuto?: boolean;
  slippageAutoFailed?: boolean;
  expanded?: boolean;
  taxRows?: ComponentChildren;
  progress?: SwapTradeDetailsProgressView;
  rows?: SwapTradeDetailsRowView[];
  route?: SwapTradeDetailsRouteView;
  onSwitchPrice?: () => void;
  onEditSlippage?: () => void;
}

function RouteDetailsIcon() {
  return (
    <svg class="route-details-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="11" cy="11" r="6" />
      <path d="m16 16 4 4" />
    </svg>
  );
}

export function SwapTradeDetailsCard({ children }: { children: ComponentChildren }) {
  return <section class="quote-details"><div class="detail-list">{children}</div></section>;
}

export function SwapTradeDetailsView(props: SwapTradeDetailsViewProps) {
  const expanded = Boolean(props.expanded);
  const Container = props.embedded ? Fragment : SwapTradeDetailsCard;
  return (
    <Container>
        {props.priceText !== undefined && <div class="detail-row">
          <span>{t('Price')}</span>
          <strong class="detail-price-value">
            <button
              class="detail-price-button"
              type="button"
              aria-label={t('Switch price token')}
              onClick={props.onSwitchPrice}
            >
              <span>{props.priceText}</span>
            </button>
            {props.priceRefresh}
          </strong>
        </div>}
        {props.showSlippage !== false ? (
          <div class="detail-row">
            <span>{t('Slippage')}</span>
            <strong class="detail-value">
              {props.slippageText}
              {props.slippageAutoFailed
                ? <span class="detail-auto-mode danger">{t('(Auto failed)')}</span>
                : props.slippageAuto
                  ? <span class="detail-auto-mode">{t('(Auto)')}</span>
                  : null}
              {props.onEditSlippage ? (
                <button class="detail-edit-button" type="button" aria-label={t('Edit max slippage')} onClick={props.onEditSlippage}>
                  <svg class="detail-edit-icon" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3Z" />
                    <path d="M14 7l3 3" />
                  </svg>
                </button>
              ) : null}
            </strong>
          </div>
        ) : null}
        <div class={`quote-details-extra${expanded ? ' expanded' : ''}`} aria-hidden={!expanded}>
          <div class="quote-details-extra-inner">
            {props.taxRows}
            {props.progress ? (
              <div class="internal-progress-row">
                <div class="detail-row">
                  <span>{props.progress.label}</span>
                  <strong>{props.progress.text}</strong>
                </div>
                <div class="internal-progress-track" aria-hidden="true">
                  <span style={{ width: `${props.progress.percent}%` }} />
                </div>
              </div>
            ) : null}
            {props.rows?.map((row) => (
              <div class="detail-row" key={row.id}>
                <span>{row.label}</span>
                <strong class={`detail-text-value${row.valueClassName ? ` ${row.valueClassName}` : ''}`}>{row.value}</strong>
              </div>
            ))}
            {props.route ? (
              <div class="detail-row detail-route-row">
                <span>{props.route.label}</span>
                <strong class={`detail-route-value${props.route.valueClassName ? ` ${props.route.valueClassName}` : ''}`}>
                  <span class="route-path-viewport" role="region" aria-label={props.route.label} tabIndex={0}>
                    {props.route.content}
                  </span>
                  {props.route.onOpenDetails ? (
                    <button
                      class="route-details-button"
                      type="button"
                      aria-label={t('Details')}
                      title={t('Details')}
                      onClick={props.route.onOpenDetails}
                    >
                      <RouteDetailsIcon />
                    </button>
                  ) : null}
                </strong>
              </div>
            ) : null}
          </div>
        </div>
    </Container>
  );
}
