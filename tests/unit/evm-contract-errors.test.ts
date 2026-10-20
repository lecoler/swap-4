import { describe, expect, it } from 'vitest';
import { encodeErrorResult } from 'viem';
import { describeError } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator';
import { resolveAggregatorContractError } from '../../src/ecosystems/evm/domains/swap-aggregator/contract-error';
import { STANDARD_ERROR_ABI as standardRevertAbi, ERC6093_ERROR_ABI as commonErc20ErrorAbi } from '../../src/ecosystems/evm/domains/trading/contract-error-catalog';
import { EXECUTOR_ABI } from '../../src/ecosystems/evm/domains/swap-aggregator/abi/SwapExecutor';

const friendlyError = (error: unknown) => describeError(error).message;
describe('current EVM execution and contract errors', () => {
  it('hides viem request details when the user rejects a wallet request', () => {
    const error = new Error(
      'User rejected the request. Request Arguments: from: 0x489988d19a52a5a2f450f057f4adec9028a70eda to: 0x5c952063c7fc8610ffdb798152d69f0b9550762b value: 0.001 ETH data: 0x1234 Details: User rejected the request. Version: viem@2.51.3',
    );

    expect(friendlyError(error)).toBe('用户已取消');
  });

  it('maps wallet rejection code 4001 to a short localized message', () => {
    expect(friendlyError({ code: 4001, message: 'User rejected request' })).toBe('用户已取消');
  });

  it('does not present viem version metadata as a contract revert reason', () => {
    const error = new Error(
      'The contract function reverted.\n\nDetails: execution reverted\nVersion: viem@2.53.1',
    );

    expect(friendlyError(error)).not.toContain('viem@2.53.1');
    expect(resolveAggregatorContractError(error)).toBeUndefined();
  });

  it.each([
    ['EVM_INSUFFICIENT_TOKEN_BALANCE', '代币余额不足，请重试。'],
    ['EVM_INSUFFICIENT_GAS_BALANCE', '原生币余额不足以支付交易金额和 Gas，请重试。'],
    ['EVM_ALLOWANCE_CHANGED', '授权额度已变化，请重新授权代币。'],
    ['EVM_ALLOWANCE_NOT_READY', '正在检查授权额度'],
    ['EVM_ESTIMATE_GAS_FAILED', 'Gas 预估失败：钱包或 RPC 节点未返回具体原因。'],
    ['EVM_GAS_PRICE_UNAVAILABLE', '暂时无法获取 Gas 价格，请重试。'],
    ['EVM_APPROVE_REVERTED', '授权交易执行失败。'],
    ['EVM_APPROVE_STATUS_UNKNOWN', '授权已提交，当前仍在等待确认。'],
    ['EVM_ATOMIC_BATCH_FAILED', '钱包未能完成原子批量交易。'],
    ['EVM_SUBMIT_SLIPPAGE_TOO_HIGH', '当前滑点过高，无法提交交易。'],
  ])('maps shared wallet submit gate error %s', (code, expected) => {
    expect(friendlyError(new Error(code))).toBe(expected);
  });

  it('keeps wallet rejection ahead of submit gate wrapping', () => {
    expect(friendlyError({ code: 4001, message: 'EVM_ESTIMATE_GAS_FAILED: user rejected' })).toBe('用户已取消');
  });

  it('explains insufficient output hidden under the estimate-gas error', () => {
    expect(friendlyError({
      message: 'EVM_ESTIMATE_GAS_FAILED',
      cause: { details: 'execution reverted: INSUFFICIENT_OUTPUT' },
    })).toBe('实际到账数量低于最低保护值，请适当提高滑点或重新报价后重试。');
  });

  it.each([
    ['0x4f9852e8', '该代币合约当前已关闭买入。'],
    ['0x1a81e564', '该代币合约当前已关闭卖出。'],
    ['0x9eee08d9', '该代币合约限制连续交易，请等待几个区块后重试。'],
    ['0x09550c77', '当前地址已被该代币合约限制交易。'],
    ['0xad4ea8a0', '该代币合约因余额规则拒绝了这笔转账。'],
  ])('decodes token custom revert %s hidden under gas estimation', (data, expected) => {
    expect(friendlyError({
      message: 'EVM_ESTIMATE_GAS_FAILED',
      cause: { data },
    })).toBe(expected);
  });

  it('uses a decoded viem custom-error name when it is available', () => {
    expect(friendlyError({
      message: 'EVM_ESTIMATE_GAS_FAILED',
      cause: { data: { errorName: 'BuyNotEnabled' } },
    })).toBe('该代币合约当前已关闭买入。');
  });

  it('shows the exact Pancake transfer revert hidden under gas estimation', () => {
    expect(friendlyError({
      message: 'EVM_ESTIMATE_GAS_FAILED',
      cause: {
        data: '0x08c379a00000000000000000000000000000000000000000000000000000000000000020000000000000000000000000000000000000000000000000000000000000001850616e63616b653a205452414e534645525f4641494c45440000000000000000',
      },
    })).toBe('交易无法正确的执行，可能是兑换的某个代币出现问题，可以尝试调整滑点限制或兑换数量。');
  });

  it('localizes the wallet-formatted Pancake transfer failure', () => {
    expect(friendlyError(new Error(
      'Execution reverted with reason: Pancake: TRANSFER_FAILED',
    ))).toBe('交易无法正确的执行，可能是兑换的某个代币出现问题，可以尝试调整滑点限制或兑换数量。');
  });

  it.each([
    ['PGA:Notstarted', '当前交易对尚未开始交易，请更换交易对或稍后重试。'],
    ['PGA: K', '当前路线的流动性已不足，请重新报价。'],
  ])('localizes the PGP V2 revert %s', (reason, expected) => {
    expect(friendlyError(new Error(
      `Execution reverted with reason: ${reason}`,
    ))).toBe(expected);
  });

  it('localizes the Pancake transfer failure nested in a wallet originalError payload', () => {
    expect(friendlyError({
      message: 'EVM_ESTIMATE_GAS_FAILED',
      cause: {
        code: -32603,
        data: {
          originalError: {
            code: 3,
            message: 'execution reverted: Pancake: TRANSFER_FAILED',
          },
        },
      },
    })).toBe('交易无法正确的执行，可能是兑换的某个代币出现问题，可以尝试调整滑点限制或兑换数量。');
  });

  it('shows an actionable message for a decoded DEX revert reason', () => {
    const data = encodeErrorResult({
      abi: standardRevertAbi,
      errorName: 'Error',
      args: ['Pancake: EXPIRED'],
    });
    expect(friendlyError({
      message: 'EVM_ESTIMATE_GAS_FAILED',
      cause: { code: 3, data },
    })).toBe('交易截止时间已过，请重新报价。');
  });

  it('shows the exact sanitized contract reason when no known mapping exists', () => {
    const data = encodeErrorResult({
      abi: standardRevertAbi,
      errorName: 'Error',
      args: ['Trading is paused'],
    });
    expect(friendlyError({
      message: 'EVM_ESTIMATE_GAS_FAILED',
      cause: { code: 3, data },
    })).toBe('合约执行已回滚：Trading is paused');
  });

  it('decodes Solidity panic codes returned by gas estimation', () => {
    const data = encodeErrorResult({
      abi: standardRevertAbi,
      errorName: 'Panic',
      args: [0x11n],
    });
    expect(friendlyError({
      message: 'EVM_ESTIMATE_GAS_FAILED',
      cause: { code: 3, data },
    })).toBe('合约发生算术溢出或下溢（Panic 0x11）。');
  });

  it('decodes ERC-6093 custom errors with arguments', () => {
    const data = encodeErrorResult({
      abi: commonErc20ErrorAbi,
      errorName: 'ERC20InsufficientAllowance',
      args: ['0x1111111111111111111111111111111111111111', 1n, 2n],
    });
    expect(friendlyError({
      message: 'EVM_ESTIMATE_GAS_FAILED',
      cause: { code: 3, data },
    })).toBe('授权额度已变化，请重新授权代币。');
  });

  it('does not expose transaction arguments when an RPC gives no safe failure reason', () => {
    expect(friendlyError({
      message: 'EVM_ESTIMATE_GAS_FAILED',
      cause: {
        details: 'provider failed from: 0x1111111111111111111111111111111111111111 data: 0x1234567890abcdef',
      },
    })).toBe('Gas 预估失败：钱包或 RPC 节点未返回具体原因。');
  });

  it('shows an unknown custom-error selector when the ABI is unavailable', () => {
    expect(friendlyError({
      message: 'EVM_ESTIMATE_GAS_FAILED',
      cause: { name: 'RpcRequestError', code: 3, message: 'execution reverted', data: '0xdeadbeef' },
    })).toBe('合约返回了无法识别的自定义错误（选择器 0xdeadbeef）。');
  });

  it('distinguishes an empty contract revert from a transport failure', () => {
    expect(friendlyError({
      message: 'EVM_ESTIMATE_GAS_FAILED',
      cause: { code: 3, details: 'execution reverted without a reason' },
    })).toBe('Gas 预估时合约执行已回滚，但链上未返回具体原因。');
  });

  it.each([
    'execution reverted: execution reverted',
    'execution reverted: revert',
  ])('does not expose a generic wallet wrapper as a contract reason: %s', (details) => {
    expect(friendlyError({
      message: 'EVM_ESTIMATE_GAS_FAILED',
      cause: { code: 3, details, data: '0x' },
    })).toBe('Gas 预估时合约执行已回滚，但链上未返回具体原因。');
  });

  it('does not confuse an RPC gas allowance limit with ERC20 allowance', () => {
    expect(friendlyError({
      message: 'EVM_ESTIMATE_GAS_FAILED',
      cause: { details: 'gas required exceeds allowance (30000000)' },
    })).toBe('交易超过 RPC 或区块 Gas 上限，请切换 RPC 或使用更简单的路线。');
  });

  it.each([
    ['request timed out after 10 seconds', 'RPC 节点在 Gas 预估时超时，请重试或切换 RPC。'],
    ['HTTP 429 Too Many Requests', 'RPC 节点限制了 Gas 预估请求频率，请稍后重试。'],
    ['fetch failed: connection reset', 'Gas 预估失败：钱包或 RPC 连接不可用。'],
    ['missing trie node', 'RPC 节点无法读取所需链上状态，请切换 RPC。'],
    ['method eth_estimateGas not supported', '当前钱包或 RPC 节点不支持 Gas 预估。'],
    ['invalid params (-32602)', 'RPC 节点拒绝了 Gas 预估参数：交易数据或账户参数无效。'],
    ['intrinsic gas too low', '模拟执行时 Gas 耗尽，或 RPC 提供的 Gas 上限过低。'],
    ['max fee per gas less than block base fee', '当前设置的 Gas 价格低于网络要求。'],
  ])('explains gas-estimation infrastructure failures: %s', (details, expected) => {
    expect(friendlyError({
      message: 'EVM_ESTIMATE_GAS_FAILED',
      cause: { details },
    })).toBe(expected);
  });

  it.each([
    'insufficient funds for gas * price + value',
    'sender balance is lower than transaction value plus gas',
    'transaction value exceeds account balance',
  ])('maps native value funding errors to the gas balance message: %s', (details) => {
    expect(friendlyError({
      message: 'EVM_ESTIMATE_GAS_FAILED',
      cause: { details },
    })).toBe('原生币余额不足以支付交易金额和 Gas，请重试。');
  });

  it('keeps explicit ERC20 insufficient allowance errors mapped to approval', () => {
    expect(friendlyError({
      message: 'EVM_ESTIMATE_GAS_FAILED',
      cause: { details: 'execution reverted: ERC20: insufficient allowance' },
    })).toBe('授权额度已变化，请重新授权代币。');
  });

  it.each([
    'EVM_SUBMIT_CONTEXT_CHANGED',
    'ONCHAIN_ACCOUNT_PROTECTION_STALE',
  ])(
    'maps changed submit context %s to the refreshed quote message',
    (code) => {
      expect(friendlyError(new Error(code))).toBe('最新报价已更新，请重试。');
    },
  );

  it('keeps current executor limits and nested token failures decodable', () => {
    const data = encodeErrorResult({ abi: EXECUTOR_ABI, errorName: 'InputLimitExceeded', args: [20n, 10n] });
    expect(resolveAggregatorContractError({ cause: { data } })).toMatchObject({ code: 'INPUT_LIMIT_EXCEEDED' });
    const output = encodeErrorResult({ abi: EXECUTOR_ABI, errorName: 'InsufficientOutput', args: [1n, 2n] });
    expect(describeError({ cause: { data: output } }).recovery).toBe('quote');
  });
});
