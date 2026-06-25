import { createPublicClient, decodeFunctionResult, encodeFunctionData, erc20Abi, formatUnits, http } from 'viem';
import { getChain, toViemChain, ZERO_ADDRESS } from '../config/chains';
import { createPublicReadClient } from '../rpc/public-read-client';
import { queueReadMulticall } from '../rpc/read-multicall';
import type { Token } from '../routefi/types';
import { tokenKey } from '../tokens/token-selector-model';

export interface TokenBalanceInfo {
  raw: bigint;
  formatted: string;
}

const MULTICALL_BALANCE_CHUNK_SIZE = 40;
const MULTICALL3_GET_ETH_BALANCE_ABI = [
  {
    type: 'function',
    name: 'getEthBalance',
    stateMutability: 'view',
    inputs: [{ name: 'addr', type: 'address' }],
    outputs: [{ name: 'balance', type: 'uint256' }],
  },
] as const;

function createBalanceClient(chainId: number, rpcUrl?: string) {
  const chain = getChain(chainId);
  return {
    chain,
    client: rpcUrl
      ? createPublicClient({
          chain: toViemChain(chain),
          transport: http(rpcUrl),
        })
      : createPublicReadClient(chainId),
  };
}

function chunkTokens(tokens: Token[], size: number): Token[][] {
  const chunks: Token[][] = [];
  for (let index = 0; index < tokens.length; index += size) {
    chunks.push(tokens.slice(index, index + size));
  }
  return chunks;
}

export async function readTokenBalance(
  owner: `0x${string}`,
  token: Token,
  rpcUrl?: string,
): Promise<string> {
  const balance = await readTokenBalanceRaw(owner, token, rpcUrl);
  return formatUnits(balance, token.decimals);
}

async function readTokenBalanceRaw(
  owner: `0x${string}`,
  token: Token,
  rpcUrl?: string,
): Promise<bigint> {
  const { client } = createBalanceClient(token.chainId, rpcUrl);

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
): Promise<TokenBalanceInfo> {
  const raw = await readTokenBalanceRaw(owner, token, rpcUrl);
  return { raw, formatted: formatUnits(raw, token.decimals) };
}

export async function readTokenBalancesInfoMulticall(
  owner: `0x${string}`,
  tokens: Token[],
  rpcUrl?: string,
): Promise<Record<string, TokenBalanceInfo>> {
  const result: Record<string, TokenBalanceInfo> = {};
  const groups = new Map<number, Token[]>();

  for (const token of tokens) {
    groups.set(token.chainId, [...(groups.get(token.chainId) ?? []), token]);
  }

  for (const [chainId, groupTokens] of groups) {
    const { chain, client } = createBalanceClient(chainId, rpcUrl);
    const nativeTokens = groupTokens.filter((token) => token.address.toLowerCase() === ZERO_ADDRESS);
    const erc20Tokens = groupTokens.filter((token) => token.address.toLowerCase() !== ZERO_ADDRESS);

    await Promise.all(
      nativeTokens.map(async (token) => {
        const raw = await client.getBalance({ address: owner });
        result[tokenKey(token)] = { raw, formatted: formatUnits(raw, token.decimals) };
      }),
    );

    if (!erc20Tokens.length) continue;
    if (!chain.multicall3Address) throw new Error(`Multicall is not configured for chain ${chainId}`);

    for (const chunk of chunkTokens(erc20Tokens, MULTICALL_BALANCE_CHUNK_SIZE)) {
      // ERC20 余额用 multicall 聚合读取，避免选择代币弹层打开时产生大量单独 eth_call。
      const balances = await client.multicall({
        contracts: chunk.map((token) => ({
          address: token.address,
          abi: erc20Abi,
          functionName: 'balanceOf',
          args: [owner],
        })),
        multicallAddress: chain.multicall3Address,
        allowFailure: true,
      });

      balances.forEach((entry, index) => {
        const token = chunk[index];
        const raw = entry.status === 'success' ? (entry.result as bigint) : 0n;
        result[tokenKey(token)] = { raw, formatted: formatUnits(raw, token.decimals) };
      });
    }
  }

  return result;
}

export async function readTokenBalancesInfoQueuedMulticall(
  owner: `0x${string}`,
  tokens: Token[],
): Promise<Record<string, TokenBalanceInfo>> {
  const result: Record<string, TokenBalanceInfo> = {};
  const uniqueTokens = Array.from(new Map(tokens.map((token) => [tokenKey(token), token])).values());

  await Promise.all(
    uniqueTokens.map(async (token) => {
      const isNative = token.address.toLowerCase() === ZERO_ADDRESS;
      const chain = getChain(token.chainId);
      const target = isNative ? chain.multicall3Address : token.address;
      if (!target) throw new Error(`Multicall3 is not configured for chain ${token.chainId}`);
      const callData = isNative
        ? encodeFunctionData({
            abi: MULTICALL3_GET_ETH_BALANCE_ABI,
            functionName: 'getEthBalance',
            args: [owner],
          })
        : encodeFunctionData({
            abi: erc20Abi,
            functionName: 'balanceOf',
            args: [owner],
          });

      // Swap 高频路径使用统一读队列，方便与同一 refresh tick 的 quote、price、allowance 合并。
      const response = await queueReadMulticall({
        chainId: token.chainId,
        target,
        callData,
        allowFailure: true,
      });
      let raw = 0n;
      if (response.success && isNative) {
        raw = decodeFunctionResult({
          abi: MULTICALL3_GET_ETH_BALANCE_ABI,
          functionName: 'getEthBalance',
          data: response.returnData,
        }) as bigint;
      } else if (response.success) {
        raw = decodeFunctionResult({
          abi: erc20Abi,
          functionName: 'balanceOf',
          data: response.returnData,
        }) as bigint;
      }
      result[tokenKey(token)] = { raw, formatted: formatUnits(raw, token.decimals) };
    }),
  );

  return result;
}
