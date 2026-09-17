import type { Hex } from 'viem';
import { t } from '../../../../../shared/i18n';
import { createContractErrorDecoder, type ContractErrorResolution } from '../../trading/contract-error';

const UNIFIED_V7_CUSTOM_ERROR_ABI = [
  { type: 'error', name: 'DependencyHasNoCode', inputs: [] },
  { type: 'error', name: 'InputLimitExceeded', inputs: [] },
  { type: 'error', name: 'InvalidPlan', inputs: [] },
  { type: 'error', name: 'NativeRefundFailed', inputs: [] },
  { type: 'error', name: 'OnlySelf', inputs: [] },
  {
    type: 'error',
    name: 'PlanExecutionFailed',
    inputs: [
      { name: 'failureSelector', type: 'bytes4' },
      { name: 'failureHash', type: 'bytes32' },
    ],
  },
  { type: 'error', name: 'PlanRequoteFailed', inputs: [] },
  { type: 'error', name: 'UnsupportedSelector', inputs: [] },
  { type: 'error', name: 'ZeroDependency', inputs: [] },
] as const;

const UNIFIED_V7_FAILURE_SELECTORS = {
  '0x76dbb578': {
    name: 'PlanRequoteFailed',
    message: () => t('The submitted fixed route could not be requoted.'),
  },
  '0x6e3a6693': {
    name: 'InputLimitExceeded',
    message: () => t('The live required input for Exact Output exceeds userMaxAmountIn, or an internal parameter is invalid.'),
  },
  '0xf363b677': {
    name: 'InvalidBundle',
    message: () => t('An internal request, payer, route, recipient, or minOut parameter is invalid.'),
  },
  '0xbd28e889': {
    name: 'UnexpectedMsgValue',
    message: () => t('An ERC-20 input included native tokens, or the native value does not match internal execution.'),
  },
  '0x2186f904': {
    name: 'FeeNotCharged',
    message: () => t('The plan requires a fee, but execution did not produce a valid settlement fee.'),
  },
  '0xf4b3b1bc': {
    name: 'NativeTransferFailed',
    message: () => t('The native token output could not be sent to the recipient.'),
  },
  '0xbb2875c3': {
    name: 'InsufficientOutput',
    message: () => t('The actual received amount is below userMinOut or the Exact Output target.'),
  },
  '0xe4815db6': {
    name: 'InsufficientSettledFee',
    message: () => t("The actual settled fee is below the plan's protected amount."),
  },
  '0xe5504214': {
    name: 'DirectCallForbidden',
    message: () => t('An execution module was called directly instead of through Executor.'),
  },
  '0x08c379a0': {
    name: 'Error(string)',
    message: () => t('A token, pool, adapter, router, Permit2, or internal-market protocol reverted with a string error.'),
  },
  '0x4e487b71': {
    name: 'Panic(uint256)',
    message: () => t('A Solidity panic occurred, such as an arithmetic, array, or assertion error.'),
  },
  '0x00000000': {
    name: 'EmptyRevertOrInternalOutOfGas',
    message: () => t('A downstream call reverted without data, returned fewer than four bytes, or ran out of internal attempt gas.'),
  },
};

const FOURMEME_SELL_ALLOWANCE_FAILURE_HASH =
  '0x00efb924db4de2e50a329173ebfb1d5a48772698a54b31ff1dda3de9b2092aab';

function resolveUnifiedV7PlanFailureMessage(failureSelector: string): string | undefined {
  const selector = failureSelector.toLowerCase();
  if (selector === '0x08c379a0') {
    return t('The trade could not be executed correctly. One of the swapped tokens may have an issue. Try adjusting the slippage limit or swap amount.');
  }
  if (selector === '0xbb2875c3') {
    return t('The actual received amount is below the minimum protected amount. Increase the slippage appropriately or request a fresh quote and try again.');
  }
  return undefined;
}

const UNIFIED_V7_QUOTE_REASON_MESSAGES = {
  BAD_REQUEST: 'The request parameters, explicit route, cached plan, or call mode are invalid.',
  TOKEN_BLOCKED: 'The input or output token is blocked by TokenSafetyRegistry.',
  NO_EXECUTABLE_ROUTE: 'The successful on-chain search did not produce an executable route.',
  SEARCH_BUDGET_EXHAUSTED: 'The candidate search reached the contract budget limit.',
  PLAN_STALE: 'The cached plan no longer matches the request, route, Registry identity, or structure.',
  FIXED_LEG_FAILED: 'At least one fixed pool in the cached plan cannot currently be quoted.',
  SMALL_POOL: 'The fixed route was rejected during live requoting because its pool is too small or lacks depth.',
  INPUT_REQUOTE_FAILED: 'After solving Exact Output, Exact Input validation of the same fixed route failed.',
  INSUFFICIENT_OUTPUT: 'The fixed route cannot satisfy the Exact Output target.',
  BAD_CHILD_HINT: 'The child-token hint has an invalid child, base, duplicate entry, or endpoint relationship.',
  CHILD_HINT_BUDGET: 'The number of child hints or base combinations exceeds the limit.',
  CHILD_ROUTER_UNAPPROVED: 'The child router, factory, or wrapped native token identity is not approved by the deployment.',
  CHILD_PAIR_MISSING: 'factory.getPair(child, base) returned the zero address, had no code, or failed.',
  CHILD_SPECIAL_OPERATOR_REQUIRED: 'This child token requires a special operator and cannot be executed safely through the generic child route.',
  NO_CHILD_ROUTE: 'The valid hints did not produce an executable child route.',
  NO_INTERNAL_EXACT_OUT: 'The current explicit internal route cannot satisfy Exact Output.',
  INTERNAL_QUOTE_FAILED: 'The internal market quote or helper call failed or returned zero.',
  INTERNAL_EXACT_OUT: 'Solving internal-market Exact Output failed, or the platform state does not support the target.',
} as const satisfies Record<string, string>;

const messages: Record<string, string> = {
  UNIFIED_V7_DEPENDENCY_HAS_NO_CODE: 'An Executor constructor dependency has no runtime code.',
  UNIFIED_V7_INPUT_LIMIT_EXCEEDED: 'The recipient, msg.value, attemptGasLimit, or userMaxAmountIn is invalid, or the live required input exceeds the user limit.',
  UNIFIED_V7_INVALID_PLAN: 'The request does not match the plan, or the route/plan hash, endpoints, or hop count is invalid.',
  UNIFIED_V7_NATIVE_REFUND_FAILED: 'The remaining native token from an Exact Output swap could not be refunded to the sender.',
  UNIFIED_V7_ONLY_SELF: 'The frontend called an internal self-call entry point on Executor.',
  UNIFIED_V7_PLAN_REQUOTE_FAILED: 'Live requoting of the fixed route failed; in public swaps this usually appears as a PlanExecutionFailed child selector.',
  UNIFIED_V7_UNSUPPORTED_SELECTOR: 'QuoteFacade was called with an unsupported method, usually because the ABI, method name, or address is incorrect.',
  UNIFIED_V7_ZERO_DEPENDENCY: 'A QuoteFacade constructor dependency is the zero address.',
};

const codes: Record<string, string> = {
  DependencyHasNoCode: 'UNIFIED_V7_DEPENDENCY_HAS_NO_CODE',
  InputLimitExceeded: 'UNIFIED_V7_INPUT_LIMIT_EXCEEDED',
  InvalidPlan: 'UNIFIED_V7_INVALID_PLAN',
  NativeRefundFailed: 'UNIFIED_V7_NATIVE_REFUND_FAILED',
  OnlySelf: 'UNIFIED_V7_ONLY_SELF',
  PlanExecutionFailed: 'UNIFIED_V7_PLAN_EXECUTION_FAILED',
  PlanRequoteFailed: 'UNIFIED_V7_PLAN_REQUOTE_FAILED',
  UnsupportedSelector: 'UNIFIED_V7_UNSUPPORTED_SELECTOR',
  ZeroDependency: 'UNIFIED_V7_ZERO_DEPENDENCY',
};

function resolvePlanFailure(
  errorName: string,
  args?: readonly unknown[],
  data?: Hex): ContractErrorResolution | undefined {
  if (errorName === 'PlanExecutionFailed') {
    const failureSelector = typeof args?.[0] === 'string' ? args[0] : 'unknown';
    const failureHash = typeof args?.[1] === 'string' ? args[1] : 'unknown';
    if (
      failureSelector.toLowerCase() === '0x08c379a0'
      && failureHash.toLowerCase() === FOURMEME_SELL_ALLOWANCE_FAILURE_HASH
    ) {
      return {
        code: 'TOKEN_ALLOWANCE_INSUFFICIENT',
        message: t('Allowance changed. Approve the token again.'),
        ...(data ? { selector: data.slice(0, 10) as Hex } : {}),
      };
    }
    const fixedMessage = resolveUnifiedV7PlanFailureMessage(failureSelector);
    if (fixedMessage) {
      return {
        code: 'UNIFIED_V7_PLAN_EXECUTION_FAILED',
        message: fixedMessage,
        ...(data ? { selector: data.slice(0, 10) as `0x${string}` } : {}),
      };
    }
    const failure = UNIFIED_V7_FAILURE_SELECTORS[
      failureSelector.toLowerCase() as keyof typeof UNIFIED_V7_FAILURE_SELECTORS
    ];
    return {
      code: 'UNIFIED_V7_PLAN_EXECUTION_FAILED',
      message: t(
        'PlanExecutionFailed: the fixed plan failed during live requoting or downstream execution: {{detail}} (inner error {{error}}, selector {{selector}}, failure hash {{hash}}).',
        {
          detail: failure ? failure.message() : t('An unknown downstream error occurred.'),
          error: failure?.name ?? 'Unknown',
          selector: failureSelector,
          hash: failureHash,
        },
      ),
      ...(data ? { selector: data.slice(0, 10) as `0x${string}` } : {}),
    };
  }

  return undefined;
}

const decoder = createContractErrorDecoder({ abi: UNIFIED_V7_CUSTOM_ERROR_ABI, messages, codes, quoteMessages: UNIFIED_V7_QUOTE_REASON_MESSAGES, resolveDecoded: resolvePlanFailure });
export const decodeUnifiedContractReason = decoder.decodeReason;
export const resolveUnifiedContractError = decoder.resolve;
export const formatUnifiedContractError = decoder.format;
