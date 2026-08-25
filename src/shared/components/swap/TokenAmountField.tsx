import { sanitizeDecimalInputDraft } from '../../amount-input';
import { t } from '../../i18n';
import { LoadingInline } from '../LoadingInline';
import { TokenAvatarView } from '../TokenAvatarView';
import { TokenSelectButtonView } from '../TokenSelectButtonView';
import type { TokenAmountFieldViewProps } from './types';
import { RiskIndicatorView } from './RiskIndicatorView';
import { TokenBalanceView } from './TokenBalanceView';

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
          {props.refreshing ? (
            <span class="amount-refresh-loading">
              <LoadingInline label={t('Confirming quote')} />
            </span>
          ) : null}
        </span>
        <TokenBalanceView balance={props.balance ?? '--'} action={props.balanceAction} />
      </div>
      <div class="amount-row w-row-between">
        <input
          type="text"
          class={amountInputClass(props.amount)}
          inputMode="decimal"
          name={props.name}
          placeholder="0"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellcheck={false}
          readOnly={props.readonly}
          value={props.amount}
          onFocus={props.onAmountIntent}
          onPointerDown={props.onAmountIntent}
          onInput={(event) => {
            if (props.readonly) return;
            const input = event.currentTarget;
            const next = sanitizeDecimalInputDraft(input.value, props.token?.decimals ?? 18);
            if (next === undefined || next === props.amount) {
              input.value = props.amount;
              return;
            }
            input.value = next;
            props.onAmount(next);
          }}
          aria-label={props.label}
        />
        <TokenSelectButtonView
          symbol={props.token?.symbol}
          label={t('Select token')}
          avatar={
            props.token?.avatar ??
            (props.token ? <TokenAvatarView symbol={props.token.symbol} logoUrl={props.token.logoUrl} size="sm" showChainBadge={false} /> : null)
          }
          onIntent={props.onTokenIntent}
          onClick={props.onToken}
        />
      </div>
      {props.hint ? <p class="amount-field-hint">{props.hint}</p> : null}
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
