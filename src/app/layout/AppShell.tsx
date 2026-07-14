import { useEffect, useRef, useState } from 'preact/hooks';
import { getStoredLocale, initLocale, setLocale, t, type Locale } from '../../shared/i18n';
import { loadAppLocaleMessages, requestLocaleLoadIdleCallback } from '../../shared/i18n/app-locale-loader';
import { applyTheme, getStoredTheme } from '../../shared/theme/theme';
import { isSelectableEvmChainId, type SelectableNetwork } from '../../config/networks';
import { probeInjectedNetworks, type InjectedNetworkProbeResult } from '../network/injected-network-probe';
import { storeNetworkKind } from '../network/network-kind-persistence';
import { AppStateShell } from './AppStateShell';
import { AppRuntimeLoader } from './AppRuntimeLoader';
import { DappBrowserRequiredState } from './DappBrowserRequiredState';
import { NetworkPendingShell } from './NetworkPendingShell';
import { UnsupportedEvmNetworkState } from './UnsupportedEvmNetworkState';

type AppMode = 'probing' | 'choose' | 'evm' | 'evm-unsupported' | 'solana' | 'none';
type EvmShellComponent = typeof import('../../ecosystems/evm/EvmShell').EvmShell;
type SolanaShellComponent = typeof import('../../ecosystems/solana/SolanaShell').SolanaShell;

let evmShellPromise: Promise<EvmShellComponent> | undefined;
let solanaShellPromise: Promise<SolanaShellComponent> | undefined;

function loadEvmShell() {
  evmShellPromise ??= import('../../ecosystems/evm/EvmShell').then((module) => module.EvmShell);
  return evmShellPromise;
}

function loadSolanaShell() {
  solanaShellPromise ??= import('../../ecosystems/solana/SolanaShellEntry')
    .then((module) => module.loadSolanaShellComponent())
    .catch((error) => {
      solanaShellPromise = undefined;
      throw error;
    });
  return solanaShellPromise;
}

function resolveMode(result: InjectedNetworkProbeResult): AppMode {
  const hasReadableEvm = Boolean(result.evm?.chainId);
  const hasEvm = Boolean(hasReadableEvm || result.hasStoredEvmWallet);
  const hasSolana = Boolean(result.solana?.detected);
  const evmMode = result.evm?.chainId && !isSelectableEvmChainId(result.evm.chainId) ? 'evm-unsupported' : 'evm';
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
  const [initialEvmChainId, setInitialEvmChainId] = useState<number>();
  const [EvmShell, setEvmShell] = useState<EvmShellComponent>();
  const [SolanaShell, setSolanaShell] = useState<SolanaShellComponent>();
  const [solanaLoadFailed, setSolanaLoadFailed] = useState(false);
  const [solanaLoadRetryKey, setSolanaLoadRetryKey] = useState(0);
  const [networkProbeRetryKey, setNetworkProbeRetryKey] = useState(0);
  const manualNetworkSelectedRef = useRef(false);

  useEffect(() => {
    applyTheme(getStoredTheme());
    const initialLocale = initLocale();
    setLocaleState(initialLocale);
  }, []);

  useEffect(() => {
    if (locale === 'en-US') return undefined;
    let cancelled = false;
    const cancelIdleLoad = requestLocaleLoadIdleCallback(() => {
      void loadAppLocaleMessages(locale).then(() => {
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
        if (manualNetworkSelectedRef.current) return;
        const nextMode = resolveMode(result);
        if (nextMode === 'evm' && result.evm?.chainId && isSelectableEvmChainId(result.evm.chainId)) {
          setInitialEvmChainId(result.evm.chainId);
        }
        setMode(nextMode);
      })
      .catch(() => {
        if (active && !manualNetworkSelectedRef.current) setMode('none');
      });
    return () => {
      active = false;
    };
  }, [networkProbeRetryKey]);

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
    setSolanaLoadFailed(false);
    void loadSolanaShell()
      .then((component) => {
        if (active) setSolanaShell(() => component);
      })
      .catch((error) => {
        if (import.meta.env.DEV) console.error('Failed to load Solana shell', error);
        if (active) setSolanaLoadFailed(true);
      });
    return () => {
      active = false;
    };
  }, [mode, solanaLoadRetryKey]);

  const chooseNetwork = (network: SelectableNetwork) => {
    manualNetworkSelectedRef.current = true;
    storeNetworkKind(network.networkKind);
    if (network.networkKind === 'evm') {
      setInitialEvmChainId(network.chainId);
      setMode(isSelectableEvmChainId(network.chainId) ? 'evm' : 'evm-unsupported');
      return;
    }
    setSolanaLoadFailed(false);
    setMode('solana');
  };

  const retrySolanaLoad = () => {
    setSolanaLoadFailed(false);
    setSolanaLoadRetryKey((value) => value + 1);
  };

  const retryNetworkProbe = () => {
    manualNetworkSelectedRef.current = false;
    setMode('probing');
    setNetworkProbeRetryKey((value) => value + 1);
  };

  const changeLocale = (nextLocale: Locale) => {
    setLocale(nextLocale);
    setLocaleState(nextLocale);
    if (nextLocale === 'en-US') {
      setLocaleRevision((value) => value + 1);
      return;
    }
    void loadAppLocaleMessages(nextLocale).then(() => setLocaleRevision((value) => value + 1));
  };

  if (mode === 'evm') {
    return EvmShell
      ? <EvmShell initialChainId={initialEvmChainId} onSelectNetwork={chooseNetwork} />
      : <RuntimeLoadingState locale={locale} onLocaleChange={changeLocale} />;
  }
  if (mode === 'evm-unsupported') {
    return (
      <UnsupportedEvmNetworkState
        locale={locale}
        onLocaleChange={changeLocale}
        onSelectNetwork={chooseNetwork}
        onRetry={retryNetworkProbe}
      />
    );
  }
  if (mode === 'solana') {
    if (SolanaShell) return <SolanaShell onSelectNetwork={chooseNetwork} />;
    return solanaLoadFailed
      ? <SolanaLoadFailedState locale={locale} onLocaleChange={changeLocale} onRetry={retrySolanaLoad} />
      : <RuntimeLoadingState locale={locale} onLocaleChange={changeLocale} />;
  }
  if (mode === 'choose') {
    return <NetworkPendingShell locale={locale} onLocaleChange={changeLocale} onSelectNetwork={chooseNetwork} />;
  }
  if (mode === 'none') return <DappBrowserRequiredState locale={locale} onLocaleChange={changeLocale} />;

  return (
    <NetworkPendingShell
      locale={locale}
      status={t('Detecting wallet environment')}
      detecting
      onLocaleChange={changeLocale}
      onSelectNetwork={chooseNetwork}
    />
  );
}

function RuntimeLoadingState(props: { locale: Locale; onLocaleChange: (locale: Locale) => void }) {
  return (
    <AppStateShell
      title={t('Loading trading interface')}
      locale={props.locale}
      onLocaleChange={props.onLocaleChange}
      busy
      ariaLabel={t('Loading trading interface')}
      stateClass="app-runtime-loader-state"
      showTitle={false}
    >
      <AppRuntimeLoader />
    </AppStateShell>
  );
}

function SolanaLoadFailedState(props: {
  locale: Locale;
  onLocaleChange: (locale: Locale) => void;
  onRetry: () => void;
}) {
  return (
    <AppStateShell
      title={t('Solana interface failed to load')}
      description={t(
        'This does not mean your wallet is unsupported. Retry loading the Solana interface, then connect a Solana wallet from the wallet button.',
      )}
      locale={props.locale}
      onLocaleChange={props.onLocaleChange}
    >
      <button class="button primary" type="button" onClick={props.onRetry}>
        {t('Retry')}
      </button>
    </AppStateShell>
  );
}
