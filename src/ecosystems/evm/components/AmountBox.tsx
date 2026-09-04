import { useEffect, useState } from 'preact/hooks';
import {
  getAmountInputIssueText,
  isRecoverableAmountInputIssue,
  validateDecimalInputDraft,
  type AmountInputIssue,
} from '../../../shared/amount-input';
import { formatUsdAmount } from '../../../shared/format/number';
import { t } from '../../../shared/i18n';
import type { TokenRiskSummary } from '../domains/risk/token-risk-model';
import type { Token } from '../domains/routefi/types';
import { formatPriceImpactBps, getPriceImpactLevel } from '../domains/market/price-impact';
import { TokenBalanceView } from '../../../shared/components/swap/TokenBalanceView';
import type { TokenBalanceActionView } from '../../../shared/components/swap/types';
import { formatEvmTokenBalance } from '../domains/wallet/format-token-balance';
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
  balanceAction?: TokenBalanceActionView;
  onAmount: (value: string) => void;
  onIssue?: (invalid: boolean) => void;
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

function priceImpactClass(bps: number | undefined): string {
  const level = getPriceImpactLevel(bps);
  return level ? `amount-impact amount-impact-${level}` : 'amount-impact';
}

export function AmountBox(props: AmountBoxProps) {
  const [inputDraft, setInputDraft] = useState<string>();
  const [inputIssue, setInputIssue] = useState<AmountInputIssue>();
  const displayAmount = inputDraft ?? props.amount;
  const balanceText = props.balance === undefined ? '--' : formatEvmTokenBalance(props.balance) ?? '--';
  const usdText = props.amount.trim() ? formatUsdAmount(props.usd) : '';
  const priceImpactText = props.amount.trim() ? formatPriceImpactBps(props.priceImpactBps) : '';
  const showRisk = Boolean(props.risk || props.riskLoading);
  const inputName = props.name ?? `amount-${props.label}`;
  const inputFeedbackId = `${inputName}-input-feedback`;
  const inputIssueText = inputIssue ? getAmountInputIssueText(inputIssue, t) : '';
  useEffect(() => {
    setInputDraft(undefined);
    setInputIssue(undefined);
    props.onIssue?.(false);
  }, [props.amount, props.readonly, props.token?.address, props.token?.decimals]);

  const publishInputIssue = (issue: AmountInputIssue | undefined) => {
    setInputIssue(issue);
    props.onIssue?.(Boolean(issue));
  };

  return (
    <section class="amount-box">
      <div class="amount-meta w-row-between">
        <span class="amount-label-line">
          <span class="amount-label">{props.label}</span>
          {props.loading ? <span class="input-spinner" aria-label={t('Confirming quote')} /> : null}
        </span>
        <TokenBalanceView balance={balanceText} action={props.balanceAction} />
      </div>
      <div class="amount-row w-row-between">
        <input
          class={amountInputClass(displayAmount)}
          id={inputName}
          inputMode="decimal"
          name={inputName}
          placeholder="0"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellcheck={false}
          readOnly={props.readonly}
          value={displayAmount}
          onInput={(event) => {
            if (props.readonly) return;
            const input = event.currentTarget;
            const result = validateDecimalInputDraft(input.value, props.token?.decimals ?? 18);
            if (!result.ok) {
              publishInputIssue(result.issue);
              if (isRecoverableAmountInputIssue(result.issue)) {
                setInputDraft(input.value);
              } else {
                input.value = displayAmount;
              }
              return;
            }
            publishInputIssue(undefined);
            input.value = result.value;
            setInputDraft(result.value);
            if (result.value !== props.amount) props.onAmount(result.value);
            else setInputDraft(undefined);
          }}
          aria-label={props.label}
          aria-invalid={Boolean(inputIssue)}
          aria-describedby={inputIssue ? inputFeedbackId : undefined}
        />
        <TokenSelectButton token={props.token} disabled={props.tokenSelectionDisabled} onClick={props.onToken} />
      </div>
      {usdText || priceImpactText || showRisk || inputIssue ? (
        <div class="amount-footer w-row-between">
          {inputIssue ? (
            <span id={inputFeedbackId} class="amount-input-feedback" aria-live="polite">
              {inputIssueText}
            </span>
          ) : null}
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
            <button
              key={percent}
              type="button"
              onClick={() => {
                setInputDraft(undefined);
                publishInputIssue(undefined);
                props.onQuick?.(percent);
              }}
            >
              {percent === 100 ? 'MAX' : `${percent}%`}
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
