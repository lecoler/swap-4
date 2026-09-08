import type { Address } from '../../trading/types';
import {
  buildInternalCapabilityRevision,
} from './internal-execution';
import type {
  InternalPoolMatch,
} from './internal-pool-types';
import { getOpenFourContracts } from './openfour-contracts';

export interface OpenFourRuntime {
  presetId?: bigint;
  token?: Address;
  raiseAmount?: bigint;
  quoteAsset?: Address;
  vault?: Address;
  exists: boolean;
  paused: boolean;
  antiSniperEnabled?: boolean;
}

export interface OpenFourSnapshot {
  available: boolean;
  initialQuoteLiquidity: bigint;
  initialTokenLiquidity: bigint;
  currentQuoteLiquidity: bigint;
  currentTokenLiquidity: bigint;
  remainingForSale: bigint;
  totalRaised: bigint;
  lastPrice: bigint;
}

export function buildOpenFourCapabilityRevision(input: {
  chainId: number;
  match: InternalPoolMatch;
  runtime: OpenFourRuntime;
}): string {
  const contracts = getOpenFourContracts(input.chainId);
  if (!contracts?.contract || !contracts.helper || !input.runtime.quoteAsset) {
    throw new Error('OPENFOUR_EXECUTION_IDENTITY_MISSING');
  }
  return buildInternalCapabilityRevision({
    kind: 'openfour',
    contract: contracts.contract,
    helper: contracts.helper,
    mainTokenAddress: input.match.mainTokenAddress,
    actualRaisedTokenAddress: input.runtime.quoteAsset,
    status: input.runtime.paused ? 1 : 0,
    templateOrVersion: input.runtime.presetId ?? 0n,
    nativeToQuoteSwapEnabled: !input.runtime.antiSniperEnabled,
  });
}

export function buildOpenFourRouteLabel(match?: InternalPoolMatch): string {
  return match?.kind === 'openfour' ? 'OpenFour' : 'Internal';
}

function tupleValue<T>(value: unknown, key: string, index: number): T | undefined {
  if (Array.isArray(value)) return value[index] as T;
  if (value && typeof value === 'object' && key in value) return (value as Record<string, T>)[key];
  return undefined;
}

export function normalizeOpenFourRuntime(value: unknown): OpenFourRuntime | undefined {
  if (!value) return undefined;
  return {
    // OpenFour tokens(token) 返回 tuple，以下 index 来自当前合约 ABI 顺序。
    presetId: tupleValue<bigint>(value, 'presetId', 2),
    token: tupleValue<Address>(value, 'token', 3),
    raiseAmount: tupleValue<bigint>(value, 'raiseAmount', 8),
    quoteAsset: tupleValue<Address>(value, 'quoteAsset', 9),
    vault: tupleValue<Address>(value, 'vault', 10),
    exists: Boolean(tupleValue<boolean>(value, 'exists', 17)),
    paused: Boolean(tupleValue<boolean>(value, 'paused', 18)),
    antiSniperEnabled: Boolean(tupleValue<boolean>(value, 'antiSniperEnabled', 19)),
  };
}

export function normalizeOpenFourSnapshot(value: unknown): OpenFourSnapshot | undefined {
  if (!value) return undefined;
  return {
    // getCurveLiquiditySnapshot 的 tuple index 与 OpenFour helper ABI 保持一致。
    available: Boolean(tupleValue<boolean>(value, 'available', 0)),
    initialQuoteLiquidity: tupleValue<bigint>(value, 'initialQuoteLiquidity', 1) ?? 0n,
    initialTokenLiquidity: tupleValue<bigint>(value, 'initialTokenLiquidity', 2) ?? 0n,
    currentQuoteLiquidity: tupleValue<bigint>(value, 'currentQuoteLiquidity', 3) ?? 0n,
    currentTokenLiquidity: tupleValue<bigint>(value, 'currentTokenLiquidity', 4) ?? 0n,
    remainingForSale: tupleValue<bigint>(value, 'remainingForSale', 5) ?? 0n,
    totalRaised: tupleValue<bigint>(value, 'totalRaised', 6) ?? 0n,
    lastPrice: tupleValue<bigint>(value, 'lastPrice', 7) ?? 0n,
  };
}

export function calculateOpenFourProgressRate(snapshot: OpenFourSnapshot | undefined): number {
  if (!snapshot || snapshot.initialTokenLiquidity <= 0n) return 0;
  const sold = snapshot.initialTokenLiquidity > snapshot.currentTokenLiquidity
    ? snapshot.initialTokenLiquidity - snapshot.currentTokenLiquidity
    : 0n;
  const basisPoints = Number((sold * 10000n) / snapshot.initialTokenLiquidity);
  return Math.max(0, Math.min(100, basisPoints / 100));
}
