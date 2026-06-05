import { describe, expect, it } from 'vitest';
import { friendlyError, RouteFiError } from '../routefi/errors';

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
    expect(friendlyError(new RouteFiError('backend says no route', 400, 'NO_ROUTE'))).toBe('当前交易对暂时没有可用路由。');
  });
});
