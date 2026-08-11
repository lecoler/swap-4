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

export type StaticLocalizedText = Readonly<Record<string, unknown>>;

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

export interface StaticTokenRankingItemV1 extends StaticTokenRankingItemBase {
  description: string;
  descriptionI18n?: never;
}

export interface StaticTokenRankingItemV2 extends StaticTokenRankingItemBase {
  description?: never;
  descriptionI18n?: StaticLocalizedText;
}

export type StaticTokenRankingItem = StaticTokenRankingItemV1 | StaticTokenRankingItemV2;

interface TokenRankingPayloadBase {
  chainId: number;
  version: string;
  updatedAt: string;
}

export interface TokenRankingPayloadV1 extends TokenRankingPayloadBase {
  schemaVersion: 1;
  items: StaticTokenRankingItemV1[];
}

export interface TokenRankingPayloadV2 extends TokenRankingPayloadBase {
  schemaVersion: 2;
  defaultLocale?: unknown;
  items: StaticTokenRankingItemV2[];
}

export type TokenRankingPayload = TokenRankingPayloadV1 | TokenRankingPayloadV2;

interface ActiveStaticTokenRankingItemBase extends Omit<StaticTokenRankingItemBase, 'logoUrl'> {
  logoUrl: string;
}

export type ActiveStaticTokenRankingItem =
  | (ActiveStaticTokenRankingItemBase & Pick<StaticTokenRankingItemV1, 'description' | 'descriptionI18n'>)
  | (ActiveStaticTokenRankingItemBase & Pick<StaticTokenRankingItemV2, 'description' | 'descriptionI18n'>);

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

export interface StaticAnnouncementV1 extends StaticAnnouncementBase {
  content: string;
  contentI18n?: never;
}

export interface StaticAnnouncementV2 extends StaticAnnouncementBase {
  content?: never;
  contentI18n?: StaticLocalizedText;
}

export type StaticAnnouncement = StaticAnnouncementV1 | StaticAnnouncementV2;

interface AnnouncementsPayloadBase {
  version: string;
  updatedAt: string;
}

export interface AnnouncementsPayloadV1 extends AnnouncementsPayloadBase {
  schemaVersion: 1;
  announcements: StaticAnnouncementV1[];
}

export interface AnnouncementsPayloadV2 extends AnnouncementsPayloadBase {
  schemaVersion: 2;
  defaultLocale?: unknown;
  announcements: StaticAnnouncementV2[];
}

export type AnnouncementsPayload = AnnouncementsPayloadV1 | AnnouncementsPayloadV2;

export interface ActiveStaticBanner extends Omit<StaticBanner, 'imageUrl'> {
  imageUrl: string;
}
