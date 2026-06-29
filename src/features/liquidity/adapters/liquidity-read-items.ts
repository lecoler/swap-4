import { decodeFunctionResult, encodeFunctionData, type Abi } from 'viem';
import type { AggregateReadItem } from '../../../domains/rpc/aggregate-read-plan';

type EncodeInput = Parameters<typeof encodeFunctionData>[0];
type DecodeInput = Parameters<typeof decodeFunctionResult>[0];

export function buildLiquidityReadItem<T>(input: {
  id: string;
  target: `0x${string}`;
  abi: Abi;
  functionName: string;
  args?: readonly unknown[];
  allowFailure?: boolean;
  decode: (value: unknown) => T;
}): AggregateReadItem<T> {
  return {
    id: input.id,
    target: input.target,
    allowFailure: input.allowFailure ?? false,
    callData: encodeFunctionData({
      abi: input.abi,
      functionName: input.functionName,
      args: input.args ?? [],
    } as EncodeInput),
    decode: (returnData) =>
      input.decode(
        decodeFunctionResult({
          abi: input.abi,
          functionName: input.functionName,
          data: returnData,
        } as DecodeInput) as unknown,
      ),
  };
}
