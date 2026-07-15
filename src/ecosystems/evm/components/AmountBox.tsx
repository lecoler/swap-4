import { formatBalanceAmount, formatUsdAmount } from '../../../shared/format/number';
import { t } from '../../../shared/i18n';
import type { TokenRiskSummary } from '../domains/risk/token-risk';
import type { Token } from '../domains/routefi/types';
import { RiskIndicator } from './RiskIndicator';
import { TokenSelectButton } from './TokenSelectButton';

interface AmountBoxProps {
  label: string;
  name?: string;
  amount: string;
  token?: Token;
  balance?: string;
  usd?: number;
  priceImpactBps?: number;
  risk?: TokenRiskSummary;
  riskLoading?: boolean;
  loading?: boolean;
  readonly?: boolean;
  tokenSelectionDisabled?: boolean;
  onAmount: (value: string) => void;
  onToken: () => void;
  onOpenRisk?: () => void;
  onQuick?: (percent: number) => void;
}

function amountInputClass(value: string): string {
  const compactLength = value.replace(/[.,\s]/g, '').length;
  if (compactLength >= 18) return 'amount-input amount-input-compact';
  if (compactLength >= 12) return 'amount-input amount-input-long';
  return 'amount-input';
}

export function formatPriceImpactBps(bps: number | undefined): string {
  if (bps === undefined) return '';
  const value = -(bps / 100);
  const absValue = Math.abs(value);
  const text = Number.isInteger(absValue) ? absValue.toFixed(0) : absValue.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  if (value === 0) return '0%';
  return `${value > 0 ? '+' : '-'}${text}%`;
}

export function getPriceImpactLevel(bps: number | undefined): 'low' | 'medium' | 'high' | undefined {
  if (bps === undefined) return undefined;
  if (bps >= 500) return 'high';
  if (bps >= 100) return 'medium';
  return 'low';
}

function priceImpactClass(bps: number | undefined): string {
  const level = getPriceImpactLevel(bps);
  return level ? `amount-impact amount-impact-${level}` : 'amount-impact';
}

export function AmountBox(props: AmountBoxProps) {
  const balanceText = props.balance === undefined ? '--' : formatBalanceAmount(props.balance) ?? '--';
  const usdText = props.amount.trim() ? formatUsdAmount(props.usd) : '';
  const priceImpactText = props.amount.trim() ? formatPriceImpactBps(props.priceImpactBps) : '';
  const showRisk = Boolean(props.risk || props.riskLoading);
  const inputName = props.name ?? `amount-${props.label}`;

  return (
    <section class="amount-box">
      <div class="amount-meta w-row-between">
        <span class="amount-label-line">
          <span class="amount-label">{props.label}</span>
          {props.loading ? <span class="input-spinner" aria-label={t('Confirming quote')} /> : null}
        </span>
        <span class="muted amount-balance" aria-label={t('Balance {{balance}}', { balance: balanceText })}>
          <span class="balance-icon" aria-hidden="true" />
          <span class="amount-balance-value">{balanceText}</span>
        </span>
      </div>
      <div class="amount-row w-row-between">
        <input
          class={amountInputClass(props.amount)}
          id={inputName}
          inputMode="decimal"
          name={inputName}
          placeholder="0"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellcheck={false}
          readOnly={props.readonly}
          value={props.amount}
          onInput={(event) => props.onAmount(event.currentTarget.value)}
          aria-label={props.label}
        />
        <TokenSelectButton token={props.token} disabled={props.tokenSelectionDisabled} onClick={props.onToken} />
      </div>
      {usdText || priceImpactText || showRisk ? (
        <div class="amount-footer w-row-between">
          {usdText || priceImpactText ? (
            <span class="amount-valuation">
              <span class="muted amount-usd">{usdText}</span>
              {priceImpactText ? (
                <span class={priceImpactClass(props.priceImpactBps)} aria-label={`${t('Price impact')} ${priceImpactText}`}>
                  ({priceImpactText})
                </span>
              ) : null}
            </span>
          ) : null}
          {showRisk ? <RiskIndicator risk={props.risk} loading={props.riskLoading} onClick={props.onOpenRisk} /> : null}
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
