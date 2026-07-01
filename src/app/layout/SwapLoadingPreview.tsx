import { t } from '../../shared/i18n';

export function SwapLoadingPreview() {
  return (
    <section class="app-probe-shell" aria-busy="true" aria-label={t('Detecting wallet environment')}>
      <div class="swap-probe-card">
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
        <p class="swap-probe-status">{t('Detecting wallet environment')}</p>
      </div>
    </section>
  );
}

