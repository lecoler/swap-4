import { decodeFunctionResult, encodeFunctionData, type Hex } from 'viem';
import { getChain } from '../config/chains';
import { createPublicReadClient } from './public-read-client';

const MULTICALL3_VALUE_ABI = [
  {
    type: 'function',
    name: 'aggregate3Value',
    stateMutability: 'payable',
    inputs: [
      {
        name: 'calls',
        type: 'tuple[]',
        components: [
          { name: 'target', type: 'address' },
          { name: 'allowFailure', type: 'bool' },
          { name: 'value', type: 'uint256' },
          { name: 'callData', type: 'bytes' },
        ],
      },
    ],
    outputs: [
      {
        name: 'returnData',
        type: 'tuple[]',
        components: [
          { name: 'success', type: 'bool' },
          { name: 'returnData', type: 'bytes' },
        ],
      },
    ],
  },
] as const;

export interface ValueMulticallItem {
  target: `0x${string}`;
  allowFailure: boolean;
  value: bigint;
  callData: Hex;
}

export interface ValueMulticallResult {
  success: boolean;
  returnData: Hex;
}

interface ValueMulticallClient {
  call(input: { to: `0x${string}`; data: Hex; value?: bigint; account?: `0x${string}` }): Promise<{ data?: Hex }>;
}

export async function valueMulticall(input: {
  chainId: number;
  calls: readonly ValueMulticallItem[];
  account?: `0x${string}`;
  client?: ValueMulticallClient;
}): Promise<ValueMulticallResult[]> {
  if (!input.calls.length) return [];
  const multicall3 = getChain(input.chainId).multicall3Address;
  if (!multicall3) throw new Error(`Multicall3 is not configured for chain ${input.chainId}`);
  const totalValue = input.calls.reduce((sum, call) => sum + call.value, 0n);
  const data = encodeFunctionData({
    abi: MULTICALL3_VALUE_ABI,
    functionName: 'aggregate3Value',
    args: [input.calls.map((call) => ({
      target: call.target,
      allowFailure: call.allowFailure,
      value: call.value,
      callData: call.callData,
    }))],
  });
  // aggregate3Value 顶层 value 必须等于所有 item 的 value 之和，否则 Multicall3 会整体 revert。
  const response = await (input.client ?? createPublicReadClient(input.chainId)).call({
    to: multicall3,
    data,
    value: totalValue,
    // 带 value 的 eth_call 可能被 RPC 按 from 做余额校验，显式传当前钱包地址更稳定。
    account: input.account,
  });
  if (!response.data || response.data === '0x') return [];
  return decodeFunctionResult({
    abi: MULTICALL3_VALUE_ABI,
    functionName: 'aggregate3Value',
    data: response.data,
  }) as ValueMulticallResult[];
}
