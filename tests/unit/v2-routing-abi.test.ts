import { toFunctionSelector, type AbiFunction } from 'viem';
import { describe, expect, it } from 'vitest';
import {
  V2_ROUTER_SWAP_ABI,
  V2_ROUTING_HANDLER_ABI,
} from '../../src/ecosystems/evm/domains/quotes/v2-child/v2-routing-abi';

function functionByName(
  abi: readonly unknown[],
  name: string,
): AbiFunction {
  const item = abi.find((candidate) => (
    typeof candidate === 'object'
    && candidate !== null
    && 'type' in candidate
    && candidate.type === 'function'
    && 'name' in candidate
    && candidate.name === name
  ));
  expect(item).toBeTruthy();
  return item as AbiFunction;
}

describe('V2 runtime ABI compatibility', () => {
  it('keeps every Handler selector stable', () => {
    expect(Object.fromEntries(V2_ROUTING_HANDLER_ABI.map((item) => [
      item.name,
      toFunctionSelector(item),
    ]))).toEqual({
      quoteBestV2Route: '0x2486693a',
      quoteV2Path: '0x692789cc',
      getV2TokenUsdPrices: '0x63a7b0c9',
    });
  });

  it('keeps the nested Handler request and response tuple order stable', () => {
    const bestRoute = functionByName(V2_ROUTING_HANDLER_ABI, 'quoteBestV2Route');
    expect(bestRoute.inputs[0]).toMatchObject({
      type: 'tuple',
      name: 'request',
      components: [
        { type: 'uint8', name: 'quoteKind' },
        { type: 'address', name: 'router' },
        { type: 'address', name: 'wrappedNative' },
        { type: 'address', name: 'tokenIn' },
        { type: 'address', name: 'tokenOut' },
        { type: 'uint256', name: 'amountSpecified' },
        { type: 'uint16', name: 'executionSlippageBps' },
        { type: 'bool', name: 'nativeIn' },
        { type: 'bool', name: 'nativeOut' },
        { type: 'address[]', name: 'baseTokens' },
      ],
    });
    expect(bestRoute.outputs[0]).toMatchObject({
      type: 'tuple',
      name: 'result',
      components: [
        { type: 'uint8', name: 'status' },
        {
          type: 'tuple',
          name: 'swap',
          components: [
            { type: 'uint8', name: 'method' },
            { type: 'address', name: 'router' },
            { type: 'uint256', name: 'quotedAmountIn' },
            { type: 'uint256', name: 'quotedAmountOut' },
            { type: 'uint256', name: 'amountIn' },
            { type: 'uint256', name: 'amountOut' },
            { type: 'uint256', name: 'amountOutMin' },
            { type: 'uint256', name: 'amountInMax' },
            { type: 'address[]', name: 'path' },
            { type: 'uint256', name: 'value' },
          ],
        },
        { type: 'uint256[]', name: 'amounts' },
        { type: 'uint256', name: 'candidateCount' },
        { type: 'uint256', name: 'failedCandidateCount' },
      ],
    });
  });

  it('keeps all six router write selectors and mutability declarations stable', () => {
    expect(Object.fromEntries(V2_ROUTER_SWAP_ABI.map((item) => [
      item.name,
      {
        selector: toFunctionSelector(item),
        stateMutability: item.stateMutability,
      },
    ]))).toEqual({
      swapExactETHForTokensSupportingFeeOnTransferTokens: {
        selector: '0xb6f9de95',
        stateMutability: 'payable',
      },
      swapExactTokensForETHSupportingFeeOnTransferTokens: {
        selector: '0x791ac947',
        stateMutability: 'nonpayable',
      },
      swapExactTokensForTokensSupportingFeeOnTransferTokens: {
        selector: '0x5c11d795',
        stateMutability: 'nonpayable',
      },
      swapETHForExactTokens: {
        selector: '0xfb3bdb41',
        stateMutability: 'payable',
      },
      swapTokensForExactETH: {
        selector: '0x4a25d94a',
        stateMutability: 'nonpayable',
      },
      swapTokensForExactTokens: {
        selector: '0x8803dbee',
        stateMutability: 'nonpayable',
      },
    });
  });
});
