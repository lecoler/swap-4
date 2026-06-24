import { handlerAbi } from './handler-abi';
import { createHandlerPublicClient } from './handler-client';
import { getHandlerAddress, isHandlerSupportedChain } from './handler-config';
import type { HandlerPoolKind, HandlerPriceKind } from './handler-types';
import { HandlerPriceKind as PriceKind } from './handler-types';
import { ZERO_ADDRESS } from '../config/chains';

const CACHE_TTL_MS = 30_000;

type HandlerPoolClient = {
  readContract(input: {
    address: `0x${string}`;
    abi: typeof handlerAbi;
    functionName: 'detectTokenPoolTypes';
    args: readonly [readonly `0x${string}`[]];
  }): Promise<readonly bigint[]>;
};

const poolTypeCache = new Map<string, { expiresAt: number; value: HandlerPoolKind }>();
const inFlightPoolTypes = new Map<string, Promise<Record<string, HandlerPoolKind>>>();

function cacheKey(chainId: number, address: string): string {
  return `${chainId}:${address.toLowerCase()}`;
}

function normalizeAddress(address: string | undefined): `0x${string}` | undefined {
  if (!address?.startsWith('0x') || address.length !== 42) return undefined;
  return address.toLowerCase() as `0x${string}`;
}

function uniqueSortedAddresses(addresses: readonly `0x${string}`[]): `0x${string}`[] {
  return Array.from(new Set(addresses.map((address) => address.toLowerCase() as `0x${string}`))).sort();
}

export function handlerPoolKindFromValue(value: bigint | number): HandlerPoolKind {
  const numeric = Number(value);
  if (numeric === 0) return 'routefi';
  if (numeric === 1) return 'fourmeme';
  if (numeric === 2) return 'openfour';
  if (numeric === 3) return 'flap';
  return 'unknown';
}

export function handlerPriceKindFromPoolKind(kind: HandlerPoolKind): HandlerPriceKind {
  if (kind === 'fourmeme') return PriceKind.FourMeme;
  if (kind === 'openfour') return PriceKind.OpenFour;
  if (kind === 'flap') return PriceKind.Flap;
  return PriceKind.RouteFi;
}

export function clearHandlerPoolTypeCache(): void {
  poolTypeCache.clear();
  inFlightPoolTypes.clear();
}

export async function detectHandlerPoolTypes(input: {
  chainId: number;
  tokens: readonly string[];
  client?: HandlerPoolClient;
}): Promise<Record<string, HandlerPoolKind>> {
  const output: Record<string, HandlerPoolKind> = {};
  if (!isHandlerSupportedChain(input.chainId)) return output;

  const now = Date.now();
  const normalized = uniqueSortedAddresses(
    input.tokens.map(normalizeAddress).filter((address): address is `0x${string}` => Boolean(address)),
  );
  const missing: `0x${string}`[] = [];
  for (const address of normalized) {
    if (address.toLowerCase() === ZERO_ADDRESS) {
      output[address] = 'routefi';
      continue;
    }
    const cached = poolTypeCache.get(cacheKey(input.chainId, address));
    if (cached && cached.expiresAt > now) {
      output[address] = cached.value;
      continue;
    }
    missing.push(address);
  }
  if (!missing.length) return output;

  const requestKey = `${input.chainId}:${missing.join(',')}`;
  const existing = inFlightPoolTypes.get(requestKey);
  if (existing) return { ...output, ...(await existing) };

  const request = loadHandlerPoolTypes(input.chainId, missing, input.client);
  inFlightPoolTypes.set(requestKey, request);
  request.then(
    () => inFlightPoolTypes.delete(requestKey),
    () => inFlightPoolTypes.delete(requestKey),
  );
  return { ...output, ...(await request) };
}

async function loadHandlerPoolTypes(
  chainId: number,
  addresses: readonly `0x${string}`[],
  injectedClient?: HandlerPoolClient,
): Promise<Record<string, HandlerPoolKind>> {
  const handlerAddress = getHandlerAddress(chainId);
  if (!handlerAddress || !addresses.length) return {};
  const client = injectedClient ?? createHandlerPublicClient(chainId);

  // Handler 合约自身支持 address[] 批量检测，这里一次传入本轮缺失 token。
  const values = await client.readContract({
    address: handlerAddress,
    abi: handlerAbi,
    functionName: 'detectTokenPoolTypes',
    args: [addresses],
  }) as readonly bigint[];

  const output: Record<string, HandlerPoolKind> = {};
  addresses.forEach((address, index) => {
    const kind = handlerPoolKindFromValue(values[index] ?? -1n);
    output[address.toLowerCase()] = kind;
    poolTypeCache.set(cacheKey(chainId, address), { value: kind, expiresAt: Date.now() + CACHE_TTL_MS });
  });
  return output;
}
