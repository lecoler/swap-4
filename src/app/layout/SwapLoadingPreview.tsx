import type { ComponentChildren } from 'preact';
import { t } from '../../shared/i18n';

interface SwapLoadingPreviewProps {
  children?: ComponentChildren;
}

export function SwapLoadingPreview(props: SwapLoadingPreviewProps) {
  return (
    <section
      class="app-probe-shell"
      aria-busy={props.children ? undefined : true}
      aria-label={t('Detecting wallet environment')}
    >
      <div class={`swap-probe-card${props.children ? ' has-overlay' : ''}`}>
        <div class="swap-probe-blur" aria-hidden="true">
          <div class="swap-probe-row">
            <span />
            <strong />
          </div>
          <div class="swap-probe-input">
            <span />
            <strong />
          </div>
          <div class="swap-probe-switch" />
          <div class="swap-probe-input">
            <span />
            <strong />
          </div>
          <div class="swap-probe-meta" />
          <div class="swap-probe-button" />
        </div>
        {props.children ? (
          <div class="swap-probe-overlay">{props.children}</div>
        ) : (
          <p class="swap-probe-status">{t('Detecting wallet environment')}</p>
        )}
      </div>
    </section>
  );
}
