import { getTokenAsset } from '../assets/asset-manifest';
import type { Token } from '../routefi/types';

interface AmountBoxProps {
  label: string;
  amount: string;
  token?: Token;
  balance?: string;
  usd?: number;
  loading?: boolean;
  estimated?: boolean;
  readonly?: boolean;
  onAmount: (value: string) => void;
  onToken: () => void;
  onQuick?: (percent: number) => void;
}

function formatUsd(value?: number): string {
  if (value === undefined || Number.isNaN(value)) return '--';
  return `$${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

export function AmountBox(props: AmountBoxProps) {
  const tokenAsset = props.token ? getTokenAsset(props.token.chainId, props.token.address, props.token.symbol) : undefined;
  return (
    <section class="amount-box">
      <div class="amount-meta">
        <span class="amount-label">{props.label}</span>
        <span class="muted">余额 {props.balance ?? '--'}</span>
      </div>
      <div class="amount-row">
        <input
          class={props.estimated ? 'amount-input estimated' : 'amount-input'}
          inputMode="decimal"
          placeholder="0"
          readOnly={props.readonly}
          value={props.amount}
          onInput={(event) => props.onAmount(event.currentTarget.value)}
          aria-label={props.label}
        />
        {props.loading ? <span class="input-spinner" aria-label="报价确认中" /> : null}
        <button class="token-button" type="button" onClick={props.onToken}>
          {tokenAsset ? <img class="asset-icon" src={tokenAsset.src} alt="" /> : null}
          {props.token?.symbol ?? '选择'}
          <span class="chevron">⌄</span>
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
