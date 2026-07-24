import { setLocaleMessages } from './message-store';
import type { Locale, LocaleMessages } from './types';

const loaders: Partial<Record<Locale, () => Promise<LocaleMessages>>> = {
  'zh-CN': () => import('./locales/zh-CN-evm-deferred').then((module) => module.zhCNEvmDeferred),
  'zh-TW': () => import('./locales/zh-TW-evm-deferred').then((module) => module.zhTWEvmDeferred),
};

export async function loadEvmDeferredLocaleMessages(locale: Locale): Promise<void> {
  if (locale === 'en-US') return;
  const messages = await loaders[locale]?.();
  if (messages) setLocaleMessages(locale, messages);
}
