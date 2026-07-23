import { getChainAsset, getWalletAsset } from '../assets/asset-manifest';
import type { AppChain } from '../config/chains';
import { NAV_ROUTES, type AppRoute } from '../../../app/routes';
import { routeHref } from '../../../app/router';
import { t, type Locale } from '../../../shared/i18n';
import { LOCALE_OPTIONS } from '../../../shared/i18n/locale-options';
import { SelectControl } from '../../../shared/components/SelectControl';
import { RouteNavContent } from '../../../shared/components/RouteNavContent';
import { MobileBottomNav } from '../../../shared/components/MobileBottomNav';
import { BRAND_LOGO_SRC, BRAND_NAME } from '../../../shared/brand';
import type { ThemeMode } from '../../../shared/theme/theme';
import { ThemeModeControl } from '../../../shared/components/ThemeModeControl';
import { ConnectWalletButton, WalletAccountButton } from '../../../shared/components/wallet/WalletActionButton';
import { compactWalletAddress } from '../domains/tokens/address-format';
import type { WalletState, WalletTarget } from '../domains/wallet/wallet-types';
import { AnnouncementBellButton } from '../../../shared/announcements/AnnouncementBellButton';
import { NetworkWarningIcon } from '../../../shared/components/NetworkWarningIcon';

interface AppHeaderProps {
  activeRoute: AppRoute;
  chains: AppChain[];
  chainId: number;
  wallet?: WalletState;
  wallets: WalletTarget[];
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

export function AppHeader(props: AppHeaderProps) {
  const currentChain = props.chains.find((chain) => chain.id === props.chainId) ?? props.chains[0];
  const chainAsset = getChainAsset(currentChain.id);
  const walletNetworkMismatch = Boolean(props.wallet && props.wallet.chainId !== props.chainId);
  const walletAsset = props.wallet ? getWalletAsset(props.wallet.walletId) : undefined;
  const walletLabel = props.wallet ? compactWalletAddress(props.wallet.account) : t('Connect Wallet');
  const mobileWalletLabel = props.wallet ? `...${props.wallet.account.slice(-4)}` : walletLabel;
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
              props.onNavigate(NAV_ROUTES[0]);
            }}
          >
            <img class="brand-mark" src={BRAND_LOGO_SRC} alt="" width="36" height="36" decoding="async" fetchPriority="high" />
            <span class="brand-title" aria-hidden="true">{BRAND_NAME}</span>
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
              <RouteNavContent route={route} />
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
            {walletNetworkMismatch
              ? <NetworkWarningIcon className="asset-icon network-warning-icon" />
              : <img class="asset-icon" src={chainAsset.src} alt="" />}
            <span>{walletNetworkMismatch ? t('Network mismatch') : currentChain.name}</span>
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
          {props.wallet ? (
            <WalletAccountButton
              label={walletLabel}
              mobileLabel={mobileWalletLabel}
              iconSrc={walletAsset?.src}
              onClick={props.onConnect}
            />
          ) : (
            <ConnectWalletButton label={walletLabel} onClick={props.onConnect} />
          )}
        </div>
      </header>
      <MobileBottomNav activeRoute={props.activeRoute} routes={NAV_ROUTES} onNavigate={props.onNavigate} />
    </>
  );
}
