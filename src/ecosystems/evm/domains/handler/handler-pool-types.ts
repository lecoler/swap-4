import { decodeFunctionResult, encodeFunctionData, type Hex } from 'viem';
import type { AggregateReadItem } from '../rpc/aggregate-read-plan';
import { ZERO_ADDRESS } from '../../config/chains';
import { handlerDetectAbi } from './handler-detect-abi';
import { createHandlerPublicClient } from './handler-client';
import { getHandlerAddress, handlerSupportsPoolDetection } from './handler-config';
import type { HandlerPoolKind, HandlerPriceKind } from './handler-types';
import { HandlerPriceKind as PriceKind } from './handler-types';
import {
  buildBscUnifiedPoolClassificationReadItem,
  classifyBscUnifiedTokens,
} from '../unified/chains/bsc/helper-client';
import { isUnifiedSwapRuntime } from '../unified/core/chain-engine';

type HandlerPoolClient = {
  readContract(input: {
    address: `0x${string}`;
    abi: typeof handlerDetectAbi;
    functionName: 'detectTokenPoolTypes';
    args: readonly [readonly `0x${string}`[]];
  }): Promise<readonly bigint[]>;
};

const inFlightPoolTypes = new Map<string, Promise<Record<string, HandlerPoolKind>>>();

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
  if (numeric === 4) return 'cheese';
  return 'unknown';
}

function mapPoolKinds(
  addresses: readonly `0x${string}`[],
  values: readonly (bigint | number)[],
): Record<string, HandlerPoolKind> {
  const output: Record<string, HandlerPoolKind> = {};
  addresses.forEach((address, index) => {
    output[address.toLowerCase()] = handlerPoolKindFromValue(values[index] ?? -1n);
  });
  return output;
}

export function handlerPriceKindFromPoolKind(kind: HandlerPoolKind): HandlerPriceKind {
  if (kind === 'fourmeme') return PriceKind.FourMeme;
  if (kind === 'openfour') return PriceKind.OpenFour;
  if (kind === 'flap') return PriceKind.Flap;
  if (kind === 'cheese') return PriceKind.Cheese;
  return PriceKind.RouteFi;
}

export function clearHandlerPoolTypeCache(): void {
  inFlightPoolTypes.clear();
}

export function buildHandlerDetectPoolTypesReadItem(input: {
  chainId: number;
  tokens: readonly `0x${string}`[];
  id?: string;
  allowFailure?: boolean;
}): AggregateReadItem<Record<string, HandlerPoolKind>> | undefined {
  if (isUnifiedSwapRuntime(input.chainId)) {
    return buildBscUnifiedPoolClassificationReadItem(input);
  }
  const handlerAddress = getHandlerAddress(input.chainId);
  if (!handlerAddress || !handlerSupportsPoolDetection(input.chainId) || !input.tokens.length) return undefined;
  const tokens = uniqueSortedAddresses(input.tokens);
  return {
    id: input.id ?? 'handler.detectTokenPoolTypes',
    target: handlerAddress,
    allowFailure: input.allowFailure ?? true,
    callData: encodeFunctionData({
      abi: handlerDetectAbi,
      functionName: 'detectTokenPoolTypes',
      args: [tokens],
    }),
    decode: (returnData: Hex) => {
      const decoded = decodeFunctionResult({
        abi: handlerDetectAbi,
        functionName: 'detectTokenPoolTypes',
        data: returnData,
      }) as readonly bigint[];
      return mapPoolKinds(tokens, decoded);
    },
  };
}

export async function detectHandlerPoolTypes(input: {
  chainId: number;
  tokens: readonly string[];
  client?: HandlerPoolClient;
}): Promise<Record<string, HandlerPoolKind>> {
  const output: Record<string, HandlerPoolKind> = {};
  if (!handlerSupportsPoolDetection(input.chainId)) return output;

  const normalized = uniqueSortedAddresses(
    input.tokens.map(normalizeAddress).filter((address): address is `0x${string}` => Boolean(address)),
  );
  const missing: `0x${string}`[] = [];
  for (const address of normalized) {
    if (address.toLowerCase() === ZERO_ADDRESS) {
      output[address] = 'routefi';
      continue;
    }
    // 池子类型只由选币总事件触发；这里不保留 TTL 缓存，避免选币变化后复用过期判断。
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
  if (isUnifiedSwapRuntime(chainId)) return classifyBscUnifiedTokens(addresses);
  const handlerAddress = getHandlerAddress(chainId);
  if (!handlerAddress || !addresses.length) return {};
  const client = injectedClient ?? createHandlerPublicClient(chainId);

  // Handler 合约自身支持 address[] 批量检测，这里一次传入本轮缺失 token。
  const values = await client.readContract({
    address: handlerAddress,
    abi: handlerDetectAbi,
    functionName: 'detectTokenPoolTypes',
    args: [addresses],
  }) as readonly bigint[];

  return mapPoolKinds(addresses, values);
}
