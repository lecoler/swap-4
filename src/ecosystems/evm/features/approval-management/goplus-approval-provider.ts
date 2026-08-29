import { getAddress } from 'viem';
import type { Address } from '../../domains/routefi/types';
import {
  buildApprovalRecordKey,
  type ApprovalRiskLevel,
  type ApprovalRiskReason,
  type ApprovalRiskReasonKind,
  type ExternalApprovalCandidate,
} from './approval-management-model';

export type { ExternalApprovalCandidate } from './approval-management-model';

const DEFAULT_BASE_URL = 'https://api.gopluslabs.io/api/v2';
const SUPPORTED_CHAIN_IDS = new Set([1, 56, 42161, 8453]);
const MAX_EXTERNAL_APPROVALS = 5_000;
const MAX_LABEL_LENGTH = 80;
const MAX_RISK_REASON_LENGTH = 160;
const MAX_RISK_REASONS = 12;

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface GoPlusApprovalSnapshotData {
  status: 'complete' | 'partial';
  candidates: ExternalApprovalCandidate[];
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function flag(value: unknown): boolean {
  return value === 1 || value === '1' || value === true;
}

function text(value: unknown, maxLength = MAX_LABEL_LENGTH): string | undefined {
  if (typeof value !== 'string') return undefined;
  const printable = Array.from(value, (character) => {
    const code = character.charCodeAt(0);
    return code <= 31 || code === 127 ? ' ' : character;
  }).join('');
  const normalized = printable.trim().replace(/\s+/g, ' ');
  return normalized ? normalized.slice(0, maxLength) : undefined;
}

function integer(value: unknown, minimum: number, maximum: number): number | undefined {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isInteger(parsed) && parsed >= minimum && parsed <= maximum ? parsed : undefined;
}

function behaviorReasons(
  value: unknown,
  kind: Extract<ApprovalRiskReasonKind, 'token-malicious-behavior' | 'spender-malicious-behavior'>,
): ApprovalRiskReason[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const detail = text(item, MAX_RISK_REASON_LENGTH);
    return detail ? [{ kind, detail }] : [];
  });
}

function resolveRisk(
  tokenEntry: Record<string, unknown>,
  addressInfo: Record<string, unknown>,
): { risk: ApprovalRiskLevel; riskReasons: ApprovalRiskReason[] } {
  const reasons: ApprovalRiskReason[] = [
    ...(flag(tokenEntry.malicious_address) ? [{ kind: 'token-malicious-address' as const }] : []),
    ...behaviorReasons(tokenEntry.malicious_behavior, 'token-malicious-behavior'),
    ...(flag(addressInfo.doubt_list) ? [{ kind: 'spender-doubt-list' as const }] : []),
    ...behaviorReasons(addressInfo.malicious_behavior, 'spender-malicious-behavior'),
  ];
  const unique = [...new Map(reasons.map((reason) => [
    `${reason.kind}:${reason.detail ?? ''}`,
    reason,
  ])).values()].slice(0, MAX_RISK_REASONS);
  return {
    risk: unique.length ? 'risky' : 'unknown',
    riskReasons: unique,
  };
}

function normalizeCandidate(
  chainId: number,
  tokenEntry: Record<string, unknown>,
  approvalEntry: Record<string, unknown>,
): ExternalApprovalCandidate | undefined {
  if (String(tokenEntry.chain_id) !== String(chainId)) return undefined;
  const decimals = integer(tokenEntry.decimals, 0, 255);
  if (decimals === undefined) return undefined;
  let tokenAddress: Address;
  let spenderAddress: Address;
  try {
    tokenAddress = getAddress(String(tokenEntry.token_address ?? ''));
    spenderAddress = getAddress(String(approvalEntry.approved_contract ?? ''));
  } catch {
    return undefined;
  }
  const addressInfo = record(approvalEntry.address_info) ?? {};
  const symbol = text(tokenEntry.token_symbol) ?? 'TOKEN';
  const name = text(tokenEntry.token_name);
  const label = text(addressInfo.tag) ?? text(addressInfo.contract_name);
  const approvedAt = integer(approvalEntry.approved_time, 0, Number.MAX_SAFE_INTEGER);
  const riskEvidence = resolveRisk(tokenEntry, addressInfo);
  return {
    key: buildApprovalRecordKey(chainId, tokenAddress, spenderAddress),
    token: {
      chainId,
      address: tokenAddress,
      symbol,
      name,
      decimals,
      imported: true,
    },
    spender: {
      chainId,
      address: spenderAddress,
      label,
      trustLevel: 'unknown',
      roles: [],
    },
    source: 'external',
    ...riskEvidence,
    approvedAt,
  };
}

export function isGoPlusApprovalDiscoverySupported(chainId: number): boolean {
  return SUPPORTED_CHAIN_IDS.has(chainId);
}

export function parseGoPlusApprovalResponse(
  value: unknown,
  chainId: number,
): GoPlusApprovalSnapshotData {
  const root = record(value);
  const code = integer(root?.code, 0, Number.MAX_SAFE_INTEGER);
  if (code !== 1 && code !== 2) throw new Error('GOPLUS_APPROVAL_UNAVAILABLE');
  if (!Array.isArray(root?.result)) throw new Error('GOPLUS_APPROVAL_INVALID_RESPONSE');

  const candidates = new Map<string, ExternalApprovalCandidate>();
  let truncated = false;
  outer: for (const tokenValue of root.result) {
    const tokenEntry = record(tokenValue);
    if (!tokenEntry || !Array.isArray(tokenEntry.approved_list)) continue;
    for (const approvalValue of tokenEntry.approved_list) {
      const approvalEntry = record(approvalValue);
      if (!approvalEntry) continue;
      const candidate = normalizeCandidate(chainId, tokenEntry, approvalEntry);
      if (!candidate) continue;
      const existing = candidates.get(candidate.key);
      candidates.set(candidate.key, existing ? {
        ...existing,
        risk: existing.risk === 'risky' || candidate.risk === 'risky' ? 'risky' : 'unknown',
        riskReasons: [...new Map([
          ...(existing.riskReasons ?? []),
          ...(candidate.riskReasons ?? []),
        ].map((reason) => [`${reason.kind}:${reason.detail ?? ''}`, reason])).values()]
          .slice(0, MAX_RISK_REASONS),
        approvedAt: Math.max(existing.approvedAt ?? 0, candidate.approvedAt ?? 0) || undefined,
        spender: existing.spender.label ? existing.spender : candidate.spender,
      } : candidate);
      if (candidates.size >= MAX_EXTERNAL_APPROVALS) {
        truncated = true;
        break outer;
      }
    }
  }
  return {
    status: code === 2 || truncated ? 'partial' : 'complete',
    candidates: [...candidates.values()],
  };
}

export class GoPlusApprovalClient {
  constructor(
    private readonly baseUrl = DEFAULT_BASE_URL,
    private readonly fetcher: FetchLike = (input, init) => globalThis.fetch(input, init),
  ) {}

  async getTokenApprovals(
    chainId: number,
    account: Address,
    signal?: AbortSignal,
  ): Promise<GoPlusApprovalSnapshotData> {
    if (!isGoPlusApprovalDiscoverySupported(chainId)) throw new Error('GOPLUS_APPROVAL_CHAIN_UNSUPPORTED');
    const response = await this.fetcher(
      `${this.baseUrl}/token_approval_security/${chainId}?addresses=${encodeURIComponent(account)}`,
      { headers: { accept: 'application/json' }, signal },
    );
    if (!response.ok) throw new Error('GOPLUS_APPROVAL_REQUEST_FAILED');
    return parseGoPlusApprovalResponse(await response.json(), chainId);
  }
}
