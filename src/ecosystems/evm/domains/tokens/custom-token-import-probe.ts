import { decodeFunctionResult, encodeFunctionData, erc20Abi, formatUnits, type Hex } from 'viem';
import { t } from '../../../../shared/i18n';
import { ZERO_ADDRESS } from '../../config/chains';
import { buildHandlerDetectPoolTypesReadItem } from '../handler/handler-pool-types';
import type { HandlerPoolKind } from '../handler/handler-types';
import { executeAggregateReadPlan, type AggregateReadItem } from '../rpc/aggregate-read-plan';
import type { Address, Token } from '../routefi/types';
import {
  getCachedTokenMetadata,
  setCachedTokenMetadata,
  type CachedTokenMetadata,
} from './token-metadata-cache';
import type { ResolveTokenMetadataOptions } from './token-metadata';
import { isHexAddress } from './address-format';
import {
  buildMissingTokenMetadataReadItems,
  collectTokenMetadataReadValues,
} from '../wallet/token-metadata-reader';
import {
  getTokenBalanceSnapshot,
  setCachedTokenBalance,
  setCachedTokenBalanceFailure,
  type TokenBalanceInfo,
} from '../wallet/token-balances';

const IMPORT_POOL_KIND_FRESH_MS = 5_000;
const IMPORT_POOL_KIND_MAX_ENTRIES = 128;
const IMPORT_BALANCE_ITEM_ID = 'import.balance';
const IMPORT_POOL_KIND_ITEM_ID = 'import.handlerPoolKind';

interface RawImportBalanceValue {
  raw: bigint;
}

interface ImportPoolKindSnapshot {
  kind: HandlerPoolKind;
  probedAt: number;
}

export interface CustomTokenImportProbeResult {
  token: Token;
  balance?: TokenBalanceInfo;
  poolKind?: HandlerPoolKind;
  probedAt: number;
}

export interface CustomTokenImportProbeOptions extends ResolveTokenMetadataOptions {
  owner?: Address;
  execute?: typeof executeAggregateReadPlan;
}

const importPoolKindSnapshots = new Map<string, ImportPoolKindSnapshot>();

function normalizeAddress(address: string): Address {
  return address.toLowerCase() as Address;
}

function poolKindKey(chainId: number, address: string): string {
  return `${chainId}:${address.toLowerCase()}`;
}

function metadataToToken(metadata: CachedTokenMetadata): Token {
  return {
    chainId: metadata.chainId,
    address: normalizeAddress(metadata.address),
    symbol: metadata.symbol,
    name: metadata.name,
    decimals: metadata.decimals ?? 18,
    logoUrl: metadata.logoUrl,
  };
}

function findKnownToken(chainId: number, address: Address, knownTokens: readonly Token[] | undefined): Token | undefined {
  return knownTokens?.find(
    (token) => token.chainId === chainId && token.address.toLowerCase() === address,
  );
}

function buildRawBalanceReadItem(owner: Address, address: Address): AggregateReadItem<RawImportBalanceValue> {
  return {
    id: IMPORT_BALANCE_ITEM_ID,
    target: address,
    allowFailure: true,
    callData: encodeFunctionData({
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [owner],
    }),
    decode: (returnData: Hex) => ({
      raw: decodeFunctionResult({
        abi: erc20Abi,
        functionName: 'balanceOf',
        data: returnData,
      }) as bigint,
    }),
  };
}

function rememberPoolKind(chainId: number, address: Address, kind: HandlerPoolKind | undefined, probedAt: number): void {
  if (!kind || kind === 'unknown') return;
  for (const [key, snapshot] of importPoolKindSnapshots) {
    if (probedAt - snapshot.probedAt > IMPORT_POOL_KIND_FRESH_MS) importPoolKindSnapshots.delete(key);
  }
  importPoolKindSnapshots.set(poolKindKey(chainId, address), { kind, probedAt });
  while (importPoolKindSnapshots.size > IMPORT_POOL_KIND_MAX_ENTRIES) {
    const oldestKey = importPoolKindSnapshots.keys().next().value as string | undefined;
    if (!oldestKey) break;
    importPoolKindSnapshots.delete(oldestKey);
  }
}

export function consumeCustomTokenImportPoolKind(
  chainId: number,
  address: Address,
  now = Date.now(),
): HandlerPoolKind | undefined {
  const key = poolKindKey(chainId, address);
  const snapshot = importPoolKindSnapshots.get(key);
  importPoolKindSnapshots.delete(key);
  if (!snapshot || now - snapshot.probedAt > IMPORT_POOL_KIND_FRESH_MS) return undefined;
  return snapshot.kind;
}

export function clearCustomTokenImportProbeCache(): void {
  importPoolKindSnapshots.clear();
}

export async function probeCustomTokenImport(
  chainId: number,
  addressInput: string,
  options: CustomTokenImportProbeOptions = {},
): Promise<CustomTokenImportProbeResult> {
  if (!isHexAddress(addressInput) || addressInput.toLowerCase() === ZERO_ADDRESS) {
    throw new Error(t('Enter a valid ERC-20 contract address.'));
  }

  const address = normalizeAddress(addressInput);
  const probedAt = options.now ?? Date.now();
  const knownToken = findKnownToken(chainId, address, options.knownTokens);
  const cachedMetadata = knownToken
    ? undefined
    : getCachedTokenMetadata(chainId, address, probedAt, options.storage);
  let token = knownToken ?? (cachedMetadata ? metadataToToken(cachedMetadata) : undefined);
  const items: AggregateReadItem<unknown>[] = [];

  if (!token) {
    items.push(...buildMissingTokenMetadataReadItems({
      chainId,
      tokens: [{ chainId, address }],
    }));
  }

  let cachedBalance: TokenBalanceInfo | undefined;
  if (options.owner && token) {
    const snapshot = getTokenBalanceSnapshot(options.owner, [token], probedAt);
    if (snapshot.states[`${chainId}:${address}`] === 'fresh') {
      cachedBalance = snapshot.balances[`${chainId}:${address}`];
    }
  }
  if (options.owner && !cachedBalance) items.push(buildRawBalanceReadItem(options.owner, address));

  const poolKindItem = buildHandlerDetectPoolTypesReadItem({
    chainId,
    tokens: [address],
    id: IMPORT_POOL_KIND_ITEM_ID,
    allowFailure: true,
  });
  if (poolKindItem) items.push(poolKindItem);

  const execute = options.execute ?? executeAggregateReadPlan;
  const result = await execute({
    chainId,
    source: 'custom-token-import-probe',
    plan: { items },
  });

  if (!token) {
    const metadata = collectTokenMetadataReadValues(result.values, chainId)[address];
    if (!metadata?.symbol) throw new Error(t('Token symbol could not be read.'));
    token = {
      chainId,
      address,
      symbol: metadata.symbol,
      name: metadata.name,
      decimals: metadata.decimals ?? 18,
    };
    setCachedTokenMetadata({
      chainId,
      address,
      symbol: token.symbol,
      name: token.name,
      decimals: token.decimals,
      updatedAt: probedAt,
    }, options.storage);
  }

  let balance = cachedBalance;
  if (options.owner && !balance) {
    const rawBalance = result.values[IMPORT_BALANCE_ITEM_ID] as RawImportBalanceValue | undefined;
    if (rawBalance) {
      balance = {
        raw: rawBalance.raw,
        formatted: formatUnits(rawBalance.raw, token.decimals),
      };
      setCachedTokenBalance(options.owner, token, balance, probedAt);
    } else {
      setCachedTokenBalanceFailure(options.owner, token, probedAt);
    }
  }

  const poolKinds = result.values[IMPORT_POOL_KIND_ITEM_ID] as Record<string, HandlerPoolKind> | undefined;
  const poolKind = poolKinds?.[address];
  rememberPoolKind(chainId, address, poolKind, probedAt);

  return { token, balance, poolKind, probedAt };
}
