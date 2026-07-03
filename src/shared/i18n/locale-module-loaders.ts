import type { Locale, LocaleMessages } from './types';
import type { LocaleMessageModule } from './locale-loader';

type RuntimeLocaleMessageModule = Exclude<LocaleMessageModule, 'app'>;

const loaders: Partial<Record<Locale, Record<RuntimeLocaleMessageModule, () => Promise<LocaleMessages>>>> = {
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

export function loadLocaleModuleMessages(locale: Locale, moduleName: LocaleMessageModule): Promise<LocaleMessages> {
  if (moduleName === 'app') return Promise.resolve({});
  const loader = loaders[locale]?.[moduleName];
  return loader ? loader() : Promise.resolve({});
}
