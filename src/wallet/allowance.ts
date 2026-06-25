import { decodeFunctionResult, encodeFunctionData, type Hex } from 'viem';
import { queueReadMulticall } from '../rpc/read-multicall';

const ERC20_ALLOWANCE_ABI = [
  {
    type: 'function',
    name: 'allowance',
    stateMutability: 'view',
    inputs: [
      { name: 'owner', type: 'address' },
      { name: 'spender', type: 'address' },
    ],
    outputs: [{ name: '', type: 'uint256' }],
  },
] as const;

export interface AllowanceReadClient {
  readContract(input: {
    address: `0x${string}`;
    abi: typeof ERC20_ALLOWANCE_ABI;
    functionName: 'allowance';
    args: readonly [`0x${string}`, `0x${string}`];
  }): Promise<bigint>;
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
      abi: ERC20_ALLOWANCE_ABI,
      functionName: 'allowance',
      args: [input.owner, input.spender],
    });
  }

  const callData = encodeFunctionData({
    abi: ERC20_ALLOWANCE_ABI,
    functionName: 'allowance',
    args: [input.owner, input.spender],
  });
  // allowance 是标准 view 读，默认进入普通 Multicall3 队列，方便与同一 tick 的其它 dirty 读取合并。
  const result = await queueReadMulticall({
    chainId: input.chainId,
    target: input.token,
    callData,
    allowFailure: true,
  });
  if (!result.success) throw new Error('ALLOWANCE_READ_FAILED');
  return decodeFunctionResult({
    abi: ERC20_ALLOWANCE_ABI,
    functionName: 'allowance',
    data: result.returnData as Hex,
  }) as bigint;
}
