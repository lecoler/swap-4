import { resolveUnifiedContractError, decodeUnifiedContractReason } from '../../src/ecosystems/evm/domains/unified/core/contract-error';
import { describe, expect, it } from 'vitest';
import { encodeErrorResult, type Hex } from 'viem';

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

function bytes32Text(text: string): `0x${string}` {
  return `0x${[...text].map((char) => char.charCodeAt(0).toString(16).padStart(2, '0')).join('').padEnd(64, '0')}`;
}

describe('Unified contract errors', () => {
  it('decodes Unified V7 PlanExecutionFailed with its inner failure evidence', () => {
    const data = encodeErrorResult({
      abi: unifiedV7ErrorAbi,
      errorName: 'PlanExecutionFailed',
      args: [
        '0x76dbb578',
        '0xc412a252ab27dd03c75f409e26119246d94198012bc9628f43dd71a27eba2e47',
      ],
    });
    const resolution = resolveUnifiedContractError({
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

    expect(resolveUnifiedContractError(data)).toEqual({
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

    expect(resolveUnifiedContractError(data)).toEqual({
      code: 'TOKEN_ALLOWANCE_INSUFFICIENT',
      message: '授权额度已变化，请重新授权代币。',
      selector: data.slice(0, 10),
    });
    expect(resolveUnifiedContractError(data)?.message).not.toContain('滑点');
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
  ])('decodes current Unified V7 top-level error %s', (
    errorName,
    code,
    message) => {
    const data = encodeErrorResult({
      abi: unifiedV7TopLevelErrorAbi,
      errorName: errorName as never,
    });
    const resolution = resolveUnifiedContractError(data);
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
  ])('localizes documented PlanExecutionFailed child selector %s', (
    selector,
    errorName,
    message) => {
    const data = encodeErrorResult({
      abi: unifiedV7ErrorAbi,
      errorName: 'PlanExecutionFailed',
      args: [selector as Hex, `0x${'12'.repeat(32)}`],
    });
    const resolution = resolveUnifiedContractError(data);

    expect(resolution).toMatchObject({ code: 'UNIFIED_V7_PLAN_EXECUTION_FAILED' });
    expect(resolution?.message).toContain(errorName);
    expect(resolution?.message).toContain(message);
    expect(resolution).not.toHaveProperty('action');
    expect(resolution).not.toHaveProperty('retryableWithoutChange');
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

    expect(decodeUnifiedContractReason(encodedReason)).toBe(reason);
    const resolution = resolveUnifiedContractError(reason);
    expect(resolution).toMatchObject({ code: reason, message });
    expect(resolution).not.toHaveProperty('action');
    expect(resolution).not.toHaveProperty('retryableWithoutChange');
  });
});
