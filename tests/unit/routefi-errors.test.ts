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
    expect(friendlyError(new Error('TOKEN_TO_TOKEN_NOT_ALLOWED'))).toBe('RouteFi 交易对至少需要一侧为常用代币。');
    expect(friendlyError(new Error('UNSUPPORTED_EXACT_OUTPUT_PROTOCOL'))).toBe('当前路线暂不支持按接收数量兑换，请切回按输入金额兑换。');
    expect(friendlyError(new Error('REQUOTE_BELOW_MIN_OUT'))).toBe('价格已变化，请重新报价。');
  });

  it.each([
    ['ROUTEFI_INSUFFICIENT_TOKEN_BALANCE', '代币余额不足，请重试。'],
    ['ROUTEFI_INSUFFICIENT_GAS_BALANCE', 'BNB 余额不足以支付交易金额和 Gas，请重试。'],
    ['ROUTEFI_ALLOWANCE_CHANGED', '授权额度已变化，请重新授权代币。'],
    ['ROUTEFI_ALLOWANCE_NOT_READY', '正在检查授权额度'],
    ['ROUTEFI_ESTIMATE_GAS_FAILED', 'Gas 预估失败，请重试。'],
    ['ROUTEFI_GAS_PRICE_UNAVAILABLE', '暂时无法获取 Gas 价格，请重试。'],
    ['ROUTEFI_APPROVE_REVERTED', '授权交易执行失败。'],
    ['ROUTEFI_APPROVE_STATUS_UNKNOWN', '授权已提交，当前仍在等待确认。'],
    ['ROUTEFI_ATOMIC_BATCH_FAILED', '钱包未能完成原子批量交易。'],
    ['ROUTEFI_SUBMIT_SLIPPAGE_TOO_HIGH', '当前滑点过高，无法提交交易。'],
  ])('maps RouteFi submit gate error %s', (code, expected) => {
    expect(friendlyError(new Error(code))).toBe(expected);
  });

  it('keeps wallet rejection ahead of submit gate wrapping', () => {
    expect(friendlyError({ code: 4001, message: 'ROUTEFI_ESTIMATE_GAS_FAILED: user rejected' })).toBe('用户已取消');
  });

  it('explains insufficient output hidden under the estimate-gas error', () => {
    expect(friendlyError({
      message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
      cause: { details: 'execution reverted: INSUFFICIENT_OUTPUT' },
    })).toBe('滑点不足或价格已变化，请重试。');
  });

  it.each([
    ['0x4f9852e8', '该代币合约当前已关闭买入。'],
    ['0x1a81e564', '该代币合约当前已关闭卖出。'],
    ['0x9eee08d9', '该代币合约限制连续交易，请等待几个区块后重试。'],
    ['0x09550c77', '当前地址已被该代币合约限制交易。'],
    ['0xad4ea8a0', '该代币合约因余额规则拒绝了这笔转账。'],
  ])('decodes token custom revert %s hidden under gas estimation', (data, expected) => {
    expect(friendlyError({
      message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
      cause: { data },
    })).toBe(expected);
  });

  it('uses a decoded viem custom-error name when it is available', () => {
    expect(friendlyError({
      message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
      cause: { data: { errorName: 'BuyNotEnabled' } },
    })).toBe('该代币合约当前已关闭买入。');
  });

  it('shows the exact Pancake transfer revert hidden under gas estimation', () => {
    expect(friendlyError({
      message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
      cause: {
        data: '0x08c379a00000000000000000000000000000000000000000000000000000000000000020000000000000000000000000000000000000000000000000000000000000001850616e63616b653a205452414e534645525f4641494c45440000000000000000',
      },
    })).toBe('DEX 报告代币转账失败（Pancake: TRANSFER_FAILED）。');
  });

  it('does not confuse an RPC gas allowance limit with ERC20 allowance', () => {
    expect(friendlyError({
      message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
      cause: { details: 'gas required exceeds allowance (30000000)' },
    })).toBe('Gas 预估失败，请重试。');
  });

  it.each([
    'insufficient funds for gas * price + value',
    'sender balance is lower than transaction value plus gas',
    'transaction value exceeds account balance',
  ])('maps native value funding errors to the gas balance message: %s', (details) => {
    expect(friendlyError({
      message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
      cause: { details },
    })).toBe('BNB 余额不足以支付交易金额和 Gas，请重试。');
  });

  it('keeps explicit ERC20 insufficient allowance errors mapped to approval', () => {
    expect(friendlyError({
      message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
      cause: { details: 'execution reverted: ERC20: insufficient allowance' },
    })).toBe('授权额度已变化，请重新授权代币。');
  });

  it.each(['ROUTEFI_SUBMIT_CONTEXT_CHANGED', 'ROUTEFI_SOURCE_CHANGED'])(
    'maps changed submit context %s to the refreshed quote message',
    (code) => {
      expect(friendlyError(new Error(code))).toBe('最新报价已更新，请重试。');
    },
  );

  it('decodes bytes32 text reasons returned by QuoteEngine', () => {
    expect(decodeQuoteReason(bytes32Text('NO_ROUTE'))).toBe('NO_ROUTE');
    expect(decodeQuoteReason(bytes32Text('UNSUPPORTED_EXACT_OUTPUT_PROTOCOL'))).toBe('UNSUPPORTED_EXACT_OUTPUT_PROTOCOL');
    expect(decodeQuoteReason(`0x${'0'.repeat(64)}`)).toBeUndefined();
  });
});
