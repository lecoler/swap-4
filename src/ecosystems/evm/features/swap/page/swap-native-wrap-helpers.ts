import type { Token } from '../../../domains/routefi/types';
import type { NativeWrapPair } from '../../../domains/tokens/wrapped-native';
import { t } from '../../../../../shared/i18n';

export function nativeWrapSubmitText(pair: NativeWrapPair | undefined, tokenIn: Token | undefined): string | undefined {
  if (!pair || !tokenIn) return undefined;
  // 产品要求 native <-> wrapped native 的主按钮固定展示英文 Swap，不再区分“包装/解包”。
  return 'Swap';
}

export function nativeWrapTxTitle(pair: NativeWrapPair): string {
  return pair.direction === 'wrap' ? t('Wrap Transaction') : t('Unwrap Transaction');
}

export function nativeWrapRouteFallback(pair: NativeWrapPair): string {
  return pair.direction === 'wrap' ? t('Wrap') : t('Unwrap');
}
