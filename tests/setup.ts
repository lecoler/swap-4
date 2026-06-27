import { setLocale, setLocaleMessagesForTests } from '../src/shared/i18n';
import { zhCN } from '../src/shared/i18n/locales/zh-CN';

if (typeof navigator !== 'undefined') {
  Object.defineProperty(navigator, 'language', {
    configurable: true,
    value: 'zh-CN',
  });
}

setLocaleMessagesForTests('zh-CN', zhCN);
setLocale('zh-CN', { setItem: () => undefined });
