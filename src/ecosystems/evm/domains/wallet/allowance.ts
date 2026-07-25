import { decodeFunctionResult, encodeFunctionData, erc20Abi, type Hex } from 'viem';
import { queueReadMulticall } from '../rpc/read-multicall';
import { ZERO_ADDRESS } from '../../config/chains';
import type { AggregateReadItem } from '../rpc/aggregate-read-plan';
import type { Address } from '../routefi/types';

export interface AllowanceReadClient {
  readContract(input: {
    address: `0x${string}`;
    abi: typeof erc20Abi;
    functionName: 'allowance';
    args: readonly [`0x${string}`, `0x${string}`];
  }): Promise<bigint>;
}

export function encodeErc20AllowanceCall(owner: `0x${string}`, spender: `0x${string}`): Hex {
  return encodeFunctionData({
    abi: erc20Abi,
    functionName: 'allowance',
    args: [owner, spender],
  });
}

export function decodeErc20AllowanceResult(returnData: Hex): bigint {
  return decodeFunctionResult({
    abi: erc20Abi,
    functionName: 'allowance',
    data: returnData,
  }) as bigint;
}

export async function readErc20Allowance(input: {
  chainId: number;
  token: `0x${string}`;
  owner: `0x${string}`;
  spender: `0x${string}`;
  client?: AllowanceReadClient;
}): Promise<bigint> {
  if (input.client) {
    return input.client.readContract({
      address: input.token,
      abi: erc20Abi,
      functionName: 'allowance',
      args: [input.owner, input.spender],
    });
  }

  const callData = encodeErc20AllowanceCall(input.owner, input.spender);
  // allowance 是标准 view 读，默认进入普通 Multicall3 队列，方便与同一 tick 的其它 dirty 读取合并。
  const result = await queueReadMulticall({
    chainId: input.chainId,
    target: input.token,
    callData,
    allowFailure: true,
  });
  if (!result.success) throw new Error('ALLOWANCE_READ_FAILED');
  return decodeErc20AllowanceResult(result.returnData as Hex);
}

export function buildAllowanceReadItem(input: {
  token?: Address;
  owner?: Address;
  spender?: Address;
  id?: string;
  allowFailure?: boolean;
}): AggregateReadItem<bigint> | undefined {
  if (!input.token || !input.owner || !input.spender) return undefined;
  const token = input.token.toLowerCase() as Address;
  if (token === ZERO_ADDRESS) return undefined;
  const owner = input.owner.toLowerCase() as Address;
  const spender = input.spender.toLowerCase() as Address;
  return {
    id: input.id ?? `allowance.${token}.${spender}`,
    target: token,
    allowFailure: input.allowFailure ?? true,
    callData: encodeErc20AllowanceCall(owner, spender),
    decode: decodeErc20AllowanceResult,
  };
}
