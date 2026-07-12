export type StaticDataSource = 'disabled' | 'fresh' | 'cached' | 'stale';

export interface StaticDataResult<T> {
  data: T;
  source: StaticDataSource;
  revision?: string;
  version?: string;
  hash?: string;
}

export interface StaticResourceEntry {
  version: string;
  hash: string;
  url: string;
}

export interface StaticDataManifest {
  schemaVersion: 1;
  revision: string;
  updatedAt: string;
  resources: {
    tokenLists: Record<string, StaticResourceEntry>;
    tokenRankings: Record<string, StaticResourceEntry>;
    banners: StaticResourceEntry;
  };
}

export interface StaticBanner {
  imageUrl: string;
  visible: boolean;
  linkUrl?: string;
  expiresAt?: string;
}

export interface StaticToken {
  address: string;
  symbol: string;
  name?: string;
  decimals: number;
  logoUrl?: string;
  visible: boolean;
}

export interface TokenListPayload {
  schemaVersion: 1;
  chainId: number;
  version: string;
  updatedAt: string;
  tokens: StaticToken[];
}

export interface BannersPayload {
  schemaVersion: 1;
  version: string;
  updatedAt: string;
  banners: StaticBanner[];
}

export interface ActiveStaticBanner extends Omit<StaticBanner, 'imageUrl'> {
  imageUrl: string;
}
