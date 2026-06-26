import { createPublicClient, http } from 'viem';
import { getChain, toViemChain } from '../../config/chains';
import { BSC_HANDLER_CHAIN_ID, isHandlerSupportedChain } from './handler-config';
import { createPublicReadClient } from '../rpc/public-read-client';

export function createHandlerPublicClient(chainId = BSC_HANDLER_CHAIN_ID, rpcUrl?: string) {
  if (!isHandlerSupportedChain(chainId)) {
    throw new Error(`Handler is not configured for chain ${chainId}`);
  }

  if (!rpcUrl) return createPublicReadClient(chainId);

  const chain = getChain(chainId);
  return createPublicClient({
    // 独立 view 读取允许 viem 自动合并到 Multicall3；Handler nonpayable 入口仍会显式走 client.call。
    batch: { multicall: true },
    chain: toViemChain(chain),
    transport: http(rpcUrl ?? chain.rpcUrls[0]),
  });
}
