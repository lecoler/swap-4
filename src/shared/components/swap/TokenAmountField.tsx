import { useEffect, useState } from 'preact/hooks';
import { t } from '../../i18n';
import { LoadingInline } from '../LoadingInline';
import { TokenAvatarView } from '../TokenAvatarView';
import { TokenSelectButtonView } from '../TokenSelectButtonView';
import type { TokenAmountFieldViewProps } from './types';
import { RiskIndicatorView } from './RiskIndicatorView';
import { TokenBalanceView } from './TokenBalanceView';

type AmountInputRuntime = typeof import('../../amount-input');

let amountInputRuntime: AmountInputRuntime | undefined;
if (import.meta.env.MODE === 'test') {
  void import('../../amount-input').then((runtime) => { amountInputRuntime = runtime; });
}

function amountInputClass(value: string): string {
  const compactLength = value.replace(/[.,\s]/g, '').length;
  if (compactLength >= 18) return 'amount-input amount-input-compact';
  if (compactLength >= 12) return 'amount-input amount-input-long';
  return 'amount-input';
}

export function TokenAmountField(props: TokenAmountFieldViewProps) {
  const [inputDraft, setInputDraft] = useState<string>();
  const [inputIssueText, setInputIssueText] = useState('');
  const displayAmount = inputDraft ?? props.amount;
  const inputIssue = Boolean(inputIssueText);
  const showFooter = Boolean(props.usdText || props.priceImpactText || props.risk || inputIssue);
  const priceImpactClass = props.priceImpactText
    ? `amount-impact amount-impact-${props.priceImpactLevel ?? 'low'}`
    : 'amount-impact';
  useEffect(() => {
    if (!inputIssueText) setInputDraft(undefined);
  }, [props.amount]);
  useEffect(() => {
    setInputDraft(undefined);
    setInputIssueText('');
    props.onIssue?.(false);
  }, [props.readonly, props.token?.decimals, props.token?.id]);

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
          class={amountInputClass(displayAmount)}
          inputMode="decimal"
          name={props.name}
          placeholder="0"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellcheck={false}
          readOnly={props.readonly}
          value={displayAmount}
          onFocus={props.onAmountIntent}
          onPointerDown={props.onAmountIntent}
          onInput={(event) => {
            if (props.readonly) return;
            const input = event.currentTarget;
            const attemptedValue = input.value;
            const tokenDecimals = props.token?.decimals ?? 18;
            const applyDraft = (runtime: AmountInputRuntime) => runtime.applyDecimalInputDraft(
              input,
              attemptedValue,
              props.amount,
              tokenDecimals,
              props.onAmount,
              setInputIssueText,
              t,
              props.onIssue,
              setInputDraft,
            );
            if (amountInputRuntime) applyDraft(amountInputRuntime);
            else {
              setInputDraft(attemptedValue);
              void import('../../amount-input').then((runtime) => {
                amountInputRuntime = runtime;
                applyDraft(runtime);
              });
            }
          }}
          aria-label={props.label}
          aria-invalid={inputIssue}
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
          {inputIssue ? (
            <span class="amount-input-feedback">
              {inputIssueText}
            </span>
          ) : null}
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
            <button
              key={percent}
              type="button"
              onClick={() => {
                setInputDraft(undefined);
                setInputIssueText('');
                props.onIssue?.(false);
                props.onQuick!(percent);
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
