export type StaticDataSource = 'disabled' | 'fresh' | 'cached' | 'stale' | 'unavailable';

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
  schemaVersion: number;
  revision: string;
  updatedAt: string;
  resources: {
    tokenLists: Record<string, StaticResourceEntry>;
    tokenRankings: Record<string, StaticResourceEntry>;
    banners: StaticResourceEntry;
    announcements?: StaticResourceEntry;
  };
}

export interface StaticBanner {
  imageUrl: string;
  visible: boolean;
  linkUrl?: string;
  expiresAt?: string;
}

export interface StaticTokenV2Routing {
  routerAddress: string;
  additionalBaseAddresses: string[];
}

export interface StaticToken {
  address: string;
  symbol: string;
  name?: string;
  decimals: number;
  logoUrl?: string;
  visible: boolean;
  v2Routing?: StaticTokenV2Routing;
}

export interface TokenListPayload {
  schemaVersion?: number;
  chainId: number;
  version: string;
  updatedAt: string;
  tokens: StaticToken[];
}

export type StaticTokenRankingStatus = 'pending_launch' | 'launched' | 'presale';

export interface StaticTokenRankingItem {
  address: string;
  logoUrl: string;
  symbol: string;
  status: StaticTokenRankingStatus;
  description: string;
  visible: boolean;
  isInternal?: boolean;
  twitterUrls?: string[];
  telegramUrls?: string[];
  qqGroups?: string[];
  otherUrls?: string[];
}

export interface TokenRankingPayload {
  schemaVersion: 1;
  chainId: number;
  version: string;
  updatedAt: string;
  items: StaticTokenRankingItem[];
}

export interface ActiveStaticTokenRankingItem extends Omit<StaticTokenRankingItem, 'logoUrl'> {
  logoUrl: string;
}

export interface BannersPayload {
  schemaVersion: 1;
  version: string;
  updatedAt: string;
  banners: StaticBanner[];
}

export interface StaticAnnouncement {
  id: string;
  content: string;
  publishedAt: string;
}

export interface AnnouncementsPayload {
  schemaVersion: number;
  version: string;
  updatedAt: string;
  announcements: StaticAnnouncement[];
}

export interface ActiveStaticBanner extends Omit<StaticBanner, 'imageUrl'> {
  imageUrl: string;
}
