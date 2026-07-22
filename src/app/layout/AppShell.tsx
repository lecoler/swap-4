import { useEffect, useRef, useState } from 'preact/hooks';
import { getStoredLocale, initLocale, setLocale, t, type Locale } from '../../shared/i18n';
import { loadAppLocaleMessages, requestLocaleLoadIdleCallback } from '../../shared/i18n/app-locale-loader';
import { applyTheme, getStoredTheme } from '../../shared/theme/theme';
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
type EvmShellComponent = typeof import('../../ecosystems/evm/EvmShell').EvmShell;
type RpcSelectionRuntime = typeof import('../../ecosystems/evm/runtime/rpc-selection-runtime');
type SolanaShellComponent = typeof import('../../ecosystems/solana/SolanaShell').SolanaShell;

const MIN_BRANDED_RUNTIME_LOADING_MS = 600;

let evmShellPromise: Promise<EvmShellComponent> | undefined;
let rpcSelectionRuntimePromise: Promise<RpcSelectionRuntime> | undefined;
let solanaShellPromise: Promise<SolanaShellComponent> | undefined;

function loadEvmShell() {
  evmShellPromise ??= import('../../ecosystems/evm/EvmShell').then((module) => module.EvmShell);
  return evmShellPromise;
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

function createMinimumBrandedLoadingDelay(): { promise: Promise<void>; cancel: () => void } {
  let timer: number | undefined;
  let settle: (() => void) | undefined;
  const promise = new Promise<void>((resolve) => {
    settle = resolve;
    timer = window.setTimeout(resolve, MIN_BRANDED_RUNTIME_LOADING_MS);
  });
  return {
    promise,
    cancel: () => {
      if (timer !== undefined) window.clearTimeout(timer);
      settle?.();
    },
  };
}

function resolveMode(result: InjectedNetworkProbeResult): AppMode {
  const hasReadableEvm = Boolean(result.evm?.chainId);
  const hasEvm = Boolean(hasReadableEvm || result.hasStoredEvmWallet);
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
    void loadEvmShell().catch(() => undefined);
    return;
  }
  void loadSolanaShell().catch(() => undefined);
}

export function AppShell() {
  const [mode, setMode] = useState<AppMode>('probing');
  const [locale, setLocaleState] = useState<Locale>(() => getStoredLocale());
  const [, setLocaleRevision] = useState(0);
  const [initialEvmChainId, setInitialEvmChainId] = useState<number>();
  const [EvmShell, setEvmShell] = useState<EvmShellComponent>();
  const [evmStartupReady, setEvmStartupReady] = useState(false);
  const [SolanaShell, setSolanaShell] = useState<SolanaShellComponent>();
  const [solanaLoadFailed, setSolanaLoadFailed] = useState(false);
  const [solanaLoadRetryKey, setSolanaLoadRetryKey] = useState(0);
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
    const hintedKind = hintedNetworkKind(readInjectedNetworkHints());
    if (hintedKind) preloadNetworkKind(hintedKind);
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
  }, []);

  useEffect(() => {
    if (mode !== 'evm') return;
    let active = true;
    setEvmStartupReady(false);
    const minimumLoading = createMinimumBrandedLoadingDelay();
    const componentPromise = loadEvmShell();
    const rpcStartupPromise = loadRpcSelectionRuntime()
      .then((runtime) => runtime.startAppRpcStartupSelection({ chainId: initialEvmChainId }))
      .catch(() => undefined);
    void Promise.all([componentPromise, rpcStartupPromise, minimumLoading.promise]).then(([component]) => {
      if (!active) return;
      setEvmShell(() => component);
      setEvmStartupReady(true);
    });
    return () => {
      active = false;
      minimumLoading.cancel();
    };
  }, [initialEvmChainId, mode]);

  useEffect(() => {
    if (mode !== 'solana') return;
    let active = true;
    setSolanaLoadFailed(false);
    const minimumLoading = createMinimumBrandedLoadingDelay();
    void Promise.all([loadSolanaShell(), minimumLoading.promise])
      .then(([component]) => {
        if (active) setSolanaShell(() => component);
      })
      .catch((error) => {
        if (import.meta.env.DEV) console.error('Failed to load Solana shell', error);
        if (active) setSolanaLoadFailed(true);
      });
    return () => {
      active = false;
      minimumLoading.cancel();
    };
  }, [mode, solanaLoadRetryKey]);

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

  if (mode === 'evm') {
    return EvmShell && evmStartupReady
      ? (
        <EvmShell
          initialChainId={initialEvmChainId}
          onPreloadNetwork={preloadNetwork}
          onSelectNetwork={chooseNetwork}
        />
      )
      : <RuntimeLoadingState locale={locale} onLocaleChange={changeLocale} />;
  }
  if (mode === 'solana') {
    if (SolanaShell) {
      return <SolanaShell onPreloadNetwork={preloadNetwork} onSelectNetwork={chooseNetwork} />;
    }
    return solanaLoadFailed
      ? <SolanaLoadFailedState locale={locale} onLocaleChange={changeLocale} onRetry={retrySolanaLoad} />
      : <RuntimeLoadingState locale={locale} onLocaleChange={changeLocale} />;
  }
  if (mode === 'choose') {
    return (
      <NetworkPendingShell
        locale={locale}
        onLocaleChange={changeLocale}
        onPreloadNetwork={preloadNetwork}
        onSelectNetwork={chooseNetwork}
      />
    );
  }
  if (mode === 'none') return <DappBrowserRequiredState locale={locale} onLocaleChange={changeLocale} />;

  return (
    <NetworkPendingShell
      locale={locale}
      status={t('Detecting wallet environment')}
      detecting
      onLocaleChange={changeLocale}
      onPreloadNetwork={preloadNetwork}
      onSelectNetwork={chooseNetwork}
    />
  );
}

function RuntimeLoadingState(props: { locale: Locale; onLocaleChange: (locale: Locale) => void }) {
  return (
    <NetworkPendingShell
      locale={props.locale}
      onLocaleChange={props.onLocaleChange}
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
