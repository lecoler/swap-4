import { decodeFunctionResult, encodeFunctionData, erc20Abi, formatUnits, type Hex } from 'viem';
import { getChain, ZERO_ADDRESS } from '../config/chains';
import { handlerAbi } from '../handler/handler-abi';
import { getHandlerAddress, isHandlerSupportedChain } from '../handler/handler-config';
import { handlerPoolKindFromValue } from '../handler/handler-pool-types';
import type { HandlerPoolKind } from '../handler/handler-types';
import type { AggregateReadItem, AggregateReadPlan } from '../rpc/aggregate-read-plan';
import type { Token } from '../routefi/types';
import { isCommonToken } from '../tokens/common-tokens';
import { tokenKey } from '../tokens/token-selector-model';
import type { TokenBalanceInfo } from '../wallet/balances';
import type { TokenMetadataInfo } from '../wallet/token-metadata-reader';

const MULTICALL3_GET_ETH_BALANCE_ABI = [
  {
    type: 'function',
    name: 'getEthBalance',
    stateMutability: 'view',
    inputs: [{ name: 'addr', type: 'address' }],
    outputs: [{ name: 'balance', type: 'uint256' }],
  },
] as const;

export interface SelectionReadPlanBuildResult {
  plan: AggregateReadPlan;
  defaultPoolKinds: Record<string, HandlerPoolKind>;
  detectTokens: `0x${string}`[];
}

function normalizeAddress(address: string): `0x${string}` {
  return address.toLowerCase() as `0x${string}`;
}

function uniqueTokens(tokens: readonly Token[]): Token[] {
  return Array.from(new Map(tokens.map((token) => [tokenKey(token), token])).values());
}

function needsMetadata(token: Token): boolean {
  if (token.address.toLowerCase() === ZERO_ADDRESS) return false;
  return !token.name?.trim() || !token.symbol?.trim() || !Number.isFinite(token.decimals);
}

export function buildSelectionPoolKindInput(input: {
  chainId: number;
  tokens: readonly Token[];
}): { detectTokens: `0x${string}`[]; defaultPoolKinds: Record<string, HandlerPoolKind> } {
  const defaultPoolKinds: Record<string, HandlerPoolKind> = {};
  const detectTokens: `0x${string}`[] = [];
  const seen = new Set<string>();

  for (const token of uniqueTokens(input.tokens)) {
    const address = normalizeAddress(token.address);
    if (address === ZERO_ADDRESS || isCommonToken(token)) {
      defaultPoolKinds[address] = 'routefi';
      continue;
    }
    if (seen.has(address)) continue;
    seen.add(address);
    detectTokens.push(address);
  }

  return { detectTokens, defaultPoolKinds };
}

export function buildHandlerDetectPoolTypesItem(input: {
  chainId: number;
  tokens: readonly `0x${string}`[];
  allowFailure?: boolean;
}): AggregateReadItem<Record<string, HandlerPoolKind>> | undefined {
  const handler = getHandlerAddress(input.chainId);
  if (!handler || !isHandlerSupportedChain(input.chainId) || !input.tokens.length) return undefined;
  const tokens = Array.from(new Set(input.tokens.map(normalizeAddress))).sort();
  return {
    id: 'handler.detectTokenPoolTypes',
    target: handler,
    allowFailure: input.allowFailure ?? true,
    callData: encodeFunctionData({
      abi: handlerAbi,
      functionName: 'detectTokenPoolTypes',
      args: [tokens],
    }),
    decode: (returnData) => {
      const decoded = decodeFunctionResult({
        abi: handlerAbi,
        functionName: 'detectTokenPoolTypes',
        data: returnData,
      }) as readonly bigint[];
      const output: Record<string, HandlerPoolKind> = {};
      tokens.forEach((token, index) => {
        output[token] = handlerPoolKindFromValue(decoded[index] ?? 0n);
      });
      return output;
    },
  };
}

export function buildSelectionBalanceItems(input: {
  owner?: `0x${string}`;
  tokens: readonly Token[];
}): AggregateReadItem<{ key: string; token: Token; balance: TokenBalanceInfo }>[] {
  const owner = input.owner;
  if (!owner) return [];
  return uniqueTokens(input.tokens).map((token) => {
    const isNative = token.address.toLowerCase() === ZERO_ADDRESS;
    const chain = getChain(token.chainId);
    const target = isNative ? chain.multicall3Address : token.address;
    if (!target) throw new Error(`Multicall3 is not configured for chain ${token.chainId}`);
    return {
      id: `balance.${tokenKey(token)}`,
      target,
      allowFailure: true,
      callData: isNative
        ? encodeFunctionData({
            abi: MULTICALL3_GET_ETH_BALANCE_ABI,
            functionName: 'getEthBalance',
            args: [owner],
          })
        : encodeFunctionData({
            abi: erc20Abi,
            functionName: 'balanceOf',
            args: [owner],
          }),
      decode: (returnData: Hex) => {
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
  });
}

export function buildMissingMetadataItems(input: {
  chainId: number;
  tokens: readonly Token[];
}): AggregateReadItem<{ address: `0x${string}`; field: 'name' | 'symbol' | 'decimals'; value: string | number }>[] {
  return uniqueTokens(input.tokens)
    .filter(needsMetadata)
    .flatMap((token) => {
      const address = normalizeAddress(token.address);
      return [
        {
          id: `metadata.${address}.name`,
          target: address,
          allowFailure: true,
          callData: encodeFunctionData({ abi: erc20Abi, functionName: 'name' }),
          decode: (returnData: Hex) => ({
            address,
            field: 'name' as const,
            value: decodeFunctionResult({ abi: erc20Abi, functionName: 'name', data: returnData }) as string,
          }),
        },
        {
          id: `metadata.${address}.symbol`,
          target: address,
          allowFailure: true,
          callData: encodeFunctionData({ abi: erc20Abi, functionName: 'symbol' }),
          decode: (returnData: Hex) => ({
            address,
            field: 'symbol' as const,
            value: decodeFunctionResult({ abi: erc20Abi, functionName: 'symbol', data: returnData }) as string,
          }),
        },
        {
          id: `metadata.${address}.decimals`,
          target: address,
          allowFailure: true,
          callData: encodeFunctionData({ abi: erc20Abi, functionName: 'decimals' }),
          decode: (returnData: Hex) => ({
            address,
            field: 'decimals' as const,
            value: Number(decodeFunctionResult({ abi: erc20Abi, functionName: 'decimals', data: returnData })),
          }),
        },
      ];
    });
}

export function collectSelectionBalances(values: Record<string, unknown>): Record<string, TokenBalanceInfo> {
  const output: Record<string, TokenBalanceInfo> = {};
  for (const value of Object.values(values)) {
    if (!value || typeof value !== 'object' || !('balance' in value) || !('key' in value)) continue;
    const entry = value as { key: string; balance: TokenBalanceInfo };
    output[entry.key] = entry.balance;
  }
  return output;
}

export function collectSelectionMetadata(values: Record<string, unknown>, chainId: number): Record<string, TokenMetadataInfo> {
  const output: Record<string, TokenMetadataInfo> = {};
  for (const value of Object.values(values)) {
    if (!value || typeof value !== 'object' || !('address' in value) || !('field' in value)) continue;
    const entry = value as { address: `0x${string}`; field: 'name' | 'symbol' | 'decimals'; value: string | number };
    output[entry.address] = output[entry.address] ?? {
      chainId,
      address: entry.address,
      symbol: '',
    };
    if (entry.field === 'name' && typeof entry.value === 'string') output[entry.address].name = entry.value;
    if (entry.field === 'symbol' && typeof entry.value === 'string') output[entry.address].symbol = entry.value;
    if (entry.field === 'decimals' && typeof entry.value === 'number') output[entry.address].decimals = entry.value;
  }
  for (const [address, metadata] of Object.entries(output)) {
    if (!metadata.symbol) delete output[address];
  }
  return output;
}

export function buildSelectionReadPlan(input: {
  chainId: number;
  owner?: `0x${string}`;
  tokens: readonly Token[];
  skipHandlerDetect?: boolean;
}): SelectionReadPlanBuildResult {
  const poolInput = buildSelectionPoolKindInput({ chainId: input.chainId, tokens: input.tokens });
  const items: AggregateReadItem<unknown>[] = [];
  const detectItem = input.skipHandlerDetect
    ? undefined
    : buildHandlerDetectPoolTypesItem({ chainId: input.chainId, tokens: poolInput.detectTokens, allowFailure: true });
  if (detectItem) items.push(detectItem);
  items.push(...buildSelectionBalanceItems({ owner: input.owner, tokens: input.tokens }));
  items.push(...buildMissingMetadataItems({ chainId: input.chainId, tokens: input.tokens }));
  return {
    plan: { items },
    defaultPoolKinds: poolInput.defaultPoolKinds,
    detectTokens: poolInput.detectTokens,
  };
}
