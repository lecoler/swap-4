import { setLocale } from '../src/shared/i18n';

if (typeof navigator !== 'undefined') {
  Object.defineProperty(navigator, 'language', {
    configurable: true,
    value: 'zh-CN',
  });
}

setLocale('zh-CN', { setItem: () => undefined });
