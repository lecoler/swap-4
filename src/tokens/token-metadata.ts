import { createPublicClient, erc20Abi, http, isAddress } from 'viem';
import { getChain, toViemChain, ZERO_ADDRESS } from '../config/chains';
import type { Token } from '../routefi/types';

export async function resolveTokenMetadata(chainId: number, address: string): Promise<Token> {
  if (!isAddress(address) || address.toLowerCase() === ZERO_ADDRESS) {
    throw new Error('请输入有效的 ERC-20 合约地址。');
  }

  const chain = getChain(chainId);
  const client = createPublicClient({
    chain: toViemChain(chain),
    transport: http(chain.rpcUrls[0]),
  });

  const [name, symbol, decimals] = await Promise.all([
    client.readContract({ address, abi: erc20Abi, functionName: 'name' }),
    client.readContract({ address, abi: erc20Abi, functionName: 'symbol' }),
    client.readContract({ address, abi: erc20Abi, functionName: 'decimals' }),
  ]);

  return {
    chainId,
    address,
    name: String(name),
    symbol: String(symbol),
    decimals: Number(decimals),
    imported: true,
  };
}
