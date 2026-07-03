import { useState } from 'preact/hooks';
import { routeHref } from '../../app/router';
import { NAV_ROUTES, type AppRoute } from '../../app/routes';
import { t, type Locale } from '../i18n';
import { LOCALE_OPTIONS } from '../i18n/locale-options';
import { SelectControl } from './SelectControl';

export interface AppHeaderWalletView {
  label: string;
  mobileLabel?: string;
  iconSrc?: string;
  connected?: boolean;
}

export interface AppHeaderNetworkView {
  label: string;
  iconSrc?: string;
  mismatch?: boolean;
}

export interface AppHeaderViewProps {
  activeRoute: AppRoute;
  navRoutes?: AppRoute[];
  network: AppHeaderNetworkView;
  wallet: AppHeaderWalletView;
  locale: Locale;
  onNavigate: (route: AppRoute) => void;
  onOpenNetwork: () => void;
  onConnect: () => void;
  onLocaleChange: (locale: Locale) => void;
}

const brandLogo = '/assets/brand/musk-logo.svg';
const brandTitleDark = '/assets/brand/nav-title-dark.png';
const brandTitleLight = '/assets/brand/nav-title-light.png';

export function AppHeaderView(props: AppHeaderViewProps) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const navRoutes = props.navRoutes ?? NAV_ROUTES;
  const homeRoute = navRoutes[0] ?? NAV_ROUTES[0];
  const navigateMobileRoute = (route: AppRoute) => {
    props.onNavigate(route);
    setMobileNavOpen(false);
  };

  return (
    <header class="topbar">
      <div class="brand-route-group">
        <a
          class="brand"
          href={routeHref('/swap')}
          aria-label="MuskSwap"
          onClick={(event) => {
            event.preventDefault();
            props.onNavigate(homeRoute);
          }}
        >
          <img class="brand-mark" src={brandLogo} alt="" />
          <span class="brand-title" aria-hidden="true">
            <img class="brand-title-image brand-title-image-light" src={brandTitleLight} alt="" />
            <img class="brand-title-image brand-title-image-dark" src={brandTitleDark} alt="" />
          </span>
        </a>
      </div>
      <nav class="main-nav desktop-nav" aria-label={t('Main navigation')}>
        {navRoutes.map((route) => (
          <a
            class={`nav-link${props.activeRoute.id === route.id ? ' active' : ''}`}
            href={routeHref(route.path)}
            key={route.id}
            onClick={(event) => {
              event.preventDefault();
              props.onNavigate(route);
            }}
          >
            {t(route.labelKey)}
          </a>
        ))}
      </nav>
      <div class="top-actions">
        <button
          class={`button chain-pill${props.network.mismatch ? ' mismatch' : ''}`}
          title={props.network.label}
          type="button"
          onClick={props.onOpenNetwork}
          aria-label={props.network.mismatch ? t('Network mismatch') : t('Select network')}
        >
          {props.network.iconSrc ? <img class="asset-icon" src={props.network.iconSrc} alt="" /> : null}
          <span>{props.network.mismatch ? t('Network mismatch') : props.network.label}</span>
          <span class="chevron-icon" aria-hidden="true" />
        </button>
        <SelectControl
          ariaLabel={t('Language')}
          value={props.locale}
          onChange={props.onLocaleChange}
          options={LOCALE_OPTIONS}
        />
        <button
          class={`button primary wallet-action${props.wallet.connected ? ' connected' : ''}`}
          type="button"
          aria-label={props.wallet.label}
          onClick={props.onConnect}
        >
          {props.wallet.iconSrc ? <img class="wallet-action-icon" src={props.wallet.iconSrc} alt="" /> : null}
          <span class="wallet-action-label wallet-action-label-full">{props.wallet.label}</span>
          {props.wallet.mobileLabel ? <span class="wallet-action-label wallet-action-label-mobile">{props.wallet.mobileLabel}</span> : null}
        </button>
        <button
          class="mobile-menu-button"
          type="button"
          aria-label={t('Open navigation menu')}
          aria-expanded={mobileNavOpen}
          onClick={() => setMobileNavOpen(true)}
        >
          <svg class="mobile-menu-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M4 7h16" />
            <path d="M4 12h16" />
            <path d="M4 17h16" />
          </svg>
        </button>
      </div>
      {mobileNavOpen ? (
        <button
          class="mobile-nav-backdrop"
          type="button"
          aria-label={t('Close navigation menu')}
          onClick={() => setMobileNavOpen(false)}
        />
      ) : null}
      <aside class={`mobile-nav-drawer${mobileNavOpen ? ' open' : ''}`} aria-hidden={!mobileNavOpen}>
        <div class="mobile-nav-panel-header">
          <strong>{t('Main navigation')}</strong>
          <button class="icon-button" type="button" aria-label={t('Close navigation menu')} onClick={() => setMobileNavOpen(false)}>
            <span class="close-icon" aria-hidden="true" />
          </button>
        </div>
        <nav class="mobile-nav-links" aria-label={t('Main navigation')}>
          {navRoutes.map((route) => (
            <a
              class={`mobile-nav-item${props.activeRoute.id === route.id ? ' active' : ''}`}
              href={routeHref(route.path)}
              key={route.id}
              onClick={(event) => {
                event.preventDefault();
                navigateMobileRoute(route);
              }}
            >
              {t(route.labelKey)}
            </a>
          ))}
        </nav>
      </aside>
    </header>
  );
}
