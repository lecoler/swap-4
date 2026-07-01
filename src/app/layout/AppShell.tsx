import { useEffect, useState } from 'preact/hooks';
import { getStoredLocale, initLocale, setLocale, t, type Locale } from '../../shared/i18n';
import { loadLocaleMessages, requestLocaleLoadIdleCallback } from '../../shared/i18n/locale-loader';
import { applyTheme, getStoredTheme } from '../../shared/theme/theme';
import { probeInjectedNetworks, type InjectedNetworkProbeResult } from '../network/injected-network-probe';
import { storeNetworkKind, type NetworkKind } from '../network/network-kind-persistence';
import { DappBrowserRequiredState } from './DappBrowserRequiredState';
import { NetworkKindDialog } from './NetworkKindDialog';
import { SwapLoadingPreview } from './SwapLoadingPreview';
import { UnsupportedEvmNetworkState } from './UnsupportedEvmNetworkState';

type AppMode = 'probing' | 'choose' | 'evm' | 'evm-unsupported' | 'solana' | 'none';
type EvmShellComponent = typeof import('../../ecosystems/evm/EvmShell').EvmShell;
type SolanaUnsupportedComponent = typeof import('../../ecosystems/solana/SolanaUnsupportedState').SolanaUnsupportedState;

let evmShellPromise: Promise<EvmShellComponent> | undefined;
let solanaStatePromise: Promise<SolanaUnsupportedComponent> | undefined;
const SUPPORTED_LIGHTWEIGHT_EVM_CHAIN_IDS = new Set([56]);

function loadEvmShell() {
  evmShellPromise ??= import('../../ecosystems/evm/EvmShell').then((module) => module.EvmShell);
  return evmShellPromise;
}

function loadSolanaUnsupportedState() {
  solanaStatePromise ??= import('../../ecosystems/solana/SolanaUnsupportedState').then(
    (module) => module.SolanaUnsupportedState,
  );
  return solanaStatePromise;
}

function resolveMode(result: InjectedNetworkProbeResult): AppMode {
  const hasReadableEvm = Boolean(result.evm?.chainId);
  const hasEvm = Boolean(hasReadableEvm || result.hasStoredEvmWallet);
  const hasSolana = Boolean(result.solana?.detected);
  const evmMode = result.evm?.chainId && !SUPPORTED_LIGHTWEIGHT_EVM_CHAIN_IDS.has(result.evm.chainId) ? 'evm-unsupported' : 'evm';
  if (hasEvm && hasSolana) {
    if (result.storedKind === 'evm') return evmMode;
    if (result.storedKind === 'solana') return 'solana';
    return 'choose';
  }
  if (hasEvm) return evmMode;
  if (hasSolana) return 'solana';
  return 'none';
}

export function AppShell() {
  const [mode, setMode] = useState<AppMode>('probing');
  const [locale, setLocaleState] = useState<Locale>(() => getStoredLocale());
  const [, setLocaleRevision] = useState(0);
  const [probeResult, setProbeResult] = useState<InjectedNetworkProbeResult>();
  const [EvmShell, setEvmShell] = useState<EvmShellComponent>();
  const [SolanaUnsupportedState, setSolanaUnsupportedState] = useState<SolanaUnsupportedComponent>();

  useEffect(() => {
    applyTheme(getStoredTheme());
    const initialLocale = initLocale();
    setLocaleState(initialLocale);
  }, []);

  useEffect(() => {
    if (locale === 'en-US') return undefined;
    let cancelled = false;
    const cancelIdleLoad = requestLocaleLoadIdleCallback(() => {
      void loadLocaleMessages(locale).then(() => {
        if (!cancelled) setLocaleRevision((value) => value + 1);
      });
    });
    return () => {
      cancelled = true;
      cancelIdleLoad();
    };
  }, [locale]);

  useEffect(() => {
    let active = true;
    void probeInjectedNetworks()
      .then((result) => {
        if (!active) return;
        setProbeResult(result);
        setMode(resolveMode(result));
      })
      .catch(() => {
        if (active) setMode('none');
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (mode !== 'evm') return;
    let active = true;
    void loadEvmShell().then((component) => {
      if (active) setEvmShell(() => component);
    });
    return () => {
      active = false;
    };
  }, [mode]);

  useEffect(() => {
    if (mode !== 'solana') return;
    let active = true;
    void loadSolanaUnsupportedState().then((component) => {
      if (active) setSolanaUnsupportedState(() => component);
    });
    return () => {
      active = false;
    };
  }, [mode]);

  const chooseNetworkKind = (kind: NetworkKind) => {
    storeNetworkKind(kind);
    if (
      kind === 'evm' &&
      probeResult?.evm?.chainId &&
      !SUPPORTED_LIGHTWEIGHT_EVM_CHAIN_IDS.has(probeResult.evm.chainId)
    ) {
      setMode('evm-unsupported');
      return;
    }
    setMode(kind);
  };

  const changeLocale = (nextLocale: Locale) => {
    setLocale(nextLocale);
    setLocaleState(nextLocale);
    if (nextLocale === 'en-US') {
      setLocaleRevision((value) => value + 1);
      return;
    }
    void loadLocaleMessages(nextLocale).then(() => setLocaleRevision((value) => value + 1));
  };

  if (mode === 'evm') return EvmShell ? <EvmShell /> : <SwapLoadingPreview />;
  if (mode === 'evm-unsupported') return <UnsupportedEvmNetworkState />;
  if (mode === 'solana') return SolanaUnsupportedState ? <SolanaUnsupportedState /> : <SwapLoadingPreview />;
  if (mode === 'choose') return <NetworkKindDialog onSelect={chooseNetworkKind} />;
  if (mode === 'none') return <DappBrowserRequiredState />;

  return (
    <main class="app-shell">
      <div class="app-light-topbar">
        <a class="brand" href="/" aria-label="MuskSwap">
          <img class="brand-mark" src="/assets/brand/musk-logo.png" alt="" />
          <span class="brand-title" aria-hidden="true">
            <img class="brand-title-image brand-title-image-light" src="/assets/brand/nav-title-light.png" alt="" />
            <img class="brand-title-image brand-title-image-dark" src="/assets/brand/nav-title-dark.png" alt="" />
          </span>
        </a>
        <label class="app-light-locale">
          <span class="sr-only">{t('Language')}</span>
          <select value={locale} onChange={(event) => changeLocale(event.currentTarget.value as Locale)}>
            <option value="en-US">English</option>
            <option value="zh-CN">简体中文</option>
            <option value="zh-TW">繁體中文</option>
          </select>
        </label>
      </div>
      <SwapLoadingPreview />
    </main>
  );
}
