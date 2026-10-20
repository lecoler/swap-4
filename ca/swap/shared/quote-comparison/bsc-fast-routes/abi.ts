import type { Abi } from 'viem';
export { V2_ADAPTER_ABI as BOUNDARY_QUOTE_ABI } from '../../../../../src/ecosystems/evm/domains/swap-aggregator/abi/UniswapV2Adapter';

const route = [
  { name: 'legs', type: 'tuple[]', components: [
    { name: 'protocolType', type: 'uint8' }, { name: 'venueKey', type: 'bytes32' },
    { name: 'adapter', type: 'address' }, { name: 'tokenIn', type: 'address' },
    { name: 'tokenOut', type: 'address' }, { name: 'pool', type: 'address' },
    { name: 'fee', type: 'uint24' }, { name: 'adapterData', type: 'bytes' }, { name: 'poolHops', type: 'uint8' },
  ] },
  { name: 'poolHopCount', type: 'uint8' }, { name: 'routeHash', type: 'bytes32' },
] as const;
// The full return tuple is needed to decode mainRoute; fee/amount fields are discarded.
const plan = { name: 'plan', type: 'tuple', components: [
  { name: 'mainRoute', type: 'tuple', components: route }, { name: 'feeRoute', type: 'tuple', components: route },
  { name: 'feeAnchor', type: 'address' }, { name: 'feeSettlement', type: 'address' },
  { name: 'sourceFeeAmount', type: 'uint256' }, { name: 'expectedUserAmountOut', type: 'uint256' },
  { name: 'userAmountOutMin', type: 'uint256' }, { name: 'expectedSettledFee', type: 'uint256' },
  { name: 'feeAmountOutMin', type: 'uint256' }, { name: 'behaviorFlags', type: 'uint256' }, { name: 'planHash', type: 'bytes32' },
] } as const;
const outputPlan = { name: 'plan', type: 'tuple', components: [
  { ...plan, name: 'executionPlan' }, { name: 'requiredAmountIn', type: 'uint256' },
  { name: 'maxAmountIn', type: 'uint256' }, { name: 'planHash', type: 'bytes32' },
] } as const;
const hints = { name: 'hints', type: 'tuple[]', components: [
  { name: 'childToken', type: 'address' }, { name: 'router', type: 'address' }, { name: 'baseTokens', type: 'address[]' },
] } as const;
function quote(name: string, exactOutput: boolean, child = false) {
  const request = { name: 'request', type: 'tuple', components: [
    { name: 'tokenIn', type: 'address' }, { name: 'tokenOut', type: 'address' },
    { name: exactOutput ? 'amountOut' : 'amountIn', type: 'uint256' }, { name: 'slippageBps', type: 'uint16' },
  ] } as const;
  return { type: 'function', name, stateMutability: 'nonpayable', inputs: child ? [request, hints] : [request],
    outputs: [{ name: 'ok', type: 'bool' }, exactOutput ? outputPlan : plan, { name: 'reason', type: 'bytes32' }] } as const;
}
export const BSC_FAST_ROUTE_ABI: Abi = [
  quote('quoteBestExactInputV7', false), quote('quoteBestExactOutputV7', true),
  quote('quoteChildExactInputV7', false, true), quote('quoteChildExactOutputV7', true, true),
];
