import type { Token } from '../../../domains/trading/types';
import type { NativeWrapPair } from '../../../domains/tokens/wrapped-native';
import { t } from '../../../../../shared/i18n';

export function nativeWrapSubmitText(pair: NativeWrapPair | undefined, tokenIn: Token | undefined): string | undefined {
  if (!pair || !tokenIn) return undefined;
  // 复用“兑换”语义的现有翻译；英文 key-only 模式仍保持简洁的 Swap 按钮文案。
  const localizedText = t('Swap tokens');
  return localizedText === 'Swap tokens' ? 'Swap' : localizedText;
}

export function nativeWrapTxTitle(pair: NativeWrapPair): string {
  void pair;
  return t('Transaction');
}

export function nativeWrapRouteFallback(pair: NativeWrapPair): string {
  return pair.direction === 'wrap' ? t('Wrap') : t('Unwrap');
}
