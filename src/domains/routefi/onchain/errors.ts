import { t } from '../../../shared/i18n';

export type RouteFiOnchainErrorCode =
  | 'NO_ROUTE'
  | 'QUOTE_FAILED'
  | 'TOKEN_TO_TOKEN_NOT_ALLOWED'
  | 'UNSUPPORTED_EXACT_OUTPUT_PROTOCOL'
  | 'REQUOTE_BELOW_MIN_OUT';

const ERROR_CODES: RouteFiOnchainErrorCode[] = [
  'NO_ROUTE',
  'QUOTE_FAILED',
  'TOKEN_TO_TOKEN_NOT_ALLOWED',
  'UNSUPPORTED_EXACT_OUTPUT_PROTOCOL',
  'REQUOTE_BELOW_MIN_OUT',
];

function isRouteFiOnchainErrorCode(value: string): value is RouteFiOnchainErrorCode {
  return ERROR_CODES.includes(value as RouteFiOnchainErrorCode);
}

function decodeBytes32Text(reason: `0x${string}`): string | undefined {
  const hex = reason.slice(2);
  if (!hex || !/^[a-fA-F0-9]+$/.test(hex)) return undefined;
  const bytes = hex.match(/.{1,2}/g) ?? [];
  const chars: string[] = [];
  for (const byte of bytes) {
    if (byte === '00') break;
    const code = Number.parseInt(byte, 16);
    if (code < 32 || code > 126) return undefined;
    chars.push(String.fromCharCode(code));
  }
  const text = chars.join('').trim();
  return text || undefined;
}

export function decodeQuoteReason(reason?: string): RouteFiOnchainErrorCode | undefined {
  if (!reason) return undefined;
  if (isRouteFiOnchainErrorCode(reason)) return reason;
  if (!reason.startsWith('0x')) return undefined;
  if (reason === '0x' || /^0x0+$/i.test(reason)) return undefined;

  // QuoteEngine 失败原因按 bytes32 返回，优先解析右侧 0 填充的 ASCII code。
  const decoded = decodeBytes32Text(reason as `0x${string}`);
  return decoded && isRouteFiOnchainErrorCode(decoded) ? decoded : undefined;
}

export function getRouteFiOnchainErrorCode(error: unknown): RouteFiOnchainErrorCode | undefined {
  if (typeof error === 'string') return decodeQuoteReason(error) ?? findCodeInText(error);
  if (!error || typeof error !== 'object') return undefined;

  const value = error as { code?: unknown; reason?: unknown; message?: unknown };
  if (typeof value.code === 'string' && isRouteFiOnchainErrorCode(value.code)) return value.code;
  if (typeof value.reason === 'string') {
    const reasonCode = decodeQuoteReason(value.reason);
    if (reasonCode) return reasonCode;
  }
  if (typeof value.message === 'string') return findCodeInText(value.message);
  return undefined;
}

export function formatRouteFiOnchainError(error: unknown): string | undefined {
  const code = getRouteFiOnchainErrorCode(error);
  if (!code) return undefined;
  switch (code) {
    case 'NO_ROUTE':
      return t('No usable liquidity is available.');
    case 'QUOTE_FAILED':
      return t('Quote failed. Try again later.');
    case 'TOKEN_TO_TOKEN_NOT_ALLOWED':
      return t('RouteFi Onchain requires at least one side to be BNB/WBNB/USDT/USDC.');
    case 'UNSUPPORTED_EXACT_OUTPUT_PROTOCOL':
      return t('This route does not support exact-output swaps. Switch back to entering the pay amount.');
    case 'REQUOTE_BELOW_MIN_OUT':
      return t('Price changed. Request a fresh quote.');
  }
}

function findCodeInText(text: string): RouteFiOnchainErrorCode | undefined {
  return ERROR_CODES.find((code) => text.includes(code));
}
