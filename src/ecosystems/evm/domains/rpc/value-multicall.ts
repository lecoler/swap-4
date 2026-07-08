import { decodeFunctionResult, encodeFunctionData, type Hex } from 'viem';
import { getChain } from '../../config/chains';
import { logDevEvent } from '../../../../shared/debug/dev-event-log';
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

function now(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

function byteLength(hex: Hex): number {
  return hex === '0x' ? 0 : Math.max(0, (hex.length - 2) / 2);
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
  const startedAt = now();
  if (__DEV_EVENT_LOG__) {
    logDevEvent('value-multicall', 'aggregate3Value:start', () => ({
      chainId: input.chainId,
      multicall3,
      itemCount: input.calls.length,
      totalValueWei: totalValue.toString(),
      items: input.calls.map((call, index) => ({
        index,
        target: call.target,
        allowFailure: call.allowFailure,
        valueWei: call.value.toString(),
        callDataBytes: byteLength(call.callData),
      })),
    }));
  }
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
  try {
    const response = await (input.client ?? createPublicReadClient(input.chainId)).call({
      to: multicall3,
      data,
      value: totalValue,
      // 带 value 的 eth_call 可能被 RPC 按 from 做余额校验；当前 Handler 预充值测税会传 0 value。
      account: input.account,
    });
    if (!response.data || response.data === '0x') {
      if (__DEV_EVENT_LOG__) {
        logDevEvent('value-multicall', 'aggregate3Value:end', () => ({
          chainId: input.chainId,
          multicall3,
          itemCount: input.calls.length,
          totalValueWei: totalValue.toString(),
          successCount: 0,
          failureCount: 0,
          durationMs: Math.round(now() - startedAt),
        }));
      }
      return [];
    }
    const results = decodeFunctionResult({
      abi: MULTICALL3_VALUE_ABI,
      functionName: 'aggregate3Value',
      data: response.data,
    }) as ValueMulticallResult[];
    if (__DEV_EVENT_LOG__) {
      logDevEvent('value-multicall', 'aggregate3Value:end', () => ({
        chainId: input.chainId,
        multicall3,
        itemCount: input.calls.length,
        totalValueWei: totalValue.toString(),
        successCount: results.filter((result) => result.success).length,
        failureCount: results.filter((result) => !result.success).length,
        durationMs: Math.round(now() - startedAt),
      }));
    }
    return results;
  } catch (error) {
    if (__DEV_EVENT_LOG__) {
      logDevEvent('value-multicall', 'aggregate3Value:error', () => ({
        chainId: input.chainId,
        multicall3,
        itemCount: input.calls.length,
        totalValueWei: totalValue.toString(),
        durationMs: Math.round(now() - startedAt),
        error: error instanceof Error ? error.message : String(error),
      }));
    }
    throw error;
  }
}
