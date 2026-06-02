import { getChainAsset, getWalletAsset } from '../assets/asset-manifest';
import type { AppChain } from '../config/chains';
import { APP_ROUTES, type AppRoute } from '../app/routes';
import { routeHref } from '../app/router';
import { t, type Locale } from '../i18n';
import { nextThemeMode, type ThemeMode } from '../theme/theme';
import { compactWalletAddress } from '../tokens/address-format';
import type { WalletState, WalletTarget } from '../wallet/wallet-types';
import { SelectControl } from '../ui/SelectControl';

// 品牌 Logo 使用原图压缩后的本地小图，避免首屏加载 1024 大图。
const brandLogo = new URL('../assets/brand/momoswap-logo.png', import.meta.url).href;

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
  onOpenHistory: () => void;
  onThemeChange: (mode: ThemeMode) => void;
  onLocaleChange: (locale: Locale) => void;
}

export function AppHeader(props: AppHeaderProps) {
  const currentChain = props.chains.find((chain) => chain.id === props.chainId) ?? props.chains[0];
  const chainAsset = getChainAsset(currentChain.id);
  const walletAsset = props.wallet ? getWalletAsset(props.wallet.walletId) : undefined;
  const walletLabel = props.wallet
    ? compactWalletAddress(props.wallet.account)
    : props.wallets.length
      ? t('header.connectWallet')
      : t('header.openWallet');
  return (
    <header class="topbar">
      <a class="brand" href="#/swap" aria-label="MomoSwap">
        <img class="brand-mark" src={brandLogo} alt="" />
        <span class="brand-name">MomoSwap</span>
      </a>
      <nav class="main-nav desktop-nav" aria-label={t('header.mainNav')}>
        {APP_ROUTES.map((route) =>
          route.id === 'history' ? (
            <button class="nav-link nav-button" type="button" key={route.id} onClick={props.onOpenHistory}>
              {t(route.labelKey)}
            </button>
          ) : (
            <a
              class={`nav-link${props.activeRoute.id === route.id ? ' active' : ''}`}
              href={routeHref(route.path)}
              key={route.id}
            >
              {t(route.labelKey)}
            </a>
          ),
        )}
      </nav>
      <div class="top-actions">
        <button class="button chain-pill" type="button" onClick={props.onOpenNetwork} aria-label={t('header.network')}>
          <img class="asset-icon" src={chainAsset.src} alt="" />
          <span>{currentChain.name}</span>
          <span class="chevron-icon" aria-hidden="true" />
        </button>
        <SelectControl
          ariaLabel={t('header.language')}
          value={props.locale}
          onChange={props.onLocaleChange}
          options={[
            { value: 'zh-CN', label: t('header.localeZhCN') },
            { value: 'zh-TW', label: t('header.localeZhTW') },
            { value: 'en-US', label: t('header.localeEnUS') },
          ]}
        />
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
        <button class={`button primary wallet-action${props.wallet ? ' connected' : ''}`} type="button" onClick={props.onConnect}>
          {walletAsset ? <img class="wallet-action-icon" src={walletAsset.src} alt="" /> : null}
          {walletLabel}
        </button>
      </div>
      <nav class="mobile-bottom-nav" aria-label={t('header.mainNav')}>
        {APP_ROUTES.map((route) =>
          route.id === 'history' ? (
            <button class="mobile-bottom-nav-link" type="button" key={route.id} onClick={props.onOpenHistory}>
              {t(route.labelKey)}
            </button>
          ) : (
            <a
              class={`mobile-bottom-nav-link${props.activeRoute.id === route.id ? ' active' : ''}`}
              href={routeHref(route.path)}
              key={route.id}
            >
              {t(route.labelKey)}
            </a>
          ),
        )}
      </nav>
    </header>
  );
}
