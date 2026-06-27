import { setLocaleMessages } from './message-store';
import type { Locale, LocaleMessages } from './types';

const loaders: Partial<Record<Locale, () => Promise<LocaleMessages>>> = {
  'zh-CN': () => import('./locales/zh-CN').then((module) => module.zhCN),
  'zh-TW': () => import('./locales/zh-TW').then((module) => module.zhTW),
};

const loaded = new Set<Locale>();
const inFlight = new Map<Locale, Promise<void>>();

export function isLocaleMessagesLoaded(locale: Locale): boolean {
  return locale === 'en-US' || loaded.has(locale);
}

export function loadLocaleMessages(locale: Locale): Promise<void> {
  if (locale === 'en-US' || loaded.has(locale)) return Promise.resolve();

  const existing = inFlight.get(locale);
  if (existing) return existing;

  const loader = loaders[locale];
  if (!loader) return Promise.resolve();

  const promise = loader()
    .then((messages) => {
      setLocaleMessages(locale, messages);
      loaded.add(locale);
    })
    .finally(() => {
      inFlight.delete(locale);
    });

  inFlight.set(locale, promise);
  return promise;
}

export function requestLocaleLoadIdleCallback(task: () => void): () => void {
  if (typeof window === 'undefined') {
    task();
    return () => undefined;
  }

  if ('requestIdleCallback' in window && typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(task, { timeout: 1_000 });
    return () => window.cancelIdleCallback?.(id);
  }

  const id = window.setTimeout(task, 0);
  return () => window.clearTimeout(id);
}

export function markLocaleMessagesLoadedForTests(locale: Locale): void {
  if (locale !== 'en-US') loaded.add(locale);
}

export function clearLocaleLoaderStateForTests(): void {
  loaded.clear();
  inFlight.clear();
}
