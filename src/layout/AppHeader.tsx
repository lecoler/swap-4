import { getChainAsset } from '../assets/asset-manifest';
import type { AppChain } from '../config/chains';
import { APP_ROUTES, type AppRoute } from '../app/routes';
import { routeHref } from '../app/router';
import { t, type Locale } from '../i18n';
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
      <nav class="main-nav" aria-label={t('header.mainNav')}>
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
          <span class="chevron-icon" aria-hidden="true" />
        </button>
        <label class="locale-select-wrap">
          <span class="visually-hidden">{t('header.language')}</span>
          <select
            class="locale-select"
            aria-label={t('header.language')}
            value={props.locale}
            onChange={(event) => props.onLocaleChange(event.currentTarget.value as Locale)}
          >
            <option value="zh-CN">{t('header.localeZhCN')}</option>
            <option value="zh-TW">{t('header.localeZhTW')}</option>
            <option value="en-US">{t('header.localeEnUS')}</option>
          </select>
          <span class="chevron-icon" aria-hidden="true" />
        </label>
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
