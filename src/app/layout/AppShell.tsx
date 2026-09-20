import { createLazyModuleLoader } from '../../shared/async/lazy-module';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { getStoredLocale, initLocale, setLocale, t, type Locale } from '../../shared/i18n';
import { loadAppLocaleMessages, requestLocaleLoadIdleCallback } from '../../shared/i18n/app-locale-loader';
import { loadLocaleMessages } from '../../shared/i18n/locale-loader';
import { applyTheme, getStoredTheme, storeTheme, type ThemeMode } from '../../shared/theme/theme';
import { BrandLoader } from '../../shared/components/BrandLoader';
import { isSelectableEvmChainId, type SelectableNetwork } from '../../config/networks';
import {
  readInjectedNetworkHints,
  type InjectedNetworkHints,
  type InjectedNetworkProbeResult,
} from '../network/injected-network-hints';
import { storeNetworkKind } from '../network/network-kind-persistence';
import { replaceSwapNetworkUrl, swapNetworkFromPath } from '../swap-share-url';
import { AppStateShell } from './AppStateShell';
import { DappBrowserRequiredState } from './DappBrowserRequiredState';
import { NetworkPendingShell } from './NetworkPendingShell';

type AppMode = 'probing' | 'choose' | 'evm' | 'solana' | 'none';
type EvmShellModule = typeof import('../../ecosystems/evm/EvmShell');
type EvmShellComponent = typeof import('../../ecosystems/evm/EvmShell').EvmShell;
type InjectedNetworkMonitorModule = typeof import('../network/injected-network-monitor');
type InjectedNetworkMonitor = ReturnType<InjectedNetworkMonitorModule['startInjectedNetworkMonitor']>;
type RpcSelectionRuntime = typeof import('../../ecosystems/evm/runtime/rpc-selection-runtime');
type SolanaShellComponent = typeof import('../../ecosystems/solana/SolanaShell').SolanaShell;

let evmShellModulePromise: Promise<EvmShellModule> | undefined;

let rpcSelectionRuntimePromise: Promise<RpcSelectionRuntime> | undefined;

const loadInjectedNetworkMonitor = /* @__PURE__ */ createLazyModuleLoader(() => import('../network/injected-network-monitor'));

function loadEvmShell(
  pathname = window.location.pathname,
  initialChainId?: number,
  preloadFeatureProfiles = true,
) {
  evmShellModulePromise ??= import('../../ecosystems/evm/EvmShell').catch((error) => {
    evmShellModulePromise = undefined;
    throw error;
  });
  const routePromise = import('../../ecosystems/evm/evm-route-bootstrap').then((module) => (
    module.preloadInitialEvmRoute(pathname, initialChainId, preloadFeatureProfiles)
  ));
  return Promise.all([evmShellModulePromise, routePromise]).then(([module, route]) => {
    module.primeInitialEvmRoute(route);
    return module.EvmShell;
  });
}

function loadRpcSelectionRuntime() {
  rpcSelectionRuntimePromise ??= import('../../ecosystems/evm/runtime/rpc-selection-runtime');
  return rpcSelectionRuntimePromise;
}

const loadSolanaShell = /* @__PURE__ */ createLazyModuleLoader(() => import('../../ecosystems/solana/SolanaShell')
    .then((module) => module.SolanaShell));

function resolveMode(result: InjectedNetworkProbeResult): AppMode {
  const hasEvm = Boolean(result.evm?.detected || result.hasStoredEvmWallet);
  const hasSolana = Boolean(result.solana?.detected);
  if (hasEvm && hasSolana) {
    if (result.storedKind === 'solana') return 'solana';
    if (result.storedKind === 'evm' || result.hasStoredEvmWallet) return 'evm';
    return 'choose';
  }
  if (hasEvm) return 'evm';
  if (hasSolana) return 'solana';
  return 'none';
}

function hintedNetworkKind(hints: InjectedNetworkHints): SelectableNetwork['networkKind'] | undefined {
  if (hints.hasEvmProvider && !hints.hasSolanaProvider) return 'evm';
  if (hints.hasSolanaProvider && !hints.hasEvmProvider) return 'solana';
  if (hints.hasStoredEvmWallet) return 'evm';
  if (hints.hasEvmProvider && hints.hasSolanaProvider) return hints.storedKind;
  return undefined;
}

function preloadNetworkKind(kind: SelectableNetwork['networkKind'], initialChainId?: number): void {
  if (kind === 'evm') {
    void loadEvmShell(window.location.pathname, initialChainId, false).catch(() => undefined);
    return;
  }
  void loadSolanaShell().catch(() => undefined);
}

export function AppShell() {
  const [mode, setMode] = useState<AppMode>(() => swapNetworkFromPath(window.location.pathname)?.networkKind ?? 'probing');
  const [locale, setLocaleState] = useState<Locale>(() => getStoredLocale());
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => getStoredTheme());
  const [, setLocaleRevision] = useState(0);
  const [initialEvmChainId, setInitialEvmChainId] = useState<number | undefined>(() => {
    const network = swapNetworkFromPath(window.location.pathname);
    return network?.networkKind === 'evm' ? network.chainId : undefined;
  });
  const [initialChainSelectionRevision, setInitialChainSelectionRevision] = useState<number>();
  const [EvmShell, setEvmShell] = useState<EvmShellComponent>();
  const [evmStartupReady, setEvmStartupReady] = useState(false);
  const [SolanaShell, setSolanaShell] = useState<SolanaShellComponent>();
  const [solanaLoadFailed, setSolanaLoadFailed] = useState(false);
  const [solanaLoadRetryKey, setSolanaLoadRetryKey] = useState(0);
  const manualNetworkSelectedRef = useRef(false);
  const networkSelectionRevisionRef = useRef(0);
  const retryNetworkProbeRef = useRef<() => void>(() => undefined);
  const stopNetworkProbeRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    const initialLocale = initLocale();
    setLocaleState(initialLocale);
  }, []);

  useEffect(() => {
    applyTheme(themeMode);
  }, [themeMode]);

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
    let loading = false;
    let monitor: InjectedNetworkMonitor | undefined;

    const preloadFromHints = (hints: InjectedNetworkHints) => {
      const linkedNetwork = swapNetworkFromPath(window.location.pathname);
      if (linkedNetwork) {
        preloadNetworkKind(linkedNetwork.networkKind, linkedNetwork.networkKind === 'evm' ? linkedNetwork.chainId : undefined);
        return;
      }
      const hintedKind = hintedNetworkKind(hints);
      if (hintedKind) preloadNetworkKind(hintedKind);
    };
    const startMonitoring = (showPending = false) => {
      if (!active || manualNetworkSelectedRef.current) return;
      if (showPending) setMode('probing');
      if (monitor) {
        monitor.retry();
        return;
      }
      if (loading) return;

      loading = true;
      void loadInjectedNetworkMonitor()
        .then(({ startInjectedNetworkMonitor }) => {
          if (!active || manualNetworkSelectedRef.current) return;
          monitor = startInjectedNetworkMonitor({
            onHints: preloadFromHints,
            onResult: (result) => {
              if (!active || manualNetworkSelectedRef.current) return true;
              const linkedNetwork = swapNetworkFromPath(window.location.pathname);
              if (linkedNetwork) {
                if (linkedNetwork.networkKind === 'evm') setInitialEvmChainId(linkedNetwork.chainId);
                setMode(linkedNetwork.networkKind);
                return true;
              }
              const nextMode = resolveMode(result);
              if (nextMode === 'evm' && result.evm?.chainId && isSelectableEvmChainId(result.evm.chainId)) {
                setInitialEvmChainId(result.evm.chainId);
              }
              setMode(nextMode);
              return (
                nextMode === 'choose' ||
                (nextMode === 'evm' && Boolean(result.evm?.detected)) ||
                (nextMode === 'solana' && Boolean(result.solana?.detected))
              );
            },
            onError: () => {
              if (active && !manualNetworkSelectedRef.current && !swapNetworkFromPath(window.location.pathname)) setMode('none');
            },
          });
        })
        .catch(() => {
          if (active && !manualNetworkSelectedRef.current && !swapNetworkFromPath(window.location.pathname)) setMode('none');
        })
        .finally(() => {
          loading = false;
        });
    };

    preloadFromHints(readInjectedNetworkHints());
    const retryProbe = () => startMonitoring(true);
    const stopProbe = () => monitor?.stop();
    retryNetworkProbeRef.current = retryProbe;
    stopNetworkProbeRef.current = stopProbe;
    startMonitoring();

    return () => {
      active = false;
      monitor?.dispose();
      if (retryNetworkProbeRef.current === retryProbe) retryNetworkProbeRef.current = () => undefined;
      if (stopNetworkProbeRef.current === stopProbe) stopNetworkProbeRef.current = () => undefined;
    };
  }, []);

  useEffect(() => {
    const syncSharedNetwork = () => {
      const network = swapNetworkFromPath(window.location.pathname);
      if (!network) return;
      if (network.networkKind === 'evm') setInitialEvmChainId(network.chainId);
      setMode(network.networkKind);
    };
    window.addEventListener('popstate', syncSharedNetwork);
    return () => window.removeEventListener('popstate', syncSharedNetwork);
  }, []);

  useEffect(() => {
    if (mode !== 'evm') return;
    let active = true;
    setEvmStartupReady(false);
    const componentPromise = loadEvmShell(window.location.pathname, initialEvmChainId);
    const rpcStartupPromise = loadRpcSelectionRuntime()
      .then((runtime) => runtime.startAppRpcStartupSelection({ chainId: initialEvmChainId }))
      .catch(() => undefined);
    const localeModules = /^\/liquidity\/?$/.test(window.location.pathname)
      ? ['app', 'evm', 'liquidity'] as const
      : ['app', 'evm'] as const;
    const localePromise = loadLocaleMessages(locale, localeModules);
    void Promise.all([componentPromise, rpcStartupPromise, localePromise]).then(([component]) => {
      if (!active) return;
      setEvmShell(() => component);
      setEvmStartupReady(true);
    });
    return () => {
      active = false;
    };
  }, [initialEvmChainId, initialChainSelectionRevision, locale, mode]);

  useEffect(() => {
    if (mode !== 'solana') return;
    let active = true;
    setSolanaLoadFailed(false);
    void Promise.all([loadSolanaShell(), loadLocaleMessages(locale, ['app', 'solana'])])
      .then(([component]) => {
        if (active) setSolanaShell(() => component);
      })
      .catch((error) => {
        if (import.meta.env.DEV) console.error('Failed to load Solana shell', error);
        if (active) setSolanaLoadFailed(true);
      });
    return () => {
      active = false;
    };
  }, [locale, mode, solanaLoadRetryKey]);

  const chooseNetwork = (network: SelectableNetwork) => {
    manualNetworkSelectedRef.current = true;
    const selectionRevision = ++networkSelectionRevisionRef.current;
    stopNetworkProbeRef.current();
    storeNetworkKind(network.networkKind);
    replaceSwapNetworkUrl(network);
    if (network.networkKind === 'evm') {
      setEvmStartupReady(false);
      setInitialEvmChainId(network.chainId);
      setInitialChainSelectionRevision(selectionRevision);
      setMode('evm');
      return;
    }
    setSolanaLoadFailed(false);
    setMode('solana');
  };

  const retrySolanaLoad = () => {
    setSolanaLoadFailed(false);
    setSolanaLoadRetryKey((value) => value + 1);
  };

  const retryNetworkProbe = useCallback(() => {
    retryNetworkProbeRef.current();
  }, []);

  const preloadNetwork = (network: SelectableNetwork) => {
    preloadNetworkKind(network.networkKind);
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

  const changeTheme = (nextTheme: ThemeMode) => {
    storeTheme(nextTheme);
    setThemeMode(nextTheme);
    applyTheme(nextTheme);
  };

  if (mode === 'evm') {
    return EvmShell && evmStartupReady
      ? (
        <EvmShell
          key={initialChainSelectionRevision ?? 0}
          initialChainId={initialEvmChainId}
          initialChainSelectionRevision={initialChainSelectionRevision}
          onPreloadNetwork={preloadNetwork}
          onSelectNetwork={chooseNetwork}
        />
      )
      : (
        <RuntimeLoadingState
          locale={locale}
          themeMode={themeMode}
          onLocaleChange={changeLocale}
          onThemeChange={changeTheme}
        />
      );
  }
  if (mode === 'solana') {
    if (SolanaShell) {
      return (
        <SolanaShell
          routeLoading={<BrandLoader size={80} ariaLabel={t('Loading')} />}
          onPreloadNetwork={preloadNetwork}
          onSelectNetwork={chooseNetwork}
        />
      );
    }
    return solanaLoadFailed
      ? <SolanaLoadFailedState locale={locale} onLocaleChange={changeLocale} onRetry={retrySolanaLoad} />
      : (
        <RuntimeLoadingState
          locale={locale}
          themeMode={themeMode}
          onLocaleChange={changeLocale}
          onThemeChange={changeTheme}
        />
      );
  }
  if (mode === 'choose') {
    return (
      <NetworkPendingShell
        locale={locale}
        themeMode={themeMode}
        onLocaleChange={changeLocale}
        onThemeChange={changeTheme}
        onPreloadNetwork={preloadNetwork}
        onSelectNetwork={chooseNetwork}
      />
    );
  }
  if (mode === 'none') {
    return (
      <DappBrowserRequiredState
        locale={locale}
        onLocaleChange={changeLocale}
        onRetry={retryNetworkProbe}
      />
    );
  }

  return (
    <NetworkPendingShell
      locale={locale}
      themeMode={themeMode}
      status={t('Detecting wallet environment')}
      detecting
      onLocaleChange={changeLocale}
      onThemeChange={changeTheme}
      onPreloadNetwork={preloadNetwork}
      onSelectNetwork={chooseNetwork}
    />
  );
}

function RuntimeLoadingState(props: {
  locale: Locale;
  themeMode: ThemeMode;
  onLocaleChange: (locale: Locale) => void;
  onThemeChange: (mode: ThemeMode) => void;
}) {
  return (
    <NetworkPendingShell
      locale={props.locale}
      themeMode={props.themeMode}
      onLocaleChange={props.onLocaleChange}
      onThemeChange={props.onThemeChange}
      onSelectNetwork={() => undefined}
      runtimeLoading
    />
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
