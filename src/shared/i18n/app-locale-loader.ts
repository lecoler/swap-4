export { requestLocaleLoadIdleCallback } from './locale-idle';
import { setLocaleMessages } from './message-store';
import type { Locale, LocaleMessages } from './types';

const appLoaders: Partial<Record<Locale, () => Promise<LocaleMessages>>> = {
  'zh-CN': () => import('./locales/zh-CN-app').then((module) => module.zhCNApp),
  'zh-TW': () => import('./locales/zh-TW-app').then((module) => module.zhTWApp),
  'ko-KR': () => import('./locales/ko-KR-app').then((module) => module.koKRApp),
  'ja-JP': () => import('./locales/ja-JP-app').then((module) => module.jaJPApp),
};

const loaded = new Set<Locale>();
const inFlight = new Map<Locale, Promise<void>>();

export function loadAppLocaleMessages(locale: Locale): Promise<void> {
  if (locale === 'en-US' || loaded.has(locale)) return Promise.resolve();

  const existing = inFlight.get(locale);
  if (existing) return existing;

  const loader = appLoaders[locale];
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
