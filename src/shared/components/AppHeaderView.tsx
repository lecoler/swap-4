import { routeHref } from '../../app/router';
import { NAV_ROUTES, type AppRoute } from '../../app/routes';
import { t, type Locale } from '../i18n';
import { LOCALE_OPTIONS } from '../i18n/locale-options';
import { BRAND_LOGO_SRC, BRAND_NAME } from '../brand';
import type { ThemeMode } from '../theme/theme';
import { SelectControl } from './SelectControl';
import { RouteNavContent } from './RouteNavContent';
import { MobileBottomNav } from './MobileBottomNav';
import { ThemeModeControl } from './ThemeModeControl';
import { ConnectWalletButton, WalletAccountButton } from './wallet/WalletActionButton';
import { AnnouncementBellButton } from '../announcements/AnnouncementBellButton';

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
  themeMode: ThemeMode;
  onNavigate: (route: AppRoute) => void;
  onOpenNetwork: () => void;
  onConnect: () => void;
  onLocaleChange: (locale: Locale) => void;
  onThemeChange: (mode: ThemeMode) => void;
  announcement?: {
    onOpen: () => void;
  };
}

export function AppHeaderView(props: AppHeaderViewProps) {
  const navRoutes = props.navRoutes ?? NAV_ROUTES;
  const homeRoute = navRoutes[0] ?? NAV_ROUTES[0];

  return (
    <>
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
            <img class="brand-mark" src={BRAND_LOGO_SRC} alt="" width="36" height="36" decoding="async" fetchPriority="high" />
            <span class="brand-title" aria-hidden="true">{BRAND_NAME}</span>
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
              <RouteNavContent route={route} />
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
          {props.announcement ? (
            <AnnouncementBellButton
              onClick={props.announcement.onOpen}
            />
          ) : null}
          <ThemeModeControl mode={props.themeMode} variant="header" onChange={props.onThemeChange} />
          {props.wallet.connected ? (
            <WalletAccountButton
              label={props.wallet.label}
              mobileLabel={props.wallet.mobileLabel}
              iconSrc={props.wallet.iconSrc}
              onClick={props.onConnect}
            />
          ) : (
            <ConnectWalletButton label={props.wallet.label} onClick={props.onConnect} />
          )}
        </div>
      </header>
      <MobileBottomNav activeRoute={props.activeRoute} routes={navRoutes} onNavigate={props.onNavigate} />
    </>
  );
}
