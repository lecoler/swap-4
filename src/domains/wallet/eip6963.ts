import type { Eip1193Provider } from './wallet-types';

export interface Eip6963ProviderInfo {
  uuid: string;
  name: string;
  icon: string;
  rdns: string;
}

export interface Eip6963ProviderDetail {
  info: Eip6963ProviderInfo;
  provider: Eip1193Provider;
}

type Eip6963AnnounceEvent = CustomEvent<Eip6963ProviderDetail>;

function hasRequest(provider: unknown): provider is Eip1193Provider {
  return Boolean(provider && typeof provider === 'object' && 'request' in provider);
}

function isProviderDetail(value: unknown): value is Eip6963ProviderDetail {
  if (!value || typeof value !== 'object') return false;
  const detail = value as Partial<Eip6963ProviderDetail>;
  return Boolean(
    detail.info &&
      typeof detail.info.name === 'string' &&
      typeof detail.info.rdns === 'string' &&
      hasRequest(detail.provider),
  );
}

export function requestEip6963Providers(win: Window = window, timeoutMs = 100): Promise<Eip6963ProviderDetail[]> {
  if (typeof win.addEventListener !== 'function' || typeof win.dispatchEvent !== 'function') {
    return Promise.resolve([]);
  }

  return new Promise((resolve) => {
    const providers: Eip6963ProviderDetail[] = [];
    const seen = new Set<Eip1193Provider>();
    let timeoutId: number | undefined;

    const onAnnounce = (event: Event) => {
      const detail = (event as Eip6963AnnounceEvent).detail;
      if (!isProviderDetail(detail) || seen.has(detail.provider)) return;
      seen.add(detail.provider);
      providers.push(detail);
    };

    const finish = () => {
      win.removeEventListener('eip6963:announceProvider', onAnnounce);
      resolve(providers);
    };

    win.addEventListener('eip6963:announceProvider', onAnnounce);
    win.dispatchEvent(new Event('eip6963:requestProvider'));
    timeoutId = win.setTimeout(finish, timeoutMs);
    if (timeoutId === undefined) finish();
  });
}
