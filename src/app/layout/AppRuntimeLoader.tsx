import { t } from '../../shared/i18n';

const mPath = 'M18 84 L18 20 L50 62 L82 20 L82 84';

export function AppRuntimeLoader() {
  return (
    <div class="app-runtime-loader" role="status" aria-live="polite" aria-label={t('Loading trading interface')}>
      <div class="app-runtime-loader-art" aria-hidden="true">
        <svg class="app-runtime-loader-svg" viewBox="0 0 100 100" focusable="false">
          <defs>
            <linearGradient id="runtime-m-loader-runner" x1="14" y1="84" x2="86" y2="20" gradientUnits="userSpaceOnUse">
              <stop offset="0" stop-color="var(--m-loader-start)" />
              <stop offset="0.5" stop-color="var(--m-loader-mid)" />
              <stop offset="1" stop-color="var(--m-loader-end)" />
            </linearGradient>
          </defs>
          <path class="m-loader-shadow" d={mPath} />
          <path class="m-loader-base" d={mPath} />
          <path class="m-loader-pulse" d={mPath} pathLength="1000" />
          <path class="m-loader-echo" d={mPath} pathLength="1000" />
          <circle class="m-loader-dot m-loader-dot-1" cx="18" cy="84" r="2.1" />
          <circle class="m-loader-dot m-loader-dot-2" cx="50" cy="62" r="1.8" />
          <circle class="m-loader-dot m-loader-dot-3" cx="82" cy="20" r="1.6" />
        </svg>
      </div>
      <div class="app-runtime-loader-meter" aria-hidden="true">
        <span />
      </div>
    </div>
  );
}
