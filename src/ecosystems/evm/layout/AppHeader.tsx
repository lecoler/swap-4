import { useState } from 'preact/hooks';
import { getChainAsset, getWalletAsset } from '../assets/asset-manifest';
import type { AppChain } from '../config/chains';
import { NAV_ROUTES, type AppRoute } from '../../../app/routes';
import { routeHref } from '../../../app/router';
import { t, type Locale } from '../../../shared/i18n';
import { LOCALE_OPTIONS } from '../../../shared/i18n/locale-options';
import { SelectControl } from '../../../shared/components/SelectControl';
import { compactWalletAddress } from '../domains/tokens/address-format';
import type { WalletState, WalletTarget } from '../domains/wallet/wallet-types';

// 品牌 Logo 使用 public 静态路径，避免进入首屏 JS 模块图。
const brandLogo = '/assets/brand/musk-logo.svg';
const brandTitleDark = '/assets/brand/nav-title-dark.png';
const brandTitleLight = '/assets/brand/nav-title-light.png';

interface AppHeaderProps {
  activeRoute: AppRoute;
  chains: AppChain[];
  chainId: number;
  wallet?: WalletState;
  wallets: WalletTarget[];
  locale: Locale;
  onNavigate: (route: AppRoute) => void;
  onOpenNetwork: () => void;
  onConnect: () => void;
  onLocaleChange: (locale: Locale) => void;
}

export function AppHeader(props: AppHeaderProps) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const currentChain = props.chains.find((chain) => chain.id === props.chainId) ?? props.chains[0];
  const chainAsset = getChainAsset(currentChain.id);
  const walletNetworkMismatch = Boolean(props.wallet && props.wallet.chainId !== props.chainId);
  const walletAsset = props.wallet ? getWalletAsset(props.wallet.walletId) : undefined;
  const walletLabel = props.wallet ? compactWalletAddress(props.wallet.account) : t('Connect Wallet');
  const mobileWalletLabel = props.wallet ? `...${props.wallet.account.slice(-4)}` : walletLabel;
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
            props.onNavigate(NAV_ROUTES[0]);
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
        {NAV_ROUTES.map((route) => (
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
          class={`button chain-pill${walletNetworkMismatch ? ' mismatch' : ''}`}
          title={walletNetworkMismatch ? t('Wallet network does not match the selected app network') : currentChain.name}
          type="button"
          onClick={props.onOpenNetwork}
          aria-label={walletNetworkMismatch ? t('Network mismatch') : t('Select network')}
        >
          <img class="asset-icon" src={chainAsset.src} alt="" />
          <span>{walletNetworkMismatch ? t('Network mismatch') : currentChain.name}</span>
          <span class="chevron-icon" aria-hidden="true" />
        </button>
        <SelectControl
          ariaLabel={t('Language')}
          value={props.locale}
          onChange={props.onLocaleChange}
          options={LOCALE_OPTIONS}
        />
        <button
          class={`button primary wallet-action${props.wallet ? ' connected' : ''}`}
          type="button"
          aria-label={walletLabel}
          onClick={props.onConnect}
        >
          {walletAsset ? <img class="wallet-action-icon" src={walletAsset.src} alt="" /> : null}
          <span class="wallet-action-label wallet-action-label-full">{walletLabel}</span>
          {props.wallet ? <span class="wallet-action-label wallet-action-label-mobile">{mobileWalletLabel}</span> : null}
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
          {NAV_ROUTES.map((route) => (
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
