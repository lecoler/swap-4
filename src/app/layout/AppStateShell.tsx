import type { ComponentChildren } from 'preact';
import { SelectControl } from '../../shared/components/SelectControl';
import { t, type Locale } from '../../shared/i18n';
import { LOCALE_OPTIONS } from '../../shared/i18n/locale-options';

interface AppStateShellProps {
  title: string;
  description?: string;
  locale: Locale;
  busy?: boolean;
  ariaLabel?: string;
  onLocaleChange: (locale: Locale) => void;
  children?: ComponentChildren;
}

export function AppStateShell(props: AppStateShellProps) {
  return (
    <main class="app-shell app-state-shell">
      <header class="topbar" role="banner">
        <a class="brand" href="/" aria-label="MuskSwap">
          <img class="brand-mark" src="/assets/brand/musk-logo.png" alt="" />
          <span class="brand-title" aria-hidden="true">
            <img class="brand-title-image brand-title-image-light" src="/assets/brand/nav-title-light.png" alt="" />
            <img class="brand-title-image brand-title-image-dark" src="/assets/brand/nav-title-dark.png" alt="" />
          </span>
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
        <div class="app-network-state">
          <h1>{props.title}</h1>
          {props.description ? <p>{props.description}</p> : null}
          {props.children}
        </div>
      </section>
    </main>
  );
}
