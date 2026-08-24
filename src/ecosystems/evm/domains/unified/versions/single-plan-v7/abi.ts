import type { Abi } from 'viem';
import quoteFacadeAbiJson from './abis/RouteFiBscSinglePlanQuoteFacadeV7.json' with { type: 'json' };
import executorAbiJson from './abis/RouteFiBscSinglePlanExecutorV7.json' with { type: 'json' };

const quoteFacadeAbi = quoteFacadeAbiJson as Abi;
const bestExactOutput = quoteFacadeAbi.find((item) =>
  item.type === 'function' && item.name === 'quoteBestExactOutputV7');
const internalExactInput = quoteFacadeAbi.find((item) =>
  item.type === 'function' && item.name === 'quoteInternalExactInputV7');

if (
  !bestExactOutput
  || bestExactOutput.type !== 'function'
  || !internalExactInput
  || internalExactInput.type !== 'function'
  || !bestExactOutput.inputs[0]
  || !internalExactInput.inputs[1]
) throw new Error('UNIFIED_SINGLE_PLAN_V7_ABI_TEMPLATE_MISSING');

// The current QuoteFacade adds the explicit-route Exact Output entry while retaining
// the V7 tuple schemas. Build it from the committed V7 request/route definitions so
// the long-lived frontend ABI does not depend on disposable reference packages.
const internalExactOutput = {
  ...bestExactOutput,
  name: 'quoteInternalExactOutputV7',
  inputs: [bestExactOutput.inputs[0], internalExactInput.inputs[1]],
} as const;

export const UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI = [
  ...quoteFacadeAbi,
  internalExactOutput,
] as Abi;
export const UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI = executorAbiJson as Abi;
