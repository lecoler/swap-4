import type {
  BannersPayload,
  StaticBanner,
  StaticDataManifest,
  StaticResourceEntry,
} from './types';

const HASH_PATTERN = /^[0-9a-f]{64}$/;
const RFC3339_SECONDS_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const BANNER_IMAGE_PATTERN = /^\/data\/banner-images\/[0-9a-f]{64}\.(?:png|jpg|jpeg|webp|avif)$/;

export function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} must be an object`);
  return value as Record<string, unknown>;
}

export function string(value: unknown, label: string, min = 1, max = 200): string {
  if (typeof value !== 'string' || value.length < min || value.length > max) throw new Error(`${label} must be a string`);
  return value;
}

export function timestamp(value: unknown, label: string): string {
  const result = string(value, label, 20, 20);
  if (!RFC3339_SECONDS_PATTERN.test(result) || Number.isNaN(Date.parse(result))) throw new Error(`${label} is invalid`);
  return result;
}

export function exactKeys(value: Record<string, unknown>, allowed: readonly string[], label: string): void {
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
