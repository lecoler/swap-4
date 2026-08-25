import type { Token } from '../../domains/routefi/types';
import type { ApprovalSpenderDescriptor } from '../../domains/wallet/approval-spender-registry';

export type ApprovalRiskLevel = 'risky' | 'clear' | 'unknown';
export type ApprovalRecordSource = 'builtin' | 'external' | 'both';
export type ApprovalVerificationStatus = 'pending' | 'ready' | 'zero' | 'failed';
export type ApprovalScopeFilter = 'all' | 'swap' | 'liquidity';
export type ApprovalRiskFilter = 'all' | ApprovalRiskLevel;

export interface ApprovalRecordBase {
  key: string;
  token: Token;
  spender: ApprovalSpenderDescriptor;
  source: ApprovalRecordSource;
  risk: ApprovalRiskLevel;
  approvedAt?: number;
}

export interface ApprovalAllowanceRecord extends ApprovalRecordBase {
  allowance: bigint;
}

export interface ExternalApprovalCandidate extends ApprovalRecordBase {
  source: 'external';
}

export interface ExternalApprovalVerification {
  status: ApprovalVerificationStatus;
  allowance?: bigint;
}

export interface ApprovalDisplayRecord extends ApprovalRecordBase {
  allowance?: bigint;
  verificationStatus: ApprovalVerificationStatus;
}

export interface ApprovalRecordFilters {
  query: string;
  scope: ApprovalScopeFilter;
  risk: ApprovalRiskFilter;
}

export function buildApprovalRecordKey(
  chainId: number,
  tokenAddress: string,
  spenderAddress: string,
): string {
  return `${chainId}:${tokenAddress.toLowerCase()}:${spenderAddress.toLowerCase()}`;
}

function authoritativeRisk(
  spender: ApprovalSpenderDescriptor,
  fallback: ApprovalRiskLevel,
): ApprovalRiskLevel {
  return spender.trustLevel === 'musk-official' ? 'clear' : fallback;
}

export function mergeApprovalRecords(
  builtinRecords: readonly ApprovalAllowanceRecord[],
  externalCandidates: readonly ExternalApprovalCandidate[],
  externalVerifications: ReadonlyMap<string, ExternalApprovalVerification>,
): ApprovalDisplayRecord[] {
  const externalByKey = new Map(externalCandidates.map((candidate) => [candidate.key, candidate]));
  const builtinKeys = new Set(builtinRecords.map((record) => record.key));
  const merged = builtinRecords.map((record): ApprovalDisplayRecord => {
    const external = externalByKey.get(record.key);
    return {
      ...record,
      source: external ? 'both' : 'builtin',
      risk: authoritativeRisk(record.spender, external?.risk ?? record.risk),
      approvedAt: external?.approvedAt ?? record.approvedAt,
      verificationStatus: 'ready',
    };
  });

  for (const candidate of externalCandidates) {
    if (builtinKeys.has(candidate.key)) continue;
    const verification = externalVerifications.get(candidate.key);
    if (verification?.status === 'zero' || verification?.status === 'failed') continue;
    merged.push({
      ...candidate,
      allowance: verification?.status === 'ready' ? verification.allowance : undefined,
      verificationStatus: verification?.status ?? 'pending',
    });
  }
  return merged;
}

export function approvalSpenderLabel(spender: ApprovalSpenderDescriptor): string {
  return spender.roles.map((role) => role.label).join(', ') || spender.label || 'Unknown';
}

export function filterApprovalRecords<T extends ApprovalRecordBase>(
  records: readonly T[],
  filters: ApprovalRecordFilters,
): T[] {
  const normalized = filters.query.trim().toLowerCase();
  return records.filter((record) => {
    const matchesScope = filters.scope === 'all'
      || record.spender.roles.some((role) => role.scope === filters.scope);
    if (!matchesScope || (filters.risk !== 'all' && record.risk !== filters.risk)) return false;
    if (!normalized) return true;
    return [
      record.token.symbol,
      record.token.name,
      record.token.address,
      record.spender.address,
      record.spender.label,
      ...record.spender.roles.map((role) => role.label),
    ].some((value) => value?.toLowerCase().includes(normalized));
  });
}
