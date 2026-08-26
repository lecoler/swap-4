import type { Abi, AbiParameter } from 'viem';
import {
  UNIFIED_V7_CHILD_HINT_COMPONENTS,
  UNIFIED_V7_EXACT_INPUT_REQUEST_COMPONENTS,
  UNIFIED_V7_EXACT_OUTPUT_PLAN_COMPONENTS,
  UNIFIED_V7_EXACT_OUTPUT_REQUEST_COMPONENTS,
  UNIFIED_V7_EXECUTION_PLAN_COMPONENTS,
  UNIFIED_V7_ROUTE_COMPONENTS,
} from './abi-components';

const EXACT_INPUT_REQUEST = {
  name: 'request',
  type: 'tuple',
  components: UNIFIED_V7_EXACT_INPUT_REQUEST_COMPONENTS,
} as const;
const EXACT_OUTPUT_REQUEST = {
  name: 'request',
  type: 'tuple',
  components: UNIFIED_V7_EXACT_OUTPUT_REQUEST_COMPONENTS,
} as const;
const EXECUTION_PLAN = {
  name: 'plan',
  type: 'tuple',
  components: UNIFIED_V7_EXECUTION_PLAN_COMPONENTS,
} as const;
const EXACT_OUTPUT_PLAN = {
  name: 'plan',
  type: 'tuple',
  components: UNIFIED_V7_EXACT_OUTPUT_PLAN_COMPONENTS,
} as const;
const CHILD_HINTS = {
  name: 'hints',
  type: 'tuple[]',
  components: UNIFIED_V7_CHILD_HINT_COMPONENTS,
} as const;
const EXPLICIT_ROUTE = {
  name: 'explicitRoute',
  type: 'tuple',
  components: UNIFIED_V7_ROUTE_COMPONENTS,
} as const;
const QUOTE_PREFIX_OUTPUTS = [{ name: 'ok', type: 'bool' }] as const;
const QUOTE_SUFFIX_OUTPUTS = [{ name: 'reason', type: 'bytes32' }] as const;

function quoteFunction(
  name: string,
  request: AbiParameter,
  plan: AbiParameter,
  additionalInput?: AbiParameter,
) {
  return {
    type: 'function',
    name,
    stateMutability: 'nonpayable',
    inputs: additionalInput ? [request, additionalInput] : [request],
    outputs: [...QUOTE_PREFIX_OUTPUTS, plan, ...QUOTE_SUFFIX_OUTPUTS],
  } as const;
}

export const UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI: Abi = [
  quoteFunction('quoteBestExactInputV7', EXACT_INPUT_REQUEST, EXECUTION_PLAN),
  quoteFunction('quoteCachedExactInputV7', EXACT_INPUT_REQUEST, EXECUTION_PLAN, {
    ...EXECUTION_PLAN,
    name: 'cachedPlan',
  }),
  quoteFunction('quoteCachedInternalExactInputV7', EXACT_INPUT_REQUEST, EXECUTION_PLAN, {
    ...EXECUTION_PLAN,
    name: 'cachedPlan',
  }),
  quoteFunction('quoteChildExactInputV7', EXACT_INPUT_REQUEST, EXECUTION_PLAN, CHILD_HINTS),
  quoteFunction('quoteInternalExactInputV7', EXACT_INPUT_REQUEST, EXECUTION_PLAN, EXPLICIT_ROUTE),
  quoteFunction('quoteBestExactOutputV7', EXACT_OUTPUT_REQUEST, EXACT_OUTPUT_PLAN),
  quoteFunction('quoteCachedExactOutputV7', EXACT_OUTPUT_REQUEST, EXACT_OUTPUT_PLAN, {
    ...EXACT_OUTPUT_PLAN,
    name: 'cachedPlan',
  }),
  quoteFunction('quoteChildExactOutputV7', EXACT_OUTPUT_REQUEST, EXACT_OUTPUT_PLAN, CHILD_HINTS),
  quoteFunction('quoteInternalExactOutputV7', EXACT_OUTPUT_REQUEST, EXACT_OUTPUT_PLAN, EXPLICIT_ROUTE),
];

export const UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI: Abi = [
  {
    type: 'function',
    name: 'swapExactInputV7',
    stateMutability: 'payable',
    inputs: [
      EXACT_INPUT_REQUEST,
      EXECUTION_PLAN,
      { name: 'recipient', type: 'address' },
      { name: 'userMinOut', type: 'uint256' },
      { name: 'attemptGasLimit', type: 'uint256' },
    ],
    outputs: [{ name: 'amountOut', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'swapExactOutputV7',
    stateMutability: 'payable',
    inputs: [
      EXACT_OUTPUT_REQUEST,
      EXACT_OUTPUT_PLAN,
      { name: 'recipient', type: 'address' },
      { name: 'userMaxAmountIn', type: 'uint256' },
      { name: 'attemptGasLimit', type: 'uint256' },
    ],
    outputs: [
      { name: 'amountIn', type: 'uint256' },
      { name: 'amountOut', type: 'uint256' },
    ],
  },
];
