import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { t } from '../../i18n';
import { Button } from '../Button';
import { ErrorBanner } from '../ErrorBanner';
import { SettingsIcon } from '../SettingsIcon';
import { ChartIcon, HistoryIcon, RankingIcon } from './SwapActionIcons';
import { TokenAmountField } from './TokenAmountField';
import type { SwapPanelViewProps } from './types';

const DETAILS_ANIMATION_MS = 220;

function ToolButton(props: { label: string; onClick?: () => void; pressed?: boolean; children: ComponentChildren }) {
  if (!props.onClick) return null;
  return (
    <button
      class="icon-button panel-action-button"
      type="button"
      aria-label={props.label}
      aria-pressed={props.pressed}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}

export function SwapPanelView(props: SwapPanelViewProps) {
  const showDetails = props.showDetails ?? Boolean(props.details);
  const [detailsMounted, setDetailsMounted] = useState(showDetails);

  useEffect(() => {
    if (showDetails) {
      setDetailsMounted(true);
      return;
    }
    const timer = window.setTimeout(() => setDetailsMounted(false), DETAILS_ANIMATION_MS);
    return () => window.clearTimeout(timer);
  }, [showDetails]);

  return (
    <section class="swap-panel">
      <div class="panel-header">
        <div class="panel-title-block">
          <h1>{props.title}</h1>
        </div>
        <div class="panel-actions" aria-label={t('Trade tools')}>
          <ToolButton label={t('Open K-line chart')} onClick={props.onOpenChart}><ChartIcon /></ToolButton>
          <ToolButton
            label={props.rankingVisible ? t('Hide token rankings') : t('Show token rankings')}
            onClick={props.onToggleRanking}
            pressed={props.rankingVisible}
          ><RankingIcon /></ToolButton>
          <ToolButton label={t('History')} onClick={props.onOpenHistory}><HistoryIcon /></ToolButton>
          <ToolButton label={t('Settings')} onClick={props.onSettings}><SettingsIcon /></ToolButton>
        </div>
      </div>
      <TokenAmountField {...props.pay} />
      <div class="switch-row">
        <button class="icon-button switch-button" type="button" aria-label={t('Switch tokens')} onClick={props.onSwitchTokens}>
          <svg class="switch-icon switch-icon-down" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 4v14" />
            <path d="M7 13l5 5 5-5" />
          </svg>
          <svg class="switch-icon switch-icon-swap" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M8 4v14" />
            <path d="M4 14l4 4 4-4" />
            <path d="M16 20V6" />
            <path d="M12 10l4-4 4 4" />
          </svg>
        </button>
      </div>
      <TokenAmountField {...props.receive} />
      <div class={`swap-details-shell${showDetails ? ' expanded' : ''}`} aria-hidden={!showDetails}>
        <div class="swap-details-shell-inner">{detailsMounted ? props.details : null}</div>
      </div>
      <div class="swap-submit-action" aria-live="polite" aria-atomic="true">
        {props.submitAction ?? (
          <Button
            className={`swap-cta${props.submitWarning ? ' swap-cta-warning' : ''}`}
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
        )}
      </div>
      <ErrorBanner message={props.error} />
    </section>
  );
}
