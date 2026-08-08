import {
  hasEvmRequest,
  isRecord,
  readInjectedNetworkHints,
  type Eip1193LiteProvider,
  type InjectedNetworkHints,
  type InjectedNetworkProbeResult,
  type ProbeWindow,
} from './injected-network-hints';
import { probeInjectedNetworks } from './injected-network-probe';

export const INJECTED_NETWORK_POLL_INTERVAL_MS = 1_500;

export interface InjectedProviderObserver {
  getEvmProviders: () => readonly Eip1193LiteProvider[];
  requestEvmProviders: () => void;
  dispose: () => void;
}

export interface InjectedNetworkMonitor {
  retry: () => void;
  stop: () => void;
  dispose: () => void;
}

interface InjectedNetworkMonitorOptions {
  win?: Window;
  storage?: Storage;
  onHints?: (hints: InjectedNetworkHints) => void;
  onResult: (result: InjectedNetworkProbeResult) => boolean;
  onError: () => void;
}

function announcedEvmProvider(event: Event): Eip1193LiteProvider | undefined {
  const detail = (event as CustomEvent<unknown>).detail;
  if (!isRecord(detail)) return undefined;
  return hasEvmRequest(detail.provider) ? detail.provider : undefined;
}

export function observeInjectedProviders(
  win: Window,
  onChange: () => void,
): InjectedProviderObserver {
  const providers: Eip1193LiteProvider[] = [];
  const seen = new Set<Eip1193LiteProvider>();
  let disposed = false;

  const notify = () => {
    if (!disposed) onChange();
  };
  const onAnnounce = (event: Event) => {
    const provider = announcedEvmProvider(event);
    if (!provider) return;
    if (!seen.has(provider)) {
      seen.add(provider);
      providers.push(provider);
    }
    notify();
  };
  const onEnvironmentChange = () => notify();
  const onVisibilityChange = () => {
    if (win.document.visibilityState === 'visible') notify();
  };

  win.addEventListener('eip6963:announceProvider', onAnnounce);
  win.addEventListener('ethereum#initialized', onEnvironmentChange);
  win.addEventListener('pageshow', onEnvironmentChange);
  win.document.addEventListener('visibilitychange', onVisibilityChange);

  return {
    getEvmProviders: () => providers.slice(),
    requestEvmProviders: () => {
      if (disposed) return;
      try {
        win.dispatchEvent(new Event('eip6963:requestProvider'));
      } catch {
        notify();
      }
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      win.removeEventListener('eip6963:announceProvider', onAnnounce);
      win.removeEventListener('ethereum#initialized', onEnvironmentChange);
      win.removeEventListener('pageshow', onEnvironmentChange);
      win.document.removeEventListener('visibilitychange', onVisibilityChange);
    },
  };
}

export function startInjectedNetworkMonitor(options: InjectedNetworkMonitorOptions): InjectedNetworkMonitor {
  const win = options.win ?? window;
  let active = true;
  let monitoring = true;
  let probeInFlight = false;
  let probeQueued = false;

  const stop = () => {
    if (!monitoring) return;
    monitoring = false;
    win.clearInterval(pollTimer);
    observer.dispose();
  };
  const runProbe = () => {
    if (!active || !monitoring) return;
    if (probeInFlight) {
      probeQueued = true;
      return;
    }

    probeInFlight = true;
    const announcedProviders = observer.getEvmProviders();
    options.onHints?.(readInjectedNetworkHints(win as ProbeWindow, options.storage, announcedProviders));
    void probeInjectedNetworks(win as ProbeWindow, options.storage, announcedProviders)
      .then((result) => {
        if (active && options.onResult(result)) stop();
      })
      .catch(() => {
        if (active) options.onError();
      })
      .finally(() => {
        probeInFlight = false;
        if (!probeQueued || !active || !monitoring) return;
        probeQueued = false;
        runProbe();
      });
  };

  const observer = observeInjectedProviders(win, runProbe);
  const pollTimer = win.setInterval(runProbe, INJECTED_NETWORK_POLL_INTERVAL_MS);
  observer.requestEvmProviders();
  runProbe();

  return {
    retry: runProbe,
    stop,
    dispose: () => {
      if (!active) return;
      active = false;
      stop();
    },
  };
}
