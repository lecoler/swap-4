import { useState } from 'preact/hooks';
import { getSelectableNetworks, type SelectableNetwork } from '../../config/networks';
import { NetworkSelectionDialog } from '../../shared/components/NetworkSelectionDialog';
import { t, type Locale } from '../../shared/i18n';
import { LOCALE_OPTIONS } from '../../shared/i18n/locale-options';

interface NetworkPendingShellProps {
  locale: Locale;
  onLocaleChange: (locale: Locale) => void;
  onSelectNetwork: (network: SelectableNetwork) => void;
}

export function NetworkPendingShell(props: NetworkPendingShellProps) {
  const [networkDialogOpen, setNetworkDialogOpen] = useState(true);

  const selectNetwork = (network: SelectableNetwork) => {
    setNetworkDialogOpen(false);
    props.onSelectNetwork(network);
  };

  return (
    <main class="app-shell network-pending-shell">
      <header class="topbar" role="banner">
        <a class="brand" href="/" aria-label="MuskSwap">
          <img class="brand-mark" src="/assets/brand/musk-logo.png" alt="" />
          <span class="brand-title" aria-hidden="true">
            <img class="brand-title-image brand-title-image-light" src="/assets/brand/nav-title-light.png" alt="" />
            <img class="brand-title-image brand-title-image-dark" src="/assets/brand/nav-title-dark.png" alt="" />
          </span>
        </a>
        <div class="top-actions">
          <button
            class="button app-button app-button-sm network-pending-chain-button"
            type="button"
            onClick={() => setNetworkDialogOpen(true)}
          >
            <span class="network-pending-chain-placeholder" aria-hidden="true" />
            <span>{t('Please select')}</span>
            <span class="chevron-icon" aria-hidden="true" />
          </button>
          <label class="select network-pending-locale">
            <span class="sr-only">{t('Language')}</span>
            <select value={props.locale} onChange={(event) => props.onLocaleChange(event.currentTarget.value as Locale)}>
              {LOCALE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </header>

      <section class="swap-layout network-pending-layout" aria-label={t('Swap')}>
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

      <NetworkSelectionDialog
        open={networkDialogOpen}
        networks={getSelectableNetworks()}
        onClose={() => setNetworkDialogOpen(false)}
        onSelect={selectNetwork}
      />
    </main>
  );
}
