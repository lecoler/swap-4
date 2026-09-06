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

export type StaticLocalizedText = Readonly<Record<string, string>>;

interface StaticTokenRankingItemBase {
  address: string;
  logoUrl: string;
  symbol: string;
  status: StaticTokenRankingStatus;
  visible: boolean;
  isInternal?: boolean;
  twitterUrls?: string[];
  telegramUrls?: string[];
  qqGroups?: string[];
  otherUrls?: string[];
}

export interface StaticTokenRankingItem extends StaticTokenRankingItemBase {
  description?: string;
  descriptionI18n?: StaticLocalizedText;
}

export interface TokenRankingPayload {
  schemaVersion?: number;
  defaultLocale?: string;
  chainId: number;
  version: string;
  updatedAt: string;
  items: StaticTokenRankingItem[];
}

export type ActiveStaticTokenRankingItem = StaticTokenRankingItem;

export interface BannersPayload {
  schemaVersion: 1;
  version: string;
  updatedAt: string;
  banners: StaticBanner[];
}

interface StaticAnnouncementBase {
  id: string;
  publishedAt: string;
}

export interface StaticAnnouncement extends StaticAnnouncementBase {
  content?: string;
  contentI18n?: StaticLocalizedText;
}

export interface AnnouncementsPayload {
  schemaVersion?: number;
  defaultLocale?: string;
  version: string;
  updatedAt: string;
  announcements: StaticAnnouncement[];
}

export interface ActiveStaticBanner extends Omit<StaticBanner, 'imageUrl'> {
  imageUrl: string;
}
