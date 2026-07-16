import type { ComponentChildren } from 'preact';
import { SelectControl } from '../../shared/components/SelectControl';
import { BRAND_LOGO_SRC, BRAND_NAME } from '../../shared/brand';
import { t, type Locale } from '../../shared/i18n';
import { LOCALE_OPTIONS } from '../../shared/i18n/locale-options';

interface AppStateShellProps {
  title: string;
  description?: string;
  locale: Locale;
  busy?: boolean;
  ariaLabel?: string;
  stateClass?: string;
  showTitle?: boolean;
  onLocaleChange: (locale: Locale) => void;
  children?: ComponentChildren;
}

export function AppStateShell(props: AppStateShellProps) {
  const stateClass = ['app-network-state', props.stateClass].filter(Boolean).join(' ');
  const showTitle = props.showTitle ?? true;

  return (
    <main class="app-shell app-state-shell">
      <header class="topbar" role="banner">
        <a class="brand" href="/" aria-label={BRAND_NAME}>
          <img class="brand-mark" src={BRAND_LOGO_SRC} alt="" width="36" height="36" decoding="async" fetchPriority="high" />
          <span class="brand-title" aria-hidden="true">{BRAND_NAME}</span>
        </a>
        <div class="top-actions">
          <SelectControl
            ariaLabel={t('Language')}
            value={props.locale}
            onChange={props.onLocaleChange}
            options={LOCALE_OPTIONS}
          />
        </div>
      </header>
      <section class="app-probe-shell" aria-busy={props.busy ? 'true' : undefined} aria-label={props.ariaLabel}>
        <div class={stateClass}>
          {showTitle ? <h1>{props.title}</h1> : <span class="sr-only">{props.title}</span>}
          {props.description ? <p>{props.description}</p> : null}
          {props.children}
        </div>
      </section>
    </main>
  );
}
