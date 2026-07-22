import type {
  BannersPayload,
  StaticBanner,
  StaticDataManifest,
  StaticResourceEntry,
  StaticToken,
  StaticTokenRankingItem,
  TokenListPayload,
  TokenRankingPayload,
} from './types';

const HASH_PATTERN = /^[0-9a-f]{64}$/;
const RFC3339_SECONDS_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const BANNER_IMAGE_PATTERN = /^\/data\/banner-images\/[0-9a-f]{64}\.(?:png|jpg|jpeg|webp|avif)$/;
const TOKEN_IMAGE_PATTERN = /^\/data\/token-icons\/-?\d+\/[0-9a-f]{64}\.(?:png|jpg|jpeg|webp|avif|svg)$/;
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

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} must be an object`);
  return value as Record<string, unknown>;
}

function string(value: unknown, label: string, min = 1, max = 200): string {
  if (typeof value !== 'string' || value.length < min || value.length > max) throw new Error(`${label} must be a string`);
  return value;
}

function timestamp(value: unknown, label: string): string {
  const result = string(value, label, 20, 20);
  if (!RFC3339_SECONDS_PATTERN.test(result) || Number.isNaN(Date.parse(result))) throw new Error(`${label} is invalid`);
  return result;
}

function exactKeys(value: Record<string, unknown>, allowed: readonly string[], label: string): void {
  const extra = Object.keys(value).find((key) => !allowed.includes(key));
  if (extra) throw new Error(`${label}.${extra} is not allowed`);
}

function resourceEntry(value: unknown, label: string, expectedPath: RegExp): StaticResourceEntry {
  const input = record(value, label);
  exactKeys(input, ['version', 'hash', 'url'], label);
  const version = string(input.version, `${label}.version`, 1, 40);
  const hash = string(input.hash, `${label}.hash`, 64, 64);
  const url = string(input.url, `${label}.url`, 1, 300);
  if (!HASH_PATTERN.test(hash) || !expectedPath.test(url) || !url.includes(hash)) throw new Error(`${label} is invalid`);
  return { version, hash, url };
}

function resourceMap(value: unknown, label: string, kind: 'token-list' | 'token-ranking'): Record<string, StaticResourceEntry> {
  const input = record(value, label);
  return Object.fromEntries(Object.entries(input).map(([chainId, entry]) => {
    if (!/^-1$|^[1-9]\d*$/.test(chainId)) throw new Error(`${label} chain id is invalid`);
    return [chainId, resourceEntry(entry, `${label}.${chainId}`, new RegExp(`^/data/${kind}/${chainId}\\.[0-9a-f]{64}\\.json$`))];
  }));
}

export function parseStaticDataManifest(value: unknown): StaticDataManifest {
  const input = record(value, 'manifest');
  exactKeys(input, ['schemaVersion', 'revision', 'updatedAt', 'resources'], 'manifest');
  if (!Number.isInteger(input.schemaVersion) || Number(input.schemaVersion) < 1) {
    throw new Error('manifest.schemaVersion must be a positive integer');
  }
  const resources = record(input.resources, 'manifest.resources');
  exactKeys(resources, ['tokenLists', 'tokenRankings', 'banners', 'announcements'], 'manifest.resources');
  return {
    schemaVersion: input.schemaVersion as number,
    revision: string(input.revision, 'manifest.revision', 1, 40),
    updatedAt: timestamp(input.updatedAt, 'manifest.updatedAt'),
    resources: {
      tokenLists: resourceMap(resources.tokenLists, 'manifest.resources.tokenLists', 'token-list'),
      tokenRankings: resourceMap(resources.tokenRankings, 'manifest.resources.tokenRankings', 'token-ranking'),
      banners: resourceEntry(resources.banners, 'manifest.resources.banners', /^\/data\/banners\/[0-9a-f]{64}\.json$/),
      ...(resources.announcements === undefined ? {} : {
        announcements: resourceEntry(
          resources.announcements,
          'manifest.resources.announcements',
          /^\/data\/announcements\/[0-9a-f]{64}\.json$/,
        ),
      }),
    },
  };
}

function parseLinkUrl(value: unknown): string {
  const link = string(value, 'banner.linkUrl', 1, 2048);
  if (link.startsWith('/')) {
    if (link.startsWith('//') || /[\\%]/.test(link) || link.split('/').includes('..')) throw new Error('banner.linkUrl is unsafe');
    return link;
  }
  const url = new URL(link);
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('banner.linkUrl is unsafe');
  return link;
}

function parseBanner(value: unknown): StaticBanner {
  const input = record(value, 'banner');
  exactKeys(input, ['imageUrl', 'visible', 'linkUrl', 'expiresAt'], 'banner');
  const imageUrl = string(input.imageUrl, 'banner.imageUrl', 1, 300);
  if (!BANNER_IMAGE_PATTERN.test(imageUrl)) throw new Error('banner.imageUrl is invalid');
  if (typeof input.visible !== 'boolean') throw new Error('banner.visible must be boolean');
  return {
    imageUrl,
    visible: input.visible,
    ...(input.linkUrl === undefined ? {} : { linkUrl: parseLinkUrl(input.linkUrl) }),
    ...(input.expiresAt === undefined ? {} : { expiresAt: timestamp(input.expiresAt, 'banner.expiresAt') }),
  };
}

export function parseBannersPayload(value: unknown, expected: { entry: StaticResourceEntry }): BannersPayload {
  const input = record(value, 'banners');
  exactKeys(input, ['schemaVersion', 'version', 'updatedAt', 'banners'], 'banners');
  if (input.schemaVersion !== 1) throw new Error('banners.schemaVersion must be 1');
  const version = string(input.version, 'banners.version', 1, 40);
  if (version !== expected.entry.version) throw new Error('banners.version mismatch');
  if (!Array.isArray(input.banners) || input.banners.length > 100) throw new Error('banners.banners is invalid');
  return {
    schemaVersion: 1,
    version,
    updatedAt: timestamp(input.updatedAt, 'banners.updatedAt'),
    banners: input.banners.map(parseBanner),
  };
}

function parseStaticToken(value: unknown, chainId: number): StaticToken {
  const input = record(value, 'token');
  exactKeys(input, ['address', 'symbol', 'name', 'decimals', 'logoUrl', 'visible'], 'token');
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
  return {
    address,
    symbol,
    ...(name ? { name } : {}),
    decimals: input.decimals as number,
    ...(logoUrl ? { logoUrl } : {}),
    visible: input.visible,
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

function parseRankingItem(value: unknown, chainId: number): StaticTokenRankingItem {
  const input = record(value, 'rankingItem');
  exactKeys(input, [
    'address',
    'logoUrl',
    'symbol',
    'status',
    'description',
    'visible',
    'isInternal',
    'twitterUrls',
    'telegramUrls',
    'qqGroups',
    'otherUrls',
  ], 'rankingItem');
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
  const description = string(input.description, 'rankingItem.description', 1, 4000).trim();
  if (!description) throw new Error('rankingItem.description is invalid');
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
    status: input.status as StaticTokenRankingItem['status'],
    description,
    visible: input.visible,
    ...(input.isInternal === undefined ? {} : { isInternal: input.isInternal }),
    ...(twitterUrls === undefined ? {} : { twitterUrls }),
    ...(telegramUrls === undefined ? {} : { telegramUrls }),
    ...(qqGroups === undefined ? {} : { qqGroups }),
    ...(otherUrls === undefined ? {} : { otherUrls }),
  };
}

export function parseTokenListPayload(
  value: unknown,
  expected: { chainId: number; entry: StaticResourceEntry },
): TokenListPayload {
  const input = record(value, 'tokenList');
  exactKeys(input, ['schemaVersion', 'chainId', 'version', 'updatedAt', 'tokens'], 'tokenList');
  if (input.schemaVersion !== 1) throw new Error('tokenList.schemaVersion must be 1');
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
  return {
    schemaVersion: 1,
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
  exactKeys(input, ['schemaVersion', 'chainId', 'version', 'updatedAt', 'items'], 'tokenRanking');
  if (input.schemaVersion !== 1) throw new Error('tokenRanking.schemaVersion must be 1');
  if (input.chainId !== expected.chainId) throw new Error('tokenRanking.chainId mismatch');
  const version = string(input.version, 'tokenRanking.version', 1, 40);
  if (version !== expected.entry.version) throw new Error('tokenRanking.version mismatch');
  if (!Array.isArray(input.items) || input.items.length > 1_000) throw new Error('tokenRanking.items is invalid');
  const items = input.items.map((item) => parseRankingItem(item, expected.chainId));
  const seen = new Set<string>();
  for (const item of items) {
    const key = expected.chainId > 0 ? item.address.toLowerCase() : item.address;
    if (seen.has(key)) throw new Error('tokenRanking contains duplicate addresses');
    seen.add(key);
  }
  return {
    schemaVersion: 1,
    chainId: expected.chainId,
    version,
    updatedAt: timestamp(input.updatedAt, 'tokenRanking.updatedAt'),
    items,
  };
}
