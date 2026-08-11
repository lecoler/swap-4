import {
  exactKeys,
  record,
  string,
  timestamp,
} from './schema';
import type {
  StaticResourceEntry,
  StaticLocalizedText,
  StaticToken,
  StaticTokenV2Routing,
  StaticTokenRankingItemV1,
  StaticTokenRankingItemV2,
  TokenListPayload,
  TokenRankingPayload,
} from './types';

const TOKEN_IMAGE_PATTERN = /^\/data\/token-icons\/-?\d+\/[0-9a-f]{64}\.(?:png|jpg|jpeg|webp|svg)$/;
const EVM_ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;
const BASE58_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function isBase58PublicKey(value: string): boolean {
  if (!BASE58_PATTERN.test(value)) return false;
  const bytes = [0];
  for (const character of value) {
    let carry = BASE58_ALPHABET.indexOf(character);
    if (carry < 0) return false;
    for (let index = 0; index < bytes.length; index += 1) {
      carry += bytes[index]! * 58;
      bytes[index] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  for (let index = 0; index < value.length - 1 && value[index] === '1'; index += 1) bytes.push(0);
  return bytes.length === 32;
}

function parseEvmAddress(value: unknown, label: string): string {
  const address = string(value, label, 42, 42);
  if (!EVM_ADDRESS_PATTERN.test(address) || /^0x0{40}$/i.test(address)) {
    throw new Error(`${label} is invalid`);
  }
  return address;
}

function parseTokenV2Routing(value: unknown, tokenAddress: string): StaticTokenV2Routing {
  const input = record(value, 'token.v2Routing');
  exactKeys(input, ['routerAddress', 'additionalBaseAddresses'], 'token.v2Routing');
  const routerAddress = parseEvmAddress(input.routerAddress, 'token.v2Routing.routerAddress');
  if (!Array.isArray(input.additionalBaseAddresses)
    || input.additionalBaseAddresses.length < 1
    || input.additionalBaseAddresses.length > 8) {
    throw new Error('token.v2Routing.additionalBaseAddresses is invalid');
  }
  const additionalBaseAddresses = input.additionalBaseAddresses.map((address) => (
    parseEvmAddress(address, 'token.v2Routing.additionalBaseAddresses')
  ));
  const normalized = additionalBaseAddresses.map((address) => address.toLowerCase());
  if (new Set(normalized).size !== normalized.length
    || normalized.includes(tokenAddress.toLowerCase())) {
    throw new Error('token.v2Routing.additionalBaseAddresses is invalid');
  }
  return { routerAddress, additionalBaseAddresses };
}

function parseStaticToken(
  value: unknown,
  chainId: number,
): StaticToken {
  const input = record(value, 'token');
  const allowV2Routing = chainId > 0;
  exactKeys(
    input,
    ['address', 'symbol', 'name', 'decimals', 'logoUrl', 'visible', ...(allowV2Routing ? ['v2Routing'] : [])],
    'token',
  );
  const address = string(input.address, 'token.address', 1, 64);
  const symbol = string(input.symbol, 'token.symbol', 1, 24).trim();
  if (!symbol) throw new Error('token.symbol is invalid');
  if (chainId > 0 && (!EVM_ADDRESS_PATTERN.test(address) || /^0x0{40}$/i.test(address))) {
    throw new Error('token.address is invalid');
  }
  if (chainId === -1 && !isBase58PublicKey(address)) throw new Error('token.address is invalid');
  const maxDecimals = chainId === -1 ? 255 : 36;
  if (!Number.isInteger(input.decimals) || (input.decimals as number) < 0 || (input.decimals as number) > maxDecimals) {
    throw new Error('token.decimals is invalid');
  }
  if (typeof input.visible !== 'boolean') throw new Error('token.visible must be boolean');
  const name = input.name === undefined ? undefined : string(input.name, 'token.name', 1, 80).trim();
  const logoUrl = input.logoUrl === undefined ? undefined : string(input.logoUrl, 'token.logoUrl', 1, 300);
  if (logoUrl && (!TOKEN_IMAGE_PATTERN.test(logoUrl) || !logoUrl.startsWith(`/data/token-icons/${chainId}/`))) {
    throw new Error('token.logoUrl is invalid');
  }
  const v2Routing = input.v2Routing === undefined
    ? undefined
    : parseTokenV2Routing(input.v2Routing, address);
  return {
    address,
    symbol,
    ...(name ? { name } : {}),
    decimals: input.decimals as number,
    ...(logoUrl ? { logoUrl } : {}),
    visible: input.visible,
    ...(v2Routing ? { v2Routing } : {}),
  };
}

function parseRankingLinks(
  value: unknown,
  label: string,
  validate: (value: string) => boolean,
): string[] {
  if (!Array.isArray(value) || value.length > 10) throw new Error(`${label} is invalid`);
  const links = value.map((item) => string(item, label, 1, 2048).trim());
  if (links.some((item) => !item || !validate(item)) || new Set(links).size !== links.length) {
    throw new Error(`${label} is invalid`);
  }
  return links;
}

function isSafeHttpsUrl(value: string, allowedHosts?: ReadonlySet<string>): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && (!allowedHosts || allowedHosts.has(url.hostname));
  } catch {
    return false;
  }
}

const RANKING_ITEM_BASE_KEYS = [
  'address',
  'logoUrl',
  'symbol',
  'status',
  'visible',
  'isInternal',
  'twitterUrls',
  'telegramUrls',
  'qqGroups',
  'otherUrls',
] as const;

type ParsedRankingItemBase = Omit<StaticTokenRankingItemV1, 'description' | 'descriptionI18n'>;

function parseRankingItemBase(
  input: Record<string, unknown>,
  chainId: number,
): ParsedRankingItemBase {
  const address = string(input.address, 'rankingItem.address', 1, 64).trim();
  if (chainId > 0 && (!EVM_ADDRESS_PATTERN.test(address) || /^0x0{40}$/i.test(address))) {
    throw new Error('rankingItem.address is invalid');
  }
  if (chainId === -1 && !isBase58PublicKey(address)) throw new Error('rankingItem.address is invalid');
  const logoUrl = string(input.logoUrl, 'rankingItem.logoUrl', 1, 300);
  if (!TOKEN_IMAGE_PATTERN.test(logoUrl) || !logoUrl.startsWith(`/data/token-icons/${chainId}/`)) {
    throw new Error('rankingItem.logoUrl is invalid');
  }
  const symbol = string(input.symbol, 'rankingItem.symbol', 1, 24).trim();
  if (!symbol) throw new Error('rankingItem.symbol is invalid');
  if (!['pending_launch', 'launched', 'presale'].includes(String(input.status))) {
    throw new Error('rankingItem.status is invalid');
  }
  if (typeof input.visible !== 'boolean') throw new Error('rankingItem.visible must be boolean');
  if (input.isInternal !== undefined && typeof input.isInternal !== 'boolean') {
    throw new Error('rankingItem.isInternal must be boolean');
  }
  const twitterHosts = new Set(['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com']);
  const telegramHosts = new Set(['t.me', 'www.t.me', 'telegram.me', 'www.telegram.me']);
  const twitterUrls = input.twitterUrls === undefined
    ? undefined
    : parseRankingLinks(input.twitterUrls, 'rankingItem.twitterUrls', (link) => isSafeHttpsUrl(link, twitterHosts));
  const telegramUrls = input.telegramUrls === undefined
    ? undefined
    : parseRankingLinks(input.telegramUrls, 'rankingItem.telegramUrls', (link) => isSafeHttpsUrl(link, telegramHosts));
  const qqGroups = input.qqGroups === undefined
    ? undefined
    : parseRankingLinks(input.qqGroups, 'rankingItem.qqGroups', (group) => /^\d+$/.test(group));
  const otherUrls = input.otherUrls === undefined
    ? undefined
    : parseRankingLinks(input.otherUrls, 'rankingItem.otherUrls', (link) => isSafeHttpsUrl(link));
  return {
    address,
    logoUrl,
    symbol,
    status: input.status as StaticTokenRankingItemV1['status'],
    visible: input.visible,
    ...(input.isInternal === undefined ? {} : { isInternal: input.isInternal }),
    ...(twitterUrls === undefined ? {} : { twitterUrls }),
    ...(telegramUrls === undefined ? {} : { telegramUrls }),
    ...(qqGroups === undefined ? {} : { qqGroups }),
    ...(otherUrls === undefined ? {} : { otherUrls }),
  };
}

function parseLocalizedText(value: unknown): StaticLocalizedText | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return { ...(value as Record<string, unknown>) };
}

function parseRankingItemV1(value: unknown, chainId: number): StaticTokenRankingItemV1 {
  const input = record(value, 'rankingItem');
  exactKeys(input, [...RANKING_ITEM_BASE_KEYS, 'description'], 'rankingItem');
  const description = string(input.description, 'rankingItem.description', 1, 4000).trim();
  if (!description) throw new Error('rankingItem.description is invalid');
  return { ...parseRankingItemBase(input, chainId), description };
}

function parseRankingItemV2(value: unknown, chainId: number): StaticTokenRankingItemV2 {
  const input = record(value, 'rankingItem');
  exactKeys(input, [...RANKING_ITEM_BASE_KEYS, 'description', 'descriptionI18n'], 'rankingItem');
  const descriptionI18n = parseLocalizedText(input.descriptionI18n);
  return {
    ...parseRankingItemBase(input, chainId),
    ...(descriptionI18n === undefined ? {} : { descriptionI18n }),
  };
}

function assertUniqueRankingAddresses(
  items: ReadonlyArray<{ address: string }>,
  chainId: number,
): void {
  const seen = new Set<string>();
  for (const item of items) {
    const key = chainId > 0 ? item.address.toLowerCase() : item.address;
    if (seen.has(key)) throw new Error('tokenRanking contains duplicate addresses');
    seen.add(key);
  }
}

export function parseTokenListPayload(
  value: unknown,
  expected: { chainId: number; entry: StaticResourceEntry },
): TokenListPayload {
  const input = record(value, 'tokenList');
  exactKeys(input, ['schemaVersion', 'chainId', 'version', 'updatedAt', 'tokens'], 'tokenList');
  if (input.schemaVersion !== undefined
    && (!Number.isInteger(input.schemaVersion) || Number(input.schemaVersion) < 1)) {
    throw new Error('tokenList.schemaVersion must be a positive integer');
  }
  if (input.chainId !== expected.chainId) throw new Error('tokenList.chainId mismatch');
  const version = string(input.version, 'tokenList.version', 1, 40);
  if (version !== expected.entry.version) throw new Error('tokenList.version mismatch');
  if (!Array.isArray(input.tokens) || input.tokens.length > 5_000) throw new Error('tokenList.tokens is invalid');
  const seen = new Set<string>();
  const tokens = input.tokens.map((token) => parseStaticToken(token, expected.chainId));
  for (const token of tokens) {
    const key = expected.chainId > 0 ? token.address.toLowerCase() : token.address;
    if (seen.has(key)) throw new Error('tokenList contains duplicate addresses');
    seen.add(key);
  }
  for (const token of tokens) {
    if (!token.v2Routing) continue;
    for (const baseAddress of token.v2Routing.additionalBaseAddresses) {
      if (!seen.has(baseAddress.toLowerCase())) {
        throw new Error('token.v2Routing references a missing base token');
      }
    }
  }
  return {
    ...(input.schemaVersion === undefined ? {} : { schemaVersion: Number(input.schemaVersion) }),
    chainId: expected.chainId,
    version,
    updatedAt: timestamp(input.updatedAt, 'tokenList.updatedAt'),
    tokens,
  };
}

export function parseTokenRankingPayload(
  value: unknown,
  expected: { chainId: number; entry: StaticResourceEntry },
): TokenRankingPayload {
  const input = record(value, 'tokenRanking');
  if (input.schemaVersion !== 1 && input.schemaVersion !== 2) {
    throw new Error('tokenRanking.schemaVersion must be 1 or 2');
  }
  exactKeys(
    input,
    input.schemaVersion === 1
      ? ['schemaVersion', 'chainId', 'version', 'updatedAt', 'items']
      : ['schemaVersion', 'defaultLocale', 'chainId', 'version', 'updatedAt', 'items'],
    'tokenRanking',
  );
  if (input.chainId !== expected.chainId) throw new Error('tokenRanking.chainId mismatch');
  const version = string(input.version, 'tokenRanking.version', 1, 40);
  if (version !== expected.entry.version) throw new Error('tokenRanking.version mismatch');
  if (!Array.isArray(input.items) || input.items.length > 1_000) throw new Error('tokenRanking.items is invalid');
  const updatedAt = timestamp(input.updatedAt, 'tokenRanking.updatedAt');
  if (input.schemaVersion === 1) {
    const items = input.items.map((item) => parseRankingItemV1(item, expected.chainId));
    assertUniqueRankingAddresses(items, expected.chainId);
    return { schemaVersion: 1, chainId: expected.chainId, version, updatedAt, items };
  }
  const items = input.items.map((item) => parseRankingItemV2(item, expected.chainId));
  assertUniqueRankingAddresses(items, expected.chainId);
  return {
    schemaVersion: 2,
    ...(Object.prototype.hasOwnProperty.call(input, 'defaultLocale')
      ? { defaultLocale: input.defaultLocale }
      : {}),
    chainId: expected.chainId,
    version,
    updatedAt,
    items,
  };
}
