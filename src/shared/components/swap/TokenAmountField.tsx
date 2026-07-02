import { t } from '../../i18n';
import type { TokenAmountFieldViewProps } from './types';
import { RiskIndicatorView } from './RiskIndicatorView';

function amountInputClass(value: string): string {
  const compactLength = value.replace(/[.,\s]/g, '').length;
  if (compactLength >= 18) return 'amount-input amount-input-compact';
  if (compactLength >= 12) return 'amount-input amount-input-long';
  return 'amount-input';
}

export function TokenAmountField(props: TokenAmountFieldViewProps) {
  const showFooter = Boolean(props.usdText || props.priceImpactText || props.risk);
  const priceImpactClass = props.priceImpactText
    ? `amount-impact amount-impact-${props.priceImpactLevel ?? 'low'}`
    : 'amount-impact';

  return (
    <section class="amount-box">
      <div class="amount-meta w-row-between">
        <span class="amount-label-line">
          <span class="amount-label">{props.label}</span>
          {props.loading ? <span class="input-spinner" aria-label={t('Confirming quote')} /> : null}
        </span>
        <span class="muted amount-balance" aria-label={t('Balance {{balance}}', { balance: props.balance ?? '--' })}>
          <span class="balance-icon" aria-hidden="true" />
          <span class="amount-balance-value">{props.balance ?? '--'}</span>
        </span>
      </div>
      <div class="amount-row w-row-between">
        <input
          class={amountInputClass(props.amount)}
          id={props.name}
          inputMode="decimal"
          name={props.name}
          placeholder="0"
          readOnly={props.readonly}
          value={props.amount}
          onInput={(event) => props.onAmount(event.currentTarget.value)}
          aria-label={props.label}
        />
        <button class="token-select-button" type="button" onClick={props.onToken}>
          {props.token?.avatar ?? (props.token?.logoUrl ? <img class="token-icon" src={props.token.logoUrl} alt="" /> : <span class="token-placeholder-icon" />)}
          <span>{props.token?.symbol ?? t('Select token')}</span>
          <span class="chevron-icon" aria-hidden="true" />
        </button>
      </div>
      {showFooter ? (
        <div class="amount-footer w-row-between">
          {props.usdText || props.priceImpactText ? (
            <span class="amount-valuation">
              {props.usdText ? <span class="muted amount-usd">{props.usdText}</span> : null}
              {props.priceImpactText ? (
                <span class={priceImpactClass} aria-label={`${t('Price impact')} ${props.priceImpactText}`}>
                  ({props.priceImpactText})
                </span>
              ) : null}
            </span>
          ) : null}
          {props.risk ? (
            <RiskIndicatorView
              level={props.risk.level}
              label={props.risk.label}
              loading={props.risk.loading}
              onClick={props.onOpenRisk}
            />
          ) : null}
        </div>
      ) : null}
      {props.onQuick ? (
        <div class="quick-row w-row">
          {[25, 50, 75, 100].map((percent) => (
            <button key={percent} type="button" onClick={() => props.onQuick?.(percent)}>
              {percent === 100 ? 'MAX' : `${percent}%`}
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
