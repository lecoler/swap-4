import { setLocaleMessages } from './message-store';
import type { Locale, LocaleMessages } from './types';

export type LocaleMessageModule = 'app' | 'evm' | 'solana' | 'liquidity';

const allLocaleMessageModules: LocaleMessageModule[] = ['app', 'evm', 'solana', 'liquidity'];

const appLoaders: Partial<Record<Locale, () => Promise<LocaleMessages>>> = {
  'zh-CN': () => import('./locales/zh-CN-app').then((module) => module.zhCNApp),
  'zh-TW': () => import('./locales/zh-TW-app').then((module) => module.zhTWApp),
};

type RuntimeLocaleMessageModule = Exclude<LocaleMessageModule, 'app'>;

const runtimeLoaders: Partial<
  Record<Locale, Partial<Record<RuntimeLocaleMessageModule, () => Promise<LocaleMessages>>>>
> = {
  'zh-CN': {
    evm: () => import('./locales/zh-CN-evm').then((module) => module.zhCNEvm),
    solana: () => import('./locales/zh-CN-solana').then((module) => module.zhCNSolana),
    liquidity: () => import('./locales/zh-CN-liquidity').then((module) => module.zhCNLiquidity),
  },
  'zh-TW': {
    evm: () => import('./locales/zh-TW-evm').then((module) => module.zhTWEvm),
    solana: () => import('./locales/zh-TW-solana').then((module) => module.zhTWSolana),
    liquidity: () => import('./locales/zh-TW-liquidity').then((module) => module.zhTWLiquidity),
  },
};

const loaded = new Set<string>();
const inFlight = new Map<string, Promise<void>>();

function normalizeLocaleMessageModules(modules?: LocaleMessageModule | readonly LocaleMessageModule[]): LocaleMessageModule[] {
  if (!modules) return allLocaleMessageModules;
  if (typeof modules === 'string') return [modules];
  return [...modules];
}

function localeModuleKey(locale: Locale, moduleName: LocaleMessageModule): string {
  return `${locale}:${moduleName}`;
}

function loadLocaleModule(locale: Locale, moduleName: LocaleMessageModule): Promise<LocaleMessages> {
  if (moduleName === 'app') {
    const loader = appLoaders[locale];
    return loader ? loader() : Promise.resolve({});
  }
  const loader = runtimeLoaders[locale]?.[moduleName];
  return loader ? loader() : Promise.resolve({});
}

export function isLocaleMessagesLoaded(
  locale: Locale,
  modules?: LocaleMessageModule | readonly LocaleMessageModule[],
): boolean {
  if (locale === 'en-US') return true;
  return normalizeLocaleMessageModules(modules).every((moduleName) => loaded.has(localeModuleKey(locale, moduleName)));
}

export function loadLocaleMessages(
  locale: Locale,
  modules?: LocaleMessageModule | readonly LocaleMessageModule[],
): Promise<void> {
  if (locale === 'en-US') return Promise.resolve();

  const moduleNames = normalizeLocaleMessageModules(modules).filter(
    (moduleName) => !loaded.has(localeModuleKey(locale, moduleName)),
  );
  if (!moduleNames.length) return Promise.resolve();

  const inFlightKey = `${locale}:${moduleNames.slice().sort().join(',')}`;
  const existing = inFlight.get(inFlightKey);
  if (existing) return existing;

  const promise = Promise.all(moduleNames.map((moduleName) => {
    return loadLocaleModule(locale, moduleName).then((messages) => {
      setLocaleMessages(locale, messages);
      loaded.add(localeModuleKey(locale, moduleName));
    });
  }))
    .then(() => undefined)
    .finally(() => {
      inFlight.delete(inFlightKey);
    });

  inFlight.set(inFlightKey, promise);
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

export function markLocaleMessagesLoadedForTests(
  locale: Locale,
  modules?: LocaleMessageModule | readonly LocaleMessageModule[],
): void {
  if (locale === 'en-US') return;
  for (const moduleName of normalizeLocaleMessageModules(modules)) {
    loaded.add(localeModuleKey(locale, moduleName));
  }
}

export function clearLocaleLoaderStateForTests(): void {
  loaded.clear();
  inFlight.clear();
}
