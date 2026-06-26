import { decodeFunctionResult, encodeFunctionData, erc20Abi, formatUnits } from 'viem';
import { getChain, ZERO_ADDRESS } from '../../config/chains';
import type { AggregateReadItem } from '../rpc/aggregate-read-plan';
import type { Token } from '../routefi/types';
import { tokenKey } from '../tokens/token-selector-model';
import type { TokenBalanceInfo } from './balances';

export interface TokenBalanceAggregateValue {
  key: string;
  token: Token;
  balance: TokenBalanceInfo;
}

export interface TokenBalanceReadItem extends AggregateReadItem<TokenBalanceAggregateValue> {
  key: string;
  token: Token;
}

const MULTICALL3_GET_ETH_BALANCE_ABI = [
  {
    type: 'function',
    name: 'getEthBalance',
    stateMutability: 'view',
    inputs: [{ name: 'addr', type: 'address' }],
    outputs: [{ name: 'balance', type: 'uint256' }],
  },
] as const;

function uniqueTokens(tokens: readonly Token[]): Token[] {
  return Array.from(new Map(tokens.map((token) => [tokenKey(token), token])).values());
}

export function zeroTokenBalance(token: Token): TokenBalanceInfo {
  return { raw: 0n, formatted: formatUnits(0n, token.decimals) };
}

export function buildTokenBalanceReadItem(input: {
  owner: `0x${string}`;
  token: Token;
}): TokenBalanceReadItem {
  const token = input.token;
  const isNative = token.address.toLowerCase() === ZERO_ADDRESS;
  const chain = getChain(token.chainId);
  const target = isNative ? chain.multicall3Address : token.address;
  if (!target) throw new Error(`Multicall3 is not configured for chain ${token.chainId}`);
  return {
    id: `balance.${tokenKey(token)}`,
    key: tokenKey(token),
    token,
    target,
    allowFailure: true,
    callData: isNative
      ? encodeFunctionData({
          abi: MULTICALL3_GET_ETH_BALANCE_ABI,
          functionName: 'getEthBalance',
          args: [input.owner],
        })
      : encodeFunctionData({
          abi: erc20Abi,
          functionName: 'balanceOf',
          args: [input.owner],
        }),
    decode: (returnData) => {
      const raw = isNative
        ? decodeFunctionResult({
            abi: MULTICALL3_GET_ETH_BALANCE_ABI,
            functionName: 'getEthBalance',
            data: returnData,
          }) as bigint
        : decodeFunctionResult({
            abi: erc20Abi,
            functionName: 'balanceOf',
            data: returnData,
          }) as bigint;
      return {
        key: tokenKey(token),
        token,
        balance: { raw, formatted: formatUnits(raw, token.decimals) },
      };
    },
  };
}

export function buildTokenBalanceReadItems(input: {
  owner?: `0x${string}`;
  tokens: readonly Token[];
}): TokenBalanceReadItem[] {
  if (!input.owner) return [];
  return uniqueTokens(input.tokens).map((token) => buildTokenBalanceReadItem({ owner: input.owner as `0x${string}`, token }));
}

export function collectTokenBalanceReadValues(values: Record<string, unknown>): Record<string, TokenBalanceInfo> {
  const output: Record<string, TokenBalanceInfo> = {};
  for (const value of Object.values(values)) {
    if (!value || typeof value !== 'object' || !('balance' in value) || !('key' in value)) continue;
    const entry = value as TokenBalanceAggregateValue;
    output[entry.key] = entry.balance;
  }
  return output;
}
