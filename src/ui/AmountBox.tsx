import { formatBalanceAmount } from '../format/number';
import { t } from '../i18n';
import type { Token } from '../routefi/types';
import { TokenAvatar } from './TokenAvatar';

interface AmountBoxProps {
  label: string;
  amount: string;
  token?: Token;
  balance?: string;
  usd?: number;
  loading?: boolean;
  readonly?: boolean;
  onAmount: (value: string) => void;
  onToken: () => void;
  onQuick?: (percent: number) => void;
}

function formatUsd(value?: number): string {
  if (value === undefined || Number.isNaN(value)) return '--';
  return `$${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

function amountInputClass(value: string): string {
  const compactLength = value.replace(/[.,\s]/g, '').length;
  if (compactLength >= 18) return 'amount-input amount-input-compact';
  if (compactLength >= 12) return 'amount-input amount-input-long';
  return 'amount-input';
}

export function AmountBox(props: AmountBoxProps) {
  const balanceText = props.balance === undefined ? '--' : formatBalanceAmount(props.balance) ?? '--';

  return (
    <section class="amount-box">
      <div class="amount-meta">
        <span class="amount-label">{props.label}</span>
        <span class="muted">{t('swap.balance', { balance: balanceText })}</span>
      </div>
      <div class="amount-row">
        <input
          class={amountInputClass(props.amount)}
          inputMode="decimal"
          placeholder="0"
          readOnly={props.readonly}
          value={props.amount}
          onInput={(event) => props.onAmount(event.currentTarget.value)}
          aria-label={props.label}
        />
        {props.loading ? <span class="input-spinner" aria-label={t('swap.priceConfirming')} /> : null}
        <button class="token-button" type="button" onClick={props.onToken}>
          {props.token ? <TokenAvatar token={props.token} size="sm" /> : null}
          {props.token?.symbol ?? t('swap.selectToken')}
          <span class="chevron-icon" aria-hidden="true" />
        </button>
      </div>
      <div class="amount-meta">
        <span class="muted">{formatUsd(props.usd)}</span>
      </div>
      {props.onQuick ? (
        <div class="quick-row">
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
