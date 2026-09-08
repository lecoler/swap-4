import { erc20Abi, formatUnits } from 'viem';
import { getChain, ZERO_ADDRESS } from '../../config/chains';
import { createPublicReadClient } from '../rpc/public-read-client';
import { queueReadMulticall } from '../rpc/read-multicall';
import type { Token } from '../trading/types';
import { tokenKey } from '../tokens/token-selector-model';
import { buildTokenBalanceReadItems } from './balance-read-items';
import { setCachedBalance } from './balance-readiness';

export interface TokenBalanceInfo {
  raw: bigint;
  formatted: string;
}

// 选币弹层首屏需要尽快返回常用/热门资产。部分 BSC 公共节点会对较大的
// aggregate3 payload 降速或丢弃，16 项既覆盖热门集合又能保持稳定的 RPC 响应。
const MULTICALL_BALANCE_CHUNK_SIZE = 16;

function createBalanceClient(chainId: number) {
  const chain = getChain(chainId);
  return {
    chain,
    client: createPublicReadClient(chainId),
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
): Promise<string> {
  const balance = await readTokenBalanceRaw(owner, token);
  return formatUnits(balance, token.decimals);
}

async function readTokenBalanceRaw(
  owner: `0x${string}`,
  token: Token,
): Promise<bigint> {
  const { client } = createBalanceClient(token.chainId);

  const raw = token.address.toLowerCase() === ZERO_ADDRESS
    ? await client.getBalance({ address: owner })
    : await client.readContract({
        address: token.address,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [owner],
      });
  setCachedBalance({ chainId: token.chainId, owner, token: token.address, balance: raw });
  return raw;
}

export async function readTokenBalanceInfo(
  owner: `0x${string}`,
  token: Token,
): Promise<TokenBalanceInfo> {
  const raw = await readTokenBalanceRaw(owner, token);
  return { raw, formatted: formatUnits(raw, token.decimals) };
}

export async function readTokenBalancesInfoMulticall(
  owner: `0x${string}`,
  tokens: Token[],
): Promise<Record<string, TokenBalanceInfo>> {
  const result: Record<string, TokenBalanceInfo> = {};
  const groups = new Map<number, Token[]>();

  for (const token of tokens) {
    groups.set(token.chainId, [...(groups.get(token.chainId) ?? []), token]);
  }

  for (const [chainId, groupTokens] of groups) {
    const { chain, client } = createBalanceClient(chainId);
    const nativeTokens = groupTokens.filter((token) => token.address.toLowerCase() === ZERO_ADDRESS);
    const erc20Tokens = groupTokens.filter((token) => token.address.toLowerCase() !== ZERO_ADDRESS);

    await Promise.all(
      nativeTokens.map(async (token) => {
        try {
          const raw = await client.getBalance({ address: owner });
          result[tokenKey(token)] = { raw, formatted: formatUnits(raw, token.decimals) };
          setCachedBalance({ chainId: token.chainId, owner, token: token.address, balance: raw });
        } catch {
          // 单项读取失败保持缺失，由上层回退读取或标记失败，不能伪装成 0 余额。
        }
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
        if (entry.status !== 'success') return;
        const raw = entry.result as bigint;
        result[tokenKey(token)] = { raw, formatted: formatUnits(raw, token.decimals) };
        setCachedBalance({ chainId: token.chainId, owner, token: token.address, balance: raw });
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
  const items = buildTokenBalanceReadItems({ owner, tokens });

  await Promise.allSettled(
    items.map(async (item) => {
      // Swap 高频路径使用统一读队列，方便与同一 refresh tick 的 quote、price、allowance 合并。
      const response = await queueReadMulticall({
        chainId: item.token.chainId,
        target: item.target,
        callData: item.callData,
        allowFailure: item.allowFailure,
      });
      const decoded = response.success ? item.decode(response.returnData) : undefined;
      if (decoded) {
        result[item.key] = decoded.balance;
        setCachedBalance({
          chainId: item.token.chainId,
          owner,
          token: item.token.address,
          balance: decoded.balance.raw,
        });
      }
    }),
  );

  // 保留全部失败时的直连/单币降级；部分成功仍返回，失败项保持未知。
  if (items.length > 0 && Object.keys(result).length === 0) {
    throw new Error('Unable to read token balances');
  }
  return result;
}
