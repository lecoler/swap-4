import { describe, expect, it } from 'vitest';
import fullExecutorAbi from '../../docs/trading/unified/references/bsc-single-plan-v7/abis/RouteFiBscSinglePlanExecutorV7.json';
import fullQuoteFacadeAbi from '../../docs/trading/unified/references/bsc-single-plan-v7/abis/RouteFiBscSinglePlanQuoteFacadeV7.json';
import {
  UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI,
  UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI,
} from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/abi';

const QUOTE_FUNCTION_NAMES = [
  'quoteBestExactInputV7',
  'quoteCachedExactInputV7',
  'quoteCachedInternalExactInputV7',
  'quoteChildExactInputV7',
  'quoteInternalExactInputV7',
  'quoteBestExactOutputV7',
  'quoteCachedExactOutputV7',
  'quoteChildExactOutputV7',
  'quoteInternalExactOutputV7',
] as const;

const EXECUTOR_FUNCTION_NAMES = [
  'swapExactInputV7',
  'swapExactOutputV7',
] as const;

function stripMetadata(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripMetadata);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== 'internalType')
      .map(([key, entry]) => [key, stripMetadata(entry)]),
  );
}

function selectFunctions(abi: readonly unknown[], names: readonly string[]): unknown[] {
  const selected = names.map((name) => abi.find((item) => (
    typeof item === 'object'
      && item !== null
      && 'type' in item
      && item.type === 'function'
      && 'name' in item
      && item.name === name
  )));
  expect(selected).not.toContain(undefined);
  return selected;
}

describe('Unified V7 production ABI', () => {
  it('keeps only the QuoteFacade methods used by the browser runtime', () => {
    expect(UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI.map((item) => (
      item.type === 'function' ? item.name : undefined
    )))
      .toEqual(QUOTE_FUNCTION_NAMES);
    expect(stripMetadata(UNIFIED_SINGLE_PLAN_V7_QUOTE_FACADE_ABI))
      .toEqual(stripMetadata(selectFunctions(fullQuoteFacadeAbi, QUOTE_FUNCTION_NAMES)));
  });

  it('keeps only the Executor methods used by the browser runtime', () => {
    expect(UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI.map((item) => (
      item.type === 'function' ? item.name : undefined
    )))
      .toEqual(EXECUTOR_FUNCTION_NAMES);
    expect(stripMetadata(UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI))
      .toEqual(stripMetadata(selectFunctions(fullExecutorAbi, EXECUTOR_FUNCTION_NAMES)));
    expect(fullExecutorAbi).toEqual(expect.arrayContaining([
      expect.objectContaining({
        type: 'function',
        name: 'executeExactInputPlanFromV24',
      }),
    ]));
    expect(UNIFIED_SINGLE_PLAN_V7_EXECUTOR_ABI).not.toEqual(expect.arrayContaining([
      expect.objectContaining({
        type: 'function',
        name: 'executeExactInputPlanFromV24',
      }),
    ]));
  });
});
