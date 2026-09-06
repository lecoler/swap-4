import { describe, expect, it } from 'vitest';
import { encodeErrorResult, keccak256, stringToHex, type Abi, type Hex } from 'viem';
import routeFiContractErrors from '../../docs/trading/routefi/references/contract-errors.json';
import { friendlyError, RouteFiError } from '../../src/ecosystems/evm/domains/routefi/errors';
import { decodeQuoteReason } from '../../src/ecosystems/evm/domains/routefi/onchain/errors';
import {
  resolveRouteFiContractError,
} from '../../src/ecosystems/evm/domains/routefi/onchain/contract-error';
import { AggregateReadItemError } from '../../src/ecosystems/evm/domains/rpc/aggregate-read-plan';

const standardRevertAbi = [
  { type: 'error', name: 'Error', inputs: [{ name: 'message', type: 'string' }] },
  { type: 'error', name: 'Panic', inputs: [{ name: 'code', type: 'uint256' }] },
] as const;

const commonErc20ErrorAbi = [
  {
    type: 'error',
    name: 'ERC20InsufficientAllowance',
    inputs: [
      { name: 'spender', type: 'address' },
      { name: 'allowance', type: 'uint256' },
      { name: 'needed', type: 'uint256' },
    ],
  },
] as const;

const unifiedV7ErrorAbi = [{
  type: 'error',
  name: 'PlanExecutionFailed',
  inputs: [
    { name: 'failureSelector', type: 'bytes4' },
    { name: 'failureHash', type: 'bytes32' },
  ],
}] as const;

const unifiedV7TopLevelErrorAbi = [
  { type: 'error', name: 'DependencyHasNoCode', inputs: [] },
  { type: 'error', name: 'InputLimitExceeded', inputs: [] },
  { type: 'error', name: 'InvalidPlan', inputs: [] },
  { type: 'error', name: 'NativeRefundFailed', inputs: [] },
  { type: 'error', name: 'OnlySelf', inputs: [] },
  { type: 'error', name: 'PlanRequoteFailed', inputs: [] },
  { type: 'error', name: 'UnsupportedSelector', inputs: [] },
  { type: 'error', name: 'ZeroDependency', inputs: [] },
] as const;

const routeFiCustomErrorAbi = routeFiContractErrors as Abi;

interface RouteFiCustomErrorCase {
  errorName: string
  code: string
  args?: readonly unknown[]
}

const routeFiCustomErrorCases: readonly RouteFiCustomErrorCase[] = [
  { errorName: 'ZeroAddress', code: 'ZERO_ADDRESS' },
  { errorName: 'EmptySettlementBaseSet', code: 'EMPTY_SETTLEMENT_BASE_SET' },
  { errorName: 'TooManyRoutingTokens', code: 'TOO_MANY_ROUTING_TOKENS' },
  {
    errorName: 'SettlementBaseCannotBeDisabled',
    code: 'SETTLEMENT_BASE_CANNOT_BE_DISABLED',
  },
  { errorName: 'TokenHasNoCode', code: 'TOKEN_HAS_NO_CODE' },
  {
    errorName: 'SettlementTokenManagedAutomatically',
    code: 'SETTLEMENT_TOKEN_MANAGED_AUTOMATICALLY',
  },
  {
    errorName: 'TooManyAdditionalRoutingTokens',
    code: 'TOO_MANY_ADDITIONAL_ROUTING_TOKENS',
  },
  { errorName: 'ZeroAmount', code: 'ZERO_AMOUNT_IN' },
  { errorName: 'InvalidCandidateLimit', code: 'INVALID_CANDIDATE_LIMIT' },
  { errorName: 'UnsupportedFeeMode', code: 'FEE_MODE_UNSUPPORTED' },
  { errorName: 'FastDiscoveryNotReady', code: 'FAST_DISCOVERY_NOT_READY' },
  { errorName: 'NativeTransferFailed', code: 'NATIVE_TRANSFER_FAILED' },
  { errorName: 'CustomRouterDisabled', code: 'CUSTOM_ROUTER_DISABLED' },
  { errorName: 'NonRoutingIntermediate', code: 'NON_ROUTING_INTERMEDIATE' },
  {
    errorName: 'NonSettlementBaseBaseIntermediate',
    code: 'NON_SETTLEMENT_BASE_BASE_INTERMEDIATE',
  },
  {
    errorName: 'SettlementFeePointMissing',
    code: 'SETTLEMENT_FEE_POINT_MISSING',
  },
  {
    errorName: 'TokenToTokenExactOutputUnsupported',
    code: 'TOKEN_TO_TOKEN_EXACT_OUTPUT_UNSUPPORTED',
  },
  { errorName: 'InvalidBaseBridge', code: 'INVALID_BASE_BRIDGE' },
  {
    errorName: 'UnsupportedThreeHopExactOutput',
    code: 'UNSUPPORTED_THREE_HOP_EXACT_OUTPUT',
  },
  { errorName: 'VenueQuoteDisabled', code: 'VENUE_QUOTE_DISABLED' },
  { errorName: 'VenueSwapDisabled', code: 'VENUE_SWAP_DISABLED' },
  { errorName: 'RegistryHasNoCode', code: 'REGISTRY_HAS_NO_CODE' },
  {
    errorName: 'UnapprovedSettlementBase',
    code: 'UNAPPROVED_SETTLEMENT_BASE',
    args: ['0x1111111111111111111111111111111111111111'],
  },
];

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

  it('turns generic RPC request failures into a retryable localized message without request details', () => {
    const message = friendlyError({
      name: 'RpcRequestError',
      message: 'RPC Request failed. URL: https://rpc.example Request body: {"method":"eth_call"}',
      cause: { name: 'HttpRequestError', status: 503 },
    });

    expect(message).toBe('RPC 节点暂时不可用，正在切换节点并重试。');
    expect(message).not.toContain('https://');
    expect(message).not.toContain('eth_call');
  });

  it('does not present viem version metadata as a contract revert reason', () => {
    const error = new Error(
      'The contract function reverted.\n\nDetails: execution reverted\nVersion: viem@2.53.1',
    );

    expect(friendlyError(error)).not.toContain('viem@2.53.1');
    expect(resolveRouteFiContractError(error)).toBeUndefined();
  });

  it('maps RouteFi Onchain CA quote errors to localized messages', () => {
    expect(friendlyError(new Error('NO_ROUTE'))).toBe('暂无可用流动性。');
    expect(friendlyError(new Error('QUOTE_FAILED'))).toBe('当前路线报价失败，请重新报价。');
    expect(friendlyError(new Error('TOKEN_TO_TOKEN_NOT_ALLOWED'))).toBe('交易对至少需要一侧为常用代币。');
    expect(friendlyError(new Error('UNSUPPORTED_EXACT_OUTPUT_PROTOCOL'))).toBe('当前路线暂不支持按接收数量兑换，请切回按输入金额兑换。');
    expect(friendlyError(new Error('REQUOTE_BELOW_MIN_OUT'))).toBe('价格已变化，请重新报价。');
  });

  it.each([
    'routefi.quote',
    'routefi.routeDiscovery',
    'routefi.seedQuote',
  ])('maps an empty %s read revert to a user-facing unavailable-route message', (itemId) => {
    expect(friendlyError(new AggregateReadItemError({
      itemId,
      target: '0x1111111111111111111111111111111111111111',
      returnData: '0x',
    }))).toBe('当前交易对暂无可用交易路径。');
  });

  it.each([
    ['ROUTEFI_INSUFFICIENT_TOKEN_BALANCE', '代币余额不足，请重试。'],
    ['ROUTEFI_INSUFFICIENT_GAS_BALANCE', 'BNB 余额不足以支付交易金额和 Gas，请重试。'],
    ['ROUTEFI_ALLOWANCE_CHANGED', '授权额度已变化，请重新授权代币。'],
    ['ROUTEFI_ALLOWANCE_NOT_READY', '正在检查授权额度'],
    ['ROUTEFI_ESTIMATE_GAS_FAILED', 'Gas 预估失败：钱包或 RPC 节点未返回具体原因。'],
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
      message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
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
      message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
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
      message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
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
      message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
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
      message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
      cause: { code: 3, data },
    })).toBe('授权额度已变化，请重新授权代币。');
  });

  it('keeps the documented RouteFi custom-error list covered by the decoder tests', () => {
    expect(routeFiContractErrors.map(({ name }) => name)).toEqual(
      routeFiCustomErrorCases.map(({ errorName }) => errorName),
    );
  });

  it.each(routeFiCustomErrorCases)(
    'decodes documented RouteFi custom error $errorName',
    ({ errorName, code, args }) => {
      const data = encodeErrorResult({ abi: routeFiCustomErrorAbi, errorName, args });
      const resolution = resolveRouteFiContractError({
        message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
        cause: { code: 3, data },
      });

      expect(resolution).toMatchObject({ code, selector: data.slice(0, 10) });
      expect(resolution).not.toHaveProperty('action');
      expect(resolution?.message).toBeTruthy();
      expect(resolution?.message).not.toContain('0x1111111111111111111111111111111111111111');
      expect(friendlyError({
        message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
        cause: { code: 3, data },
      })).toBe(resolution?.message);
    },
  );

  it('does not expose transaction arguments when an RPC gives no safe failure reason', () => {
    expect(friendlyError({
      message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
      cause: {
        details: 'provider failed from: 0x1111111111111111111111111111111111111111 data: 0x1234567890abcdef',
      },
    })).toBe('Gas 预估失败：钱包或 RPC 节点未返回具体原因。');
  });

  it.each([
    ['ONCHAIN_V2:INSUFFICIENT_OUTPUT', '实际到账数量低于最低保护值，请适当提高滑点或重新报价后重试。'],
    ['ONCHAIN_SR02_V3:POOL_NOT_INITIALIZED', '当前交易路线已更新或不可用，请重新报价。'],
    ['ONCHAIN_ALGEBRA:POOL_NOT_FOUND', '当前交易路线已更新或不可用，请重新报价。'],
    ['SAFE_ERC20_TRANSFER_FROM', '支付代币扣款失败，请检查余额和授权额度。'],
    ['ROUTE_HASH_MISMATCH', '当前交易路线已更新或不可用，请重新报价。'],
    ['SMALL_POOL', '所选池子的深度不足以完成本次报价，请重新获取路线。'],
  ])('normalizes RouteFi execution reason %s', (reason, expected) => {
    expect(friendlyError({
      message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
      cause: { code: 3, details: `execution reverted: ${reason}` },
    })).toBe(expected);
  });

  it('shows an unknown custom-error selector when the ABI is unavailable', () => {
    expect(friendlyError({
      message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
      cause: { name: 'RpcRequestError', code: 3, message: 'execution reverted', data: '0xdeadbeef' },
    })).toBe('合约返回了无法识别的自定义错误（选择器 0xdeadbeef）。');
  });

  it('distinguishes an empty contract revert from a transport failure', () => {
    expect(friendlyError({
      message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
      cause: { code: 3, details: 'execution reverted without a reason' },
    })).toBe('Gas 预估时合约执行已回滚，但链上未返回具体原因。');
  });

  it('decodes Unified V7 PlanExecutionFailed with its inner failure evidence', () => {
    const data = encodeErrorResult({
      abi: unifiedV7ErrorAbi,
      errorName: 'PlanExecutionFailed',
      args: [
        '0x76dbb578',
        '0xc412a252ab27dd03c75f409e26119246d94198012bc9628f43dd71a27eba2e47',
      ],
    });
    const resolution = resolveRouteFiContractError({
      message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
      cause: { data },
    });

    expect(resolution).toMatchObject({
      code: 'UNIFIED_V7_PLAN_EXECUTION_FAILED',
      selector: data.slice(0, 10),
    });
    expect(resolution?.message).toContain('PlanExecutionFailed');
    expect(resolution?.message).toContain('PlanRequoteFailed');
    expect(resolution?.message).toContain('提交时固定路线无法重新报价');
    expect(resolution?.message).toContain('0x76dbb578');
    expect(resolution?.message).toContain('0xc412a252ab27dd03c75f409e26119246d94198012bc9628f43dd71a27eba2e47');
    expect(resolution).not.toHaveProperty('action');
    expect(resolution).not.toHaveProperty('retryableWithoutChange');
  });

  it.each([
    [
      '0x08c379a0',
      '0x3434343434343434343434343434343434343434343434343434343434343434',
      '交易无法正确的执行，可能是兑换的某个代币出现问题，可以尝试调整滑点限制或兑换数量。',
    ],
    [
      '0xbb2875c3',
      '0x5656565656565656565656565656565656565656565656565656565656565656',
      '实际到账数量低于最低保护值，请适当提高滑点或重新报价后重试。',
    ],
  ] as const)('uses the fixed user message for PlanExecutionFailed selector %s with an unrecognized failure hash', (
    failureSelector,
    failureHash,
    expectedMessage,
  ) => {
    const data = encodeErrorResult({
      abi: unifiedV7ErrorAbi,
      errorName: 'PlanExecutionFailed',
      args: [failureSelector, failureHash],
    });

    expect(resolveRouteFiContractError(data)).toEqual({
      code: 'UNIFIED_V7_PLAN_EXECUTION_FAILED',
      message: expectedMessage,
      selector: data.slice(0, 10),
    });
  });

  it('maps the documented FourMeme sell allowance failure to re-approval guidance', () => {
    const data = encodeErrorResult({
      abi: unifiedV7ErrorAbi,
      errorName: 'PlanExecutionFailed',
      args: [
        '0x08c379a0',
        '0x00efb924db4de2e50a329173ebfb1d5a48772698a54b31ff1dda3de9b2092aab',
      ],
    });

    expect(resolveRouteFiContractError(data)).toEqual({
      code: 'TOKEN_ALLOWANCE_INSUFFICIENT',
      message: '授权额度已变化，请重新授权代币。',
      selector: data.slice(0, 10),
    });
    expect(resolveRouteFiContractError(data)?.message).not.toContain('滑点');
  });

  it.each([
    ['DependencyHasNoCode', 'UNIFIED_V7_DEPENDENCY_HAS_NO_CODE', 'Executor 构造依赖没有 runtime code。'],
    ['InputLimitExceeded', 'UNIFIED_V7_INPUT_LIMIT_EXCEEDED', 'recipient、msg.value、attemptGasLimit 或 userMaxAmountIn 不合法，或实时所需输入超过用户上限。'],
    ['InvalidPlan', 'UNIFIED_V7_INVALID_PLAN', 'request 与 plan 不匹配，route/plan hash、端点或 hop 数不合法。'],
    ['NativeRefundFailed', 'UNIFIED_V7_NATIVE_REFUND_FAILED', 'Native Exact Output 的剩余 BNB 无法退给 msg.sender。'],
    ['OnlySelf', 'UNIFIED_V7_ONLY_SELF', '前端调用了 Executor 的内部自调用入口。'],
    ['PlanRequoteFailed', 'UNIFIED_V7_PLAN_REQUOTE_FAILED', '同一固定路线实时重报价失败；公共 swap 中通常作为 PlanExecutionFailed 的 child selector。'],
    ['UnsupportedSelector', 'UNIFIED_V7_UNSUPPORTED_SELECTOR', '向 QuoteFacade 调用了未支持的方法，通常是 ABI、方法名或地址错误。'],
    ['ZeroDependency', 'UNIFIED_V7_ZERO_DEPENDENCY', 'QuoteFacade 部署构造依赖为零。'],
  ])('decodes current Unified V7 top-level error %s', (errorName, code, message) => {
    const data = encodeErrorResult({
      abi: unifiedV7TopLevelErrorAbi,
      errorName: errorName as never,
    });
    const resolution = resolveRouteFiContractError(data);
    expect(resolution).toMatchObject({
      code,
      message,
      selector: data.slice(0, 10),
    });
    expect(resolution).not.toHaveProperty('action');
    expect(resolution).not.toHaveProperty('retryableWithoutChange');
  });

  it.each([
    ['0x76dbb578', 'PlanRequoteFailed', '提交时固定路线无法重新报价。'],
    ['0x6e3a6693', 'InputLimitExceeded', 'Exact Output 实时所需输入超过 userMaxAmountIn，或内部参数不合法。'],
    ['0xf363b677', 'InvalidBundle', '内部 request、payer、route、recipient 或 minOut 参数不合法。'],
    ['0xbd28e889', 'UnexpectedMsgValue', 'ERC-20 输入携带 BNB，或 Native value 不符合内部执行。'],
    ['0x2186f904', 'FeeNotCharged', 'plan 要求收费，但执行没有形成有效结算手续费。'],
    ['0xf4b3b1bc', 'NativeTransferFailed', 'Native BNB 输出无法发送给 recipient。'],
    ['0xe4815db6', 'InsufficientSettledFee', '手续费结算真实到账低于 plan 保护值。'],
    ['0xe5504214', 'DirectCallForbidden', '执行模块被错误地直接调用。'],
    ['0x4e487b71', 'Panic(uint256)', 'Solidity panic，例如算术、数组或断言错误。'],
    ['0x00000000', 'EmptyRevertOrInternalOutOfGas', '下游空 revert、返回少于四字节或内部 attempt gas 不足。'],
  ])('localizes documented PlanExecutionFailed child selector %s', (selector, errorName, message) => {
    const data = encodeErrorResult({
      abi: unifiedV7ErrorAbi,
      errorName: 'PlanExecutionFailed',
      args: [selector as Hex, `0x${'12'.repeat(32)}`],
    });
    const resolution = resolveRouteFiContractError(data);

    expect(resolution).toMatchObject({ code: 'UNIFIED_V7_PLAN_EXECUTION_FAILED' });
    expect(resolution?.message).toContain(errorName);
    expect(resolution?.message).toContain(message);
    expect(resolution).not.toHaveProperty('action');
    expect(resolution).not.toHaveProperty('retryableWithoutChange');
  });

  it.each([
    'execution reverted: execution reverted',
    'execution reverted: revert',
  ])('does not expose a generic wallet wrapper as a contract reason: %s', (details) => {
    expect(friendlyError({
      message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
      cause: { code: 3, details, data: '0x' },
    })).toBe('Gas 预估时合约执行已回滚，但链上未返回具体原因。');
  });

  it('does not confuse an RPC gas allowance limit with ERC20 allowance', () => {
    expect(friendlyError({
      message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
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
      message: 'ROUTEFI_ESTIMATE_GAS_FAILED',
      cause: { details },
    })).toBe(expected);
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

  it.each([
    'ROUTEFI_SUBMIT_CONTEXT_CHANGED',
    'ROUTEFI_SOURCE_CHANGED',
    'ONCHAIN_ACCOUNT_PROTECTION_STALE',
  ])(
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

  it.each([
    ['BAD_REQUEST', '请求参数、explicit route、cached plan 或调用模式不合法。'],
    ['TOKEN_BLOCKED', '输入或输出代币被 TokenSafetyRegistry 阻止。'],
    ['NO_EXECUTABLE_ROUTE', '本次成功执行的链上搜索没有得到可执行路线。'],
    ['SEARCH_BUDGET_EXHAUSTED', '候选搜索达到合约预算上限。'],
    ['PLAN_STALE', 'cached plan 的 request、route、Registry 身份或结构不再匹配。'],
    ['FIXED_LEG_FAILED', 'cached plan 中至少一跳固定 pool 当前无法报价。'],
    ['SMALL_POOL', '固定路线实时重报价被判定为小池或深度不足。'],
    ['INPUT_REQUOTE_FAILED', 'Exact Output 反推后，同一固定路线的 Exact Input 校验失败。'],
    ['INSUFFICIENT_OUTPUT', '固定路线无法满足 Exact Output 目标。'],
    ['BAD_CHILD_HINT', '子母币 hint 的 child、base、重复项或端点关系不合法。'],
    ['CHILD_HINT_BUDGET', 'child hints 或 base 组合数超过上限。'],
    ['CHILD_ROUTER_UNAPPROVED', 'child router、factory 或 WBNB 身份不符合部署白名单。'],
    ['CHILD_PAIR_MISSING', 'factory.getPair(child,base) 返回零地址、无 code 或调用失败。'],
    ['CHILD_SPECIAL_OPERATOR_REQUIRED', '该子母币需要特殊 operator，当前通用 child 路径不能安全执行。'],
    ['NO_CHILD_ROUTE', '合法 hints 没有形成可执行 child 路线。'],
    ['NO_INTERNAL_EXACT_OUT', '当前 explicit internal route 无法满足 Exact Output。'],
    ['INTERNAL_QUOTE_FAILED', '内盘官方 quote/helper 调用失败或返回零值。'],
    ['INTERNAL_EXACT_OUT', '内盘 Exact Output 求解失败或平台状态不支持该目标。'],
  ])('decodes and localizes the documented V26 quote reason %s', (reason, message) => {
    const encodedReason = bytes32Text(reason);

    expect(decodeQuoteReason(encodedReason)).toBe(reason);
    const resolution = resolveRouteFiContractError(reason);
    expect(resolution).toMatchObject({ code: reason, message });
    expect(resolution).not.toHaveProperty('action');
    expect(resolution).not.toHaveProperty('retryableWithoutChange');
  });

  it.each([
    'NATIVE_LANE_PAUSED',
    'UNSUPPORTED_EXACT_OUTPUT_PROTOCOL',
    'PROVEN_BELOW_FLOOR',
  ])('decodes the keccak hash of documented quote reason %s', (reason) => {
    expect(decodeQuoteReason(keccak256(stringToHex(reason)))).toBe(reason);
  });

  it('returns a unified localized result for contract reasons', () => {
    const resolution = resolveRouteFiContractError('SAFE_ERC20_TRANSFER_FROM');

    expect(resolution).toMatchObject({
      code: 'SAFE_ERC20_TRANSFER_FROM',
      message: '支付代币扣款失败，请检查余额和授权额度。',
    });
    expect(resolution).not.toHaveProperty('action');
    expect(resolveRouteFiContractError('ONCHAIN_UNIV4:POOL_NOT_INITIALIZED')).toMatchObject({
      code: 'POOL_NOT_INITIALIZED',
      message: '当前交易路线已更新或不可用，请重新报价。',
    });
    expect(resolveRouteFiContractError('BAD_BALANCE_DELTA')).toMatchObject({
      code: 'BAD_BALANCE_DELTA',
    });
    expect(resolveRouteFiContractError('ONCHAIN_V3:INSUFFICIENT_ADAPTER_OUTPUT')).toMatchObject({
      code: 'INSUFFICIENT_OUTPUT',
    });
    expect(resolveRouteFiContractError('INTERNAL:BAD_BALANCE_DELTA')).toMatchObject({
      code: 'BAD_BALANCE_DELTA',
    });
    expect(resolveRouteFiContractError('V2_PAIR_NOT_FOUND')).toMatchObject({
      code: 'V2_PAIR_NOT_FOUND',
    });
    expect(resolveRouteFiContractError('BAD_NATIVE_DELTA')).toMatchObject({
      code: 'BAD_NATIVE_DELTA',
    });
    expect(resolveRouteFiContractError('execution reverted: SAFE_ERC20_TRANSFER_FROM')).toMatchObject({
      code: 'SAFE_ERC20_TRANSFER_FROM',
    });
  });
});
