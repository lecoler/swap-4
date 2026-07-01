import { describe, expect, it } from 'vitest';
import { friendlyError, RouteFiError } from '../../src/ecosystems/evm/domains/routefi/errors';
import { decodeQuoteReason } from '../../src/ecosystems/evm/domains/routefi/onchain/errors';

function bytes32Text(text: string): `0x${string}` {
  return `0x${[...text].map((char) => char.charCodeAt(0).toString(16).padStart(2, '0')).join('').padEnd(64, '0')}`;
}

describe('friendlyError', () => {
  it('hides viem request details when the user rejects a wallet request', () => {
    const error = new Error(
      'User rejected the request. Request Arguments: from: 0x489988d19a52a5a2f450f057f4adec9028a70eda to: 0x5c952063c7fc8610ffdb798152d69f0b9550762b value: 0.001 ETH data: 0x1234 Details: User rejected the request. Version: viem@2.51.3',
    );

    expect(friendlyError(error)).toBe('用户已取消');
  });

  it('maps wallet rejection code 4001 to a short localized message', () => {
    expect(friendlyError({ code: 4001, message: 'User rejected request' })).toBe('用户已取消');
  });

  it('keeps existing RouteFi error mappings', () => {
    expect(friendlyError(new RouteFiError('backend says no route', 400, 'NO_ROUTE'))).toBe('暂无可用流动性。');
  });

  it('maps RouteFi Onchain CA quote errors to localized messages', () => {
    expect(friendlyError(new Error('NO_ROUTE'))).toBe('暂无可用流动性。');
    expect(friendlyError(new Error('QUOTE_FAILED'))).toBe('报价失败，请稍后重试。');
    expect(friendlyError(new Error('TOKEN_TO_TOKEN_NOT_ALLOWED'))).toBe('RouteFi Onchain 需要交易对至少一边是 BNB/WBNB/USDT/USDC。');
    expect(friendlyError(new Error('UNSUPPORTED_EXACT_OUTPUT_PROTOCOL'))).toBe('当前路线暂不支持按接收数量兑换，请切回按输入金额兑换。');
    expect(friendlyError(new Error('REQUOTE_BELOW_MIN_OUT'))).toBe('价格已变化，请重新报价。');
  });

  it('decodes bytes32 text reasons returned by QuoteEngine', () => {
    expect(decodeQuoteReason(bytes32Text('NO_ROUTE'))).toBe('NO_ROUTE');
    expect(decodeQuoteReason(bytes32Text('UNSUPPORTED_EXACT_OUTPUT_PROTOCOL'))).toBe('UNSUPPORTED_EXACT_OUTPUT_PROTOCOL');
    expect(decodeQuoteReason(`0x${'0'.repeat(64)}`)).toBeUndefined();
  });
});
