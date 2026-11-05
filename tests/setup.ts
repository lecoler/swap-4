import { setLocale, setLocaleMessagesForTests } from '../src/shared/i18n';
import { zhCNApp } from '../src/shared/i18n/locales/zh-CN-app';
import { zhCNEvm } from '../src/shared/i18n/locales/zh-CN-evm';
import { zhCNEvmDeferred } from '../src/shared/i18n/locales/zh-CN-evm-deferred';
import { zhCNLiquidity } from '../src/shared/i18n/locales/zh-CN-liquidity';
import { zhCNSolana } from '../src/shared/i18n/locales/zh-CN-solana';
import { loadEvmChainFeatureProfiles } from '../src/ecosystems/evm/config/chain-feature-profiles';
import { initializeQuoteConfig } from '../src/ecosystems/evm/domains/swap-aggregator/adapter-config';
import { pinnedQuoteConfig } from '../src/ecosystems/evm/domains/swap-aggregator/quote-config-schema';

// Unit tests start with the page's verified public snapshot; config-loading tests reset it explicitly.
await initializeQuoteConfig(async () => pinnedQuoteConfig());

await Promise.all([
  loadEvmChainFeatureProfiles(56, ['tokens', 'gas', 'routeFi', 'handlerProfile', 'liquidity']),
  loadEvmChainFeatureProfiles(8453, ['tokens', 'gas', 'routeFi', 'handlerProfile', 'liquidity']),
  loadEvmChainFeatureProfiles(1, ['tokens', 'gas', 'routeFi', 'handlerProfile', 'liquidity']),
  loadEvmChainFeatureProfiles(42161, ['tokens', 'gas', 'routeFi', 'handlerProfile', 'liquidity']),
  loadEvmChainFeatureProfiles(860621, ['tokens', 'gas', 'routeFi', 'handlerProfile', 'liquidity']),
  loadEvmChainFeatureProfiles(196, ['tokens', 'gas', 'routeFi', 'handlerProfile', 'liquidity']),
  loadEvmChainFeatureProfiles(4663, ['tokens', 'gas', 'routeFi', 'handlerProfile', 'liquidity']),
]);

if (typeof navigator !== 'undefined') {
  Object.defineProperty(navigator, 'language', {
    configurable: true,
    value: 'zh-CN',
  });
}

setLocaleMessagesForTests('zh-CN', {
  ...zhCNApp,
  ...zhCNEvm,
  ...zhCNEvmDeferred,
  ...zhCNLiquidity,
  ...zhCNSolana,
});
setLocale('zh-CN', { setItem: () => undefined });
