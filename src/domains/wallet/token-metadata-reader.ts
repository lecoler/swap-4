import { decodeFunctionResult, encodeFunctionData, erc20Abi, type Hex } from 'viem';
import { getChain, ZERO_ADDRESS } from '../../config/chains';
import { t } from '../../shared/i18n';
import type { AggregateReadItem } from '../rpc/aggregate-read-plan';
import { createPublicReadClient } from '../rpc/public-read-client';
import type { Address } from '../routefi/types';

export interface TokenMetadataInfo {
  chainId: number;
  address: Address;
  symbol: string;
  name?: string;
  decimals?: number;
}

export interface TokenMetadataReadCandidate {
  chainId: number;
  address: Address;
  name?: string;
  symbol?: string;
  decimals?: number;
}

export interface TokenMetadataAggregateValue {
  address: Address;
  field: 'name' | 'symbol' | 'decimals';
  value: string | number;
}

function createMetadataClient(chainId: number) {
  const chain = getChain(chainId);
  return {
    chain,
    client: createPublicReadClient(chainId),
  };
}

function normalizeString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function normalizeDecimals(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function normalizeAddress(address: string): Address {
  return address.toLowerCase() as Address;
}

export function needsTokenMetadataRead(token: TokenMetadataReadCandidate): boolean {
  if (token.address.toLowerCase() === ZERO_ADDRESS) return false;
  return !token.name?.trim() || !token.symbol?.trim() || !Number.isFinite(token.decimals);
}

export function buildMissingTokenMetadataReadItems(input: {
  chainId: number;
  tokens: readonly TokenMetadataReadCandidate[];
}): AggregateReadItem<TokenMetadataAggregateValue>[] {
  const uniqueTokens = Array.from(new Map(input.tokens.map((token) => [normalizeAddress(token.address), token])).values());
  return uniqueTokens
    .filter(needsTokenMetadataRead)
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

export function collectTokenMetadataReadValues(
  values: Record<string, unknown>,
  chainId: number,
): Record<string, TokenMetadataInfo> {
  const output: Record<string, TokenMetadataInfo> = {};
  for (const value of Object.values(values)) {
    if (!value || typeof value !== 'object' || !('address' in value) || !('field' in value)) continue;
    const entry = value as TokenMetadataAggregateValue;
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

export async function readTokenMetadataInfo(chainId: number, address: Address): Promise<TokenMetadataInfo> {
  if (address.toLowerCase() === ZERO_ADDRESS) throw new Error(t('Native tokens do not need ERC20 metadata reads.'));
  const { client } = createMetadataClient(chainId);
  const [name, symbol, decimals] = await Promise.all([
    client.readContract({ address, abi: erc20Abi, functionName: 'name' }).catch(() => undefined),
    client.readContract({ address, abi: erc20Abi, functionName: 'symbol' }),
    client.readContract({ address, abi: erc20Abi, functionName: 'decimals' }).catch(() => undefined),
  ]);
  const tokenSymbol = normalizeString(symbol);
  if (!tokenSymbol) throw new Error(t('Token symbol could not be read.'));
  return {
    chainId,
    address: address.toLowerCase() as Address,
    symbol: tokenSymbol,
    name: normalizeString(name),
    decimals: normalizeDecimals(decimals),
  };
}

export async function readTokenMetadataInfoMulticall(
  chainId: number,
  addresses: Address[],
): Promise<Record<string, TokenMetadataInfo>> {
  const uniqueAddresses = Array.from(
    new Set(addresses.map((address) => address.toLowerCase()).filter((address) => address !== ZERO_ADDRESS)),
  ) as Address[];
  if (!uniqueAddresses.length) return {};

  const { chain, client } = createMetadataClient(chainId);
  if (!chain.multicall3Address) throw new Error(`Multicall is not configured for chain ${chainId}`);

  const contracts = uniqueAddresses.flatMap((address) => [
    { address, abi: erc20Abi, functionName: 'name' as const },
    { address, abi: erc20Abi, functionName: 'symbol' as const },
    { address, abi: erc20Abi, functionName: 'decimals' as const },
  ]);

  // 元数据字段失败时只丢弃失败字段；symbol 不可用才认为该 token 解析失败。
  const results = await client.multicall({
    contracts,
    multicallAddress: chain.multicall3Address,
    allowFailure: true,
  });

  const output: Record<string, TokenMetadataInfo> = {};
  uniqueAddresses.forEach((address, index) => {
    const offset = index * 3;
    const nameResult = results[offset];
    const symbolResult = results[offset + 1];
    const decimalsResult = results[offset + 2];
    const symbol = symbolResult?.status === 'success' ? normalizeString(symbolResult.result) : undefined;
    if (!symbol) return;
    output[address.toLowerCase()] = {
      chainId,
      address,
      symbol,
      name: nameResult?.status === 'success' ? normalizeString(nameResult.result) : undefined,
      decimals: decimalsResult?.status === 'success' ? normalizeDecimals(decimalsResult.result) : undefined,
    };
  });
  return output;
}
