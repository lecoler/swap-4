import { getChainAsset } from '../assets/asset-manifest';
import type { AppChain } from '../config/chains';
import { APP_ROUTES, type AppRoute } from '../app/routes';
import { routeHref } from '../app/router';
import { nextLocale, t, type Locale } from '../i18n';
import { nextThemeMode, type ThemeMode } from '../theme/theme';
import type { WalletState, WalletTarget } from '../wallet/wallet-types';

interface AppHeaderProps {
  activeRoute: AppRoute;
  chains: AppChain[];
  chainId: number;
  wallet?: WalletState;
  wallets: WalletTarget[];
  themeMode: ThemeMode;
  locale: Locale;
  onOpenNetwork: () => void;
  onConnect: () => void;
  onThemeChange: (mode: ThemeMode) => void;
  onLocaleChange: (locale: Locale) => void;
}

function shortAddress(address: string): string {
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

export function AppHeader(props: AppHeaderProps) {
  const currentChain = props.chains.find((chain) => chain.id === props.chainId) ?? props.chains[0];
  const chainAsset = getChainAsset(currentChain.id);
  const walletLabel = props.wallet
    ? shortAddress(props.wallet.account)
    : props.wallets.length
      ? t('header.connectWallet')
      : t('header.openWallet');
  return (
    <header class="topbar">
      <a class="brand" href="#/swap" aria-label="MomoSwap">
        <span class="brand-mark">M</span>
        <span class="brand-name">MomoSwap</span>
      </a>
      <nav class="main-nav" aria-label="主导航">
        {APP_ROUTES.map((route) => (
          <a
            class={`nav-link${props.activeRoute.id === route.id ? ' active' : ''}`}
            href={routeHref(route.path)}
            key={route.id}
          >
            {t(route.labelKey)}
          </a>
        ))}
      </nav>
      <div class="top-actions">
        <button class="button chain-pill" type="button" onClick={props.onOpenNetwork} aria-label={t('header.network')}>
          <img class="asset-icon" src={chainAsset.src} alt="" />
          <span>{currentChain.name}</span>
          <span class="chevron">⌄</span>
        </button>
        <button
          class="icon-button"
          type="button"
          onClick={() => props.onLocaleChange(nextLocale(props.locale))}
          aria-label={t('header.language')}
        >
          {props.locale === 'zh-CN' ? '中' : 'EN'}
        </button>
        <button
          class="icon-button"
          type="button"
          onClick={() => props.onThemeChange(nextThemeMode(props.themeMode))}
          aria-label={
            props.themeMode === 'system'
              ? t('header.themeSystem')
              : props.themeMode === 'light'
                ? t('header.themeLight')
                : t('header.themeDark')
          }
        >
          {props.themeMode === 'dark' ? '☾' : props.themeMode === 'light' ? '☀' : '◐'}
        </button>
        <button class="button primary wallet-action" type="button" onClick={props.onConnect}>
          {walletLabel}
        </button>
      </div>
    </header>
  );
}
