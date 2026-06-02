import { createPublicClient, erc20Abi, formatUnits, http } from 'viem';
import { getChain, toViemChain, ZERO_ADDRESS } from '../config/chains';
import type { Token } from '../routefi/types';

export async function readTokenBalance(
  owner: `0x${string}`,
  token: Token,
  rpcUrl?: string,
): Promise<string> {
  const balance = await readTokenBalanceRaw(owner, token, rpcUrl);
  return formatUnits(balance, token.decimals);
}

export async function readTokenBalanceRaw(
  owner: `0x${string}`,
  token: Token,
  rpcUrl?: string,
): Promise<bigint> {
  const chain = getChain(token.chainId);
  const client = createPublicClient({
    chain: toViemChain(chain),
    transport: http(rpcUrl ?? chain.rpcUrls[0]),
  });

  if (token.address.toLowerCase() === ZERO_ADDRESS) {
    return client.getBalance({ address: owner });
  }

  return client.readContract({
    address: token.address,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [owner],
  });
}

export async function readTokenBalanceInfo(
  owner: `0x${string}`,
  token: Token,
  rpcUrl?: string,
): Promise<{ raw: bigint; formatted: string }> {
  const raw = await readTokenBalanceRaw(owner, token, rpcUrl);
  return { raw, formatted: formatUnits(raw, token.decimals) };
}
