import type { ComponentChildren } from 'preact';
import { t } from '../../i18n';
import { Button } from '../Button';
import { ErrorBanner } from '../ErrorBanner';
import { TokenAmountField } from './TokenAmountField';
import type { SwapPanelViewProps } from './types';

function ToolButton(props: { label: string; onClick?: () => void; children: ComponentChildren }) {
  if (!props.onClick) return null;
  return (
    <button class="icon-button panel-action-button" type="button" aria-label={props.label} onClick={props.onClick}>
      {props.children}
    </button>
  );
}

export function SwapPanelView(props: SwapPanelViewProps) {
  return (
    <section class="swap-panel">
      <div class="panel-header">
        <div class="panel-title-block">
          <h1>{props.title}</h1>
        </div>
        <div class="panel-actions" aria-label={t('Trade tools')}>
          <ToolButton label={t('Open K-line chart')} onClick={props.onOpenChart}>⌁</ToolButton>
          <ToolButton label={t('History')} onClick={props.onOpenHistory}>↺</ToolButton>
          <ToolButton label={t('Settings')} onClick={props.onSettings}>⚙</ToolButton>
        </div>
      </div>
      <TokenAmountField {...props.pay} />
      <div class="switch-row">
        <button class="icon-button switch-button" type="button" aria-label={t('Switch tokens')} onClick={props.onSwitchTokens}>
          <svg class="switch-icon switch-icon-down" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 4v14" />
            <path d="M7 13l5 5 5-5" />
          </svg>
        </button>
      </div>
      <TokenAmountField {...props.receive} />
      {props.details ? <div class="swap-details-shell expanded"><div class="swap-details-shell-inner">{props.details}</div></div> : null}
      <Button
        className="swap-cta"
        variant="primary"
        size="lg"
        block
        ariaLabel={props.submitText}
        disabled={props.submitDisabled}
        loading={props.submitLoading}
        onClick={props.onSubmit}
      >
        {props.submitText}
      </Button>
      <ErrorBanner message={props.error} />
    </section>
  );
}
