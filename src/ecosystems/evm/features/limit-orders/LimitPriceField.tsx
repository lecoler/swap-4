import { useLayoutEffect, useState } from 'preact/hooks';
import type { RefObject } from 'preact';
import { t } from '../../../../shared/i18n';
import { applyDecimalInputDraft } from '../../../../shared/amount-input';
import { limitDecimalPlaces } from '../../../../shared/amount';
import { Tooltip } from '../../../../shared/components/Tooltip';
import { PriceSwitchIcon } from '../../../../shared/components/PriceSwitchIcon';
import { formatUsdAmount } from '../../../../shared/format/number';
import { limitPriceAtPercent, limitPricePercent } from '../../domains/limit-orders/model';

export function LimitPriceField(props: {
  symbol?: string; decimals: number; value: string; marketUsd?: string; disabled: boolean;
  buying: boolean; inputRef: RefObject<HTMLInputElement>; mayFill: boolean; awaitingQuote: boolean;
  onPrice: (price: string) => void; onInvert: () => void; onIssue: (invalid: boolean) => void;
}) {
  const [custom, setCustom] = useState<{ value: string; target: string; marketUsd?: string }>();
  const [inputIssue, setInputIssue] = useState('');
  useLayoutEffect(() => {
    setInputIssue(''); props.onIssue(false);
  }, [props.value, props.decimals, props.disabled, props.onIssue]);
  const symbol = props.symbol ?? '—';
  const label = props.buying ? t('{{symbol}} buy target price', { symbol }) : t('{{symbol}} sell target price', { symbol });
  let offset = '';
  try { if (props.value && props.marketUsd) offset = limitPricePercent(props.value, props.marketUsd); } catch { /* 输入中保持占位。 */ }
  const customValue = custom?.target === props.value && custom?.marketUsd === props.marketUsd ? custom.value : offset;
  const applyPercent = (percent: string) => {
    if (!props.marketUsd) return props.value;
    try {
      const raw = limitPriceAtPercent(props.marketUsd, percent);
      const negative = raw.startsWith('-');
      const magnitude = limitDecimalPlaces(negative ? raw.slice(1) : raw, props.decimals);
      const price = `${negative && magnitude !== '0' ? '-' : ''}${magnitude}`;
      setInputIssue(''); props.onIssue(false); props.onPrice(price);
      return price;
    } catch {
      // 百分比输入中间态不保留旧的可提交价格。
      props.onPrice('');
      return '';
    }
  };
  return <section class="amount-box limit-price-box">
    <div class="amount-meta w-row-between limit-price-meta">
      <span class="amount-label-line"><label class="amount-label" for="limit-target-price">{label}</label>
        <Tooltip label={t('Target price help')} content={t('This is the after-tax target price. The minimum received includes your slippage tolerance.')} />
      </span>
      <span class="muted limit-market-price">1 {props.symbol ?? '—'} = {formatUsdAmount(props.marketUsd ? Number(props.marketUsd) : undefined)}</span>
    </div>
    <div class="amount-row w-row-between">
      <span class="limit-usd-sign" aria-hidden="true">$</span>
      <input ref={props.inputRef} id="limit-target-price" class="amount-input" autoComplete="off" inputMode="decimal" aria-label={label} maxLength={80}
        placeholder={t('Enter price')} value={props.value} disabled={props.disabled}
        aria-invalid={Boolean(inputIssue)} aria-describedby={inputIssue ? 'limit-target-price-feedback' : props.mayFill || props.awaitingQuote ? 'limit-fill-notice' : undefined}
        onInput={(event) => {
          if (props.disabled) return;
          applyDecimalInputDraft(event.currentTarget, event.currentTarget.value, props.value, props.decimals,
            (price) => { setCustom(undefined); props.onPrice(price); }, setInputIssue, t, props.onIssue, props.decimals);
        }} />
      <button type="button" class="icon-button limit-price-invert" aria-label={t('Switch price token')} disabled={props.disabled} onClick={() => { setCustom(undefined); props.onInvert(); }}>
        <PriceSwitchIcon />
      </button>
    </div>
    {inputIssue ? <div class="amount-footer"><span id="limit-target-price-feedback" class="amount-input-feedback" aria-live="polite">{inputIssue}</span></div> : null}
    <div class="quick-row w-row limit-price-quick">
      <button type="button" disabled={props.disabled || !props.marketUsd} onClick={() => { setCustom(undefined); applyPercent('0'); }}>{t('Use market price')}</button>
      {[5, 10].map((percent) => <button key={percent} type="button" disabled={props.disabled || !props.marketUsd}
        onClick={() => { setCustom(undefined); applyPercent(String(props.buying ? -percent : percent)); }}>
        {props.buying ? t('Down {{percent}}%', { percent }) : t('Up {{percent}}%', { percent })}
      </button>)}
      <label class="limit-custom-percent">
        <input aria-label={t('Custom price change (%)')} inputMode="decimal" autoComplete="off"
          placeholder="+/-" value={customValue} disabled={props.disabled || !props.marketUsd}
          onInput={(event) => {
            if (props.disabled || !props.marketUsd) return;
            const value = event.currentTarget.value;
            if (!/^[+-]?\d*\.?\d*$/.test(value)) { event.currentTarget.value = customValue; return; }
            setCustom({ value, target: applyPercent(value), marketUsd: props.marketUsd });
          }} /><span>%</span>
      </label>
    </div>
    {props.mayFill || props.awaitingQuote ? <p id="limit-fill-notice" role="status" class={props.mayFill ? 'limit-fill-warning' : 'limit-fill-pending'}>
      {props.mayFill ? t('The current quote meets your minimum after slippage. This order may fill immediately.')
        : t('Waiting for a current quote to check for an immediate fill.')}
    </p> : null}
  </section>;
}
