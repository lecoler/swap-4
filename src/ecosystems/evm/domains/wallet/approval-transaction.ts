import { encodeFunctionData, erc20Abi } from 'viem';
import type { Address, TxPayload } from '../routefi/types';

export function buildErc20ApprovalTransaction(
  token: Address,
  spender: Address,
  amount: bigint,
): TxPayload {
  return {
    to: token,
    data: encodeFunctionData({
      abi: erc20Abi,
      functionName: 'approve',
      args: [spender, amount],
    }),
  };
}
