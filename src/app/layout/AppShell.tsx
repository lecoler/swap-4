import { useEffect, useRef, useState } from 'preact/hooks';
import { getStoredLocale, initLocale, setLocale, t, type Locale } from '../../shared/i18n';
import { loadAppLocaleMessages, requestLocaleLoadIdleCallback } from '../../shared/i18n/app-locale-loader';
import { loadLocaleMessages } from '../../shared/i18n/locale-loader';
import { applyTheme, getStoredTheme, storeTheme, type ThemeMode } from '../../shared/theme/theme';
import { BrandLoader } from '../../shared/components/BrandLoader';
import { isSelectableEvmChainId, type SelectableNetwork } from '../../config/networks';
import {
  probeInjectedNetworks,
  readInjectedNetworkHints,
  type InjectedNetworkHints,
  type InjectedNetworkProbeResult,
} from '../network/injected-network-probe';
import { storeNetworkKind } from '../network/network-kind-persistence';
import { AppStateShell } from './AppStateShell';
import { DappBrowserRequiredState } from './DappBrowserRequiredState';
import { NetworkPendingShell } from './NetworkPendingShell';

type AppMode = 'probing' | 'choose' | 'evm' | 'solana' | 'none';
type EvmShellModule = typeof import('../../ecosystems/evm/EvmShell');
type EvmShellComponent = typeof import('../../ecosystems/evm/EvmShell').EvmShell;
type RpcSelectionRuntime = typeof import('../../ecosystems/evm/runtime/rpc-selection-runtime');
type SolanaShellComponent = typeof import('../../ecosystems/solana/SolanaShell').SolanaShell;

let evmShellModulePromise: Promise<EvmShellModule> | undefined;
let rpcSelectionRuntimePromise: Promise<RpcSelectionRuntime> | undefined;
let solanaShellPromise: Promise<SolanaShellComponent> | undefined;

function loadEvmShell(
  pathname = window.location.pathname,
  initialChainId?: number,
  preloadFeatureProfiles = true,
) {
  evmShellModulePromise ??= import('../../ecosystems/evm/EvmShell').catch((error) => {
    evmShellModulePromise = undefined;
    throw error;
  });
  return evmShellModulePromise.then(async (module) => {
    await module.preloadInitialEvmRoute(pathname, initialChainId, preloadFeatureProfiles);
    return module.EvmShell;
  });
}

function loadRpcSelectionRuntime() {
  rpcSelectionRuntimePromise ??= import('../../ecosystems/evm/runtime/rpc-selection-runtime');
  return rpcSelectionRuntimePromise;
}

function loadSolanaShell() {
  solanaShellPromise ??= import('../../ecosystems/solana/SolanaShell')
    .then((module) => module.SolanaShell)
    .catch((error) => {
      solanaShellPromise = undefined;
      throw error;
    });
  return solanaShellPromise;
}

function resolveMode(result: InjectedNetworkProbeResult): AppMode {
  const hasEvm = Boolean(result.evm?.chainId || result.hasStoredEvmWallet);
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

function preloadNetworkKind(kind: SelectableNetwork['networkKind']): void {
  if (kind === 'evm') {
    void loadEvmShell(window.location.pathname, undefined, false).catch(() => undefined);
    return;
  }
  void loadSolanaShell().catch(() => undefined);
}

export function AppShell() {
  const [mode, setMode] = useState<AppMode>('probing');
  const [locale, setLocaleState] = useState<Locale>(() => getStoredLocale());
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => getStoredTheme());
  const [, setLocaleRevision] = useState(0);
  const [initialEvmChainId, setInitialEvmChainId] = useState<number>();
  const [EvmShell, setEvmShell] = useState<EvmShellComponent>();
  const [evmStartupReady, setEvmStartupReady] = useState(false);
  const [SolanaShell, setSolanaShell] = useState<SolanaShellComponent>();
  const [solanaLoadFailed, setSolanaLoadFailed] = useState(false);
  const [solanaLoadRetryKey, setSolanaLoadRetryKey] = useState(0);
  const manualNetworkSelectedRef = useRef(false);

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
    const hintedKind = hintedNetworkKind(readInjectedNetworkHints());
    if (hintedKind) preloadNetworkKind(hintedKind);
    void probeInjectedNetworks()
      .then((result) => {
        if (!active || manualNetworkSelectedRef.current) return;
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
  }, [initialEvmChainId, locale, mode]);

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
    storeNetworkKind(network.networkKind);
    if (network.networkKind === 'evm') {
      setEvmStartupReady(false);
      setInitialEvmChainId(network.chainId);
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
          initialChainId={initialEvmChainId}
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
  if (mode === 'none') return <DappBrowserRequiredState locale={locale} onLocaleChange={changeLocale} />;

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
