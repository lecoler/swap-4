import { createPublicClient, erc20Abi, http } from 'viem';
import { getChain, toViemChain, ZERO_ADDRESS } from '../config/chains';
import { t } from '../i18n';
import type { Address } from '../routefi/types';

export interface TokenMetadataInfo {
  chainId: number;
  address: Address;
  symbol: string;
  name?: string;
  decimals?: number;
}

function createMetadataClient(chainId: number) {
  const chain = getChain(chainId);
  return {
    chain,
    client: createPublicClient({
      chain: toViemChain(chain),
      transport: http(chain.rpcUrls[0]),
    }),
  };
}

function normalizeString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function normalizeDecimals(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export async function readTokenMetadataInfo(chainId: number, address: Address): Promise<TokenMetadataInfo> {
  if (address.toLowerCase() === ZERO_ADDRESS) throw new Error(t('tokenSelector.nativeMetadataUnavailable'));
  const { client } = createMetadataClient(chainId);
  const [name, symbol, decimals] = await Promise.all([
    client.readContract({ address, abi: erc20Abi, functionName: 'name' }).catch(() => undefined),
    client.readContract({ address, abi: erc20Abi, functionName: 'symbol' }),
    client.readContract({ address, abi: erc20Abi, functionName: 'decimals' }).catch(() => undefined),
  ]);
  const tokenSymbol = normalizeString(symbol);
  if (!tokenSymbol) throw new Error(t('tokenSelector.tokenSymbolUnavailable'));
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
