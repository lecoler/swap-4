import { useState } from 'preact/hooks';
import { getSelectableNetworks, type SelectableNetwork } from '../../config/networks';
import { BRAND_LOGO_SRC, BRAND_NAME } from '../../shared/brand';
import { NetworkSelectionDialog } from '../../shared/components/NetworkSelectionDialog';
import { SelectControl } from '../../shared/components/SelectControl';
import { BrandLoader } from '../../shared/components/BrandLoader';
import { t, type Locale } from '../../shared/i18n';
import { LOCALE_OPTIONS } from '../../shared/i18n/locale-options';
import type { ThemeMode } from '../../shared/theme/theme';
import { ThemeModeControl } from '../../shared/components/ThemeModeControl';

interface NetworkPendingShellProps {
  locale: Locale;
  status?: string;
  detecting?: boolean;
  runtimeLoading?: boolean;
  themeMode: ThemeMode;
  onLocaleChange: (locale: Locale) => void;
  onThemeChange: (mode: ThemeMode) => void;
  onPreloadNetwork?: (network: SelectableNetwork) => void;
  onSelectNetwork: (network: SelectableNetwork) => void;
}

export function NetworkPendingShell(props: NetworkPendingShellProps) {
  const [networkDialogOpen, setNetworkDialogOpen] = useState(!props.runtimeLoading);

  const selectNetwork = (network: SelectableNetwork) => {
    if (props.detecting) return;
    setNetworkDialogOpen(false);
    props.onSelectNetwork(network);
  };

  return (
    <>
      <main class="app-shell network-pending-shell">
        <header class="topbar" role="banner">
          <a class="brand" href="/" aria-label={BRAND_NAME}>
            <img class="brand-mark" src={BRAND_LOGO_SRC} alt="" width="36" height="36" decoding="async" fetchPriority="high" />
            <span class="brand-title" aria-hidden="true">{BRAND_NAME}</span>
          </a>
          <div class="top-actions">
            <button
              class="button app-button app-button-sm network-pending-chain-button"
              type="button"
              disabled={props.runtimeLoading}
              onClick={() => setNetworkDialogOpen(true)}
            >
              <span class="network-pending-chain-placeholder" aria-hidden="true" />
              <span>{t('Please select')}</span>
              <span class="chevron-icon" aria-hidden="true" />
            </button>
            <SelectControl
              ariaLabel={t('Language')}
              value={props.locale}
              onChange={props.onLocaleChange}
              options={LOCALE_OPTIONS}
            />
            <ThemeModeControl mode={props.themeMode} variant="header" onChange={props.onThemeChange} />
          </div>
        </header>

        <section
          class="swap-layout network-pending-layout"
          aria-label={t('Swap')}
          aria-busy={props.runtimeLoading ? 'true' : undefined}
        >
          <div class="swap-panel network-pending-card network-pending-blur" aria-hidden="true">
            <div class="panel-header">
              <div class="panel-title-block">
                <h1>{t('Swap tokens')}</h1>
              </div>
              <div class="panel-actions" aria-label={t('Trade tools')}>
                <button class="icon-button panel-action-button" type="button" disabled aria-label={t('Open K-line chart')} />
                <button class="icon-button panel-action-button" type="button" disabled aria-label={t('History')} />
                <button class="icon-button panel-action-button" type="button" disabled aria-label={t('Settings')} />
              </div>
            </div>
            <div class="amount-box">
              <div class="amount-meta w-row-between">
                <span class="amount-label-line">
                  <span class="amount-label">{t('Pay')}</span>
                </span>
                <span class="muted amount-balance">
                  <span class="balance-icon" />
                  <span>--</span>
                </span>
              </div>
              <div class="amount-row w-row-between">
                <span class="amount-input network-pending-amount-placeholder">0</span>
                <button class="token-button" type="button" disabled>
                  <span class="token-button-symbol">{t('Select')}</span>
                </button>
              </div>
            </div>
            <div class="switch-row">
              <button class="icon-button switch-button" type="button" disabled aria-label={t('Switch tokens')} />
            </div>
            <div class="amount-box">
              <div class="amount-meta w-row-between">
                <span class="amount-label-line">
                  <span class="amount-label">{t('Receive')}</span>
                </span>
                <span class="muted amount-balance">
                  <span class="balance-icon" />
                  <span>--</span>
                </span>
              </div>
              <div class="amount-row w-row-between">
                <span class="amount-input network-pending-amount-placeholder">0</span>
                <button class="token-button" type="button" disabled>
                  <span class="token-button-symbol">{t('Select')}</span>
                </button>
              </div>
            </div>
            <div class="swap-details-shell">
              <div class="swap-details-shell-inner" />
            </div>
            <button class="button primary app-button app-button-primary app-button-lg app-button-block swap-cta" type="button" disabled>
              <span class="app-button-content w-truncate">{t('Select network')}</span>
            </button>
          </div>
        </section>

        {props.runtimeLoading ? null : (
          <NetworkSelectionDialog
            open={networkDialogOpen}
            networks={getSelectableNetworks()}
            status={props.status}
            disabled={props.detecting}
            deferIcons={props.detecting}
            onClose={() => {
              if (!props.detecting) setNetworkDialogOpen(false);
            }}
            onPreload={props.onPreloadNetwork}
            onSelect={selectNetwork}
          />
        )}
      </main>
      {props.runtimeLoading ? (
        <div class="network-pending-runtime-loader">
          <BrandLoader ariaLabel={t('Loading trading interface')} />
        </div>
      ) : null}
    </>
  );
}
