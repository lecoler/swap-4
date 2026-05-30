import { createPublicClient, erc20Abi, formatUnits, http } from 'viem';
import { getChain, toViemChain, ZERO_ADDRESS } from '../config/chains';
import type { Token } from '../routefi/types';

export async function readTokenBalance(
  owner: `0x${string}`,
  token: Token,
  rpcUrl?: string,
): Promise<string> {
  const chain = getChain(token.chainId);
  const client = createPublicClient({
    chain: toViemChain(chain),
    transport: http(rpcUrl ?? chain.rpcUrls[0]),
  });

  if (token.address.toLowerCase() === ZERO_ADDRESS) {
    const balance = await client.getBalance({ address: owner });
    return formatUnits(balance, token.decimals);
  }

  const balance = await client.readContract({
    address: token.address,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [owner],
  });

  return formatUnits(balance, token.decimals);
}
