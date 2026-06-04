import { createPublicClient, http } from 'viem';
import { getChain, toViemChain } from '../../config/chains';

export function createInternalPublicClient(chainId: number) {
  const chain = getChain(chainId);
  return createPublicClient({
    chain: toViemChain(chain),
    transport: http(chain.rpcUrls[0]),
  });
}
