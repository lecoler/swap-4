import type { InternalPoolMatch } from './internal-pool-types';

export interface FlapTokenInfo {
  status: number;
  reserve: bigint;
  circulatingSupply: bigint;
  price: bigint;
  tokenVersion: number;
  r: bigint;
  h: bigint;
  k: bigint;
  dexSupplyThresh: bigint;
  quoteTokenAddress: `0x${string}`;
  nativeToQuoteSwapEnabled: boolean;
  extensionID: `0x${string}`;
  buyTaxRate: bigint;
  sellTaxRate: bigint;
  pool: `0x${string}`;
  progress: bigint;
  lpFeeProfile: number;
  dexId: number;
}

export function normalizeFlapTokenInfo(value: unknown): FlapTokenInfo {
  if (Array.isArray(value)) {
    const parts = value as unknown as readonly [
      number,
      bigint,
      bigint,
      bigint,
      number,
      bigint,
      bigint,
      bigint,
      bigint,
      `0x${string}`,
      boolean,
      `0x${string}`,
      bigint,
      bigint,
      `0x${string}`,
      bigint,
      number,
      number,
    ];
    const [
      status,
      reserve,
      circulatingSupply,
      price,
      tokenVersion,
      r,
      h,
      k,
      dexSupplyThresh,
      quoteTokenAddress,
      nativeToQuoteSwapEnabled,
      extensionID,
      buyTaxRate,
      sellTaxRate,
      pool,
      progress,
      lpFeeProfile,
      dexId,
    ] = parts;
    return {
      status: Number(status),
      reserve,
      circulatingSupply,
      price,
      tokenVersion: Number(tokenVersion),
      r,
      h,
      k,
      dexSupplyThresh,
      quoteTokenAddress,
      nativeToQuoteSwapEnabled,
      extensionID,
      buyTaxRate,
      sellTaxRate,
      pool,
      progress,
      lpFeeProfile: Number(lpFeeProfile),
      dexId: Number(dexId),
    };
  }
  return value as FlapTokenInfo;
}

export function resolveFlapContractQuoteToken(
  match: Pick<InternalPoolMatch, 'raisedTokenAddress'>,
  tokenInfo: Pick<FlapTokenInfo, 'quoteTokenAddress'>,
): `0x${string}` {
  return (tokenInfo.quoteTokenAddress || match.raisedTokenAddress) as `0x${string}`;
}

export function buildFlapProgressRate(progress: bigint): number {
  const base = 10n ** 18n;
  // Flap getTokenV8Safe.progress 是 X18 比例值；QuoteDetails 负责把 0-1 比例归一化成百分比展示。
  const value = Number((progress * 1_000_000n) / base) / 1_000_000;
  return Math.max(0, Math.min(1, value));
}

export function buildFlapSaleRaisedAmount(
  reserve: bigint,
  progress: bigint,
): string | undefined {
  if (reserve <= 0n || progress <= 0n) return undefined;
  return ((reserve * (10n ** 18n)) / progress).toString();
}
