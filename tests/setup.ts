import { setLocale, setLocaleMessagesForTests } from '../src/shared/i18n';
import { zhCNApp } from '../src/shared/i18n/locales/zh-CN-app';
import { zhCNEvm } from '../src/shared/i18n/locales/zh-CN-evm';
import { zhCNLiquidity } from '../src/shared/i18n/locales/zh-CN-liquidity';
import { zhCNSolana } from '../src/shared/i18n/locales/zh-CN-solana';

if (typeof navigator !== 'undefined') {
  Object.defineProperty(navigator, 'language', {
    configurable: true,
    value: 'zh-CN',
  });
}

setLocaleMessagesForTests('zh-CN', {
  ...zhCNApp,
  ...zhCNEvm,
  ...zhCNLiquidity,
  ...zhCNSolana,
});
setLocale('zh-CN', { setItem: () => undefined });
