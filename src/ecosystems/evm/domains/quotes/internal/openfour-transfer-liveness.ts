import { decodeFunctionResult, encodeFunctionData } from 'viem';
import { t } from '../../../../../shared/i18n';
import type { Address } from '../../routefi/types';
import { createInternalPublicClient } from './internal-public-client';

const openFourTransferProbeAbi = [
  {
    inputs: [
      { internalType: 'address', name: 'to', type: 'address' },
      { internalType: 'uint256', name: 'amount', type: 'uint256' },
    ],
    name: 'transfer',
    outputs: [{ internalType: 'bool', name: '', type: 'bool' }],
    stateMutability: 'nonpayable',
    type: 'function',
  },
] as const;

/**
 * OpenFour 买入最终由池子的 Vault 调用主代币 transfer。Helper 报价不会执行这一步，
 * 因此用 eth_call 从真实 Vault 做 1 个最小单位的只读探针，提前拦截不可转出的异常池。
 */
export async function assertOpenFourBuyTransferable(input: {
  chainId: number;
  token: Address;
  tokenSymbol: string;
  vault: Address;
  recipient: Address;
}): Promise<void> {
  try {
    const response = await createInternalPublicClient(input.chainId).call({
      account: input.vault,
      to: input.token,
      data: encodeFunctionData({
        abi: openFourTransferProbeAbi,
        functionName: 'transfer',
        args: [input.recipient, 1n],
      }),
    });
    if (response.data && response.data !== '0x') {
      const transferred = decodeFunctionResult({
        abi: openFourTransferProbeAbi,
        functionName: 'transfer',
        data: response.data,
      });
      if (!transferred) throw new Error('OPENFOUR_TOKEN_TRANSFER_RETURNED_FALSE');
    }
  } catch {
    throw new Error(t('This {{symbol}} is currently unavailable for trading.', {
      symbol: input.tokenSymbol,
    }));
  }
}
