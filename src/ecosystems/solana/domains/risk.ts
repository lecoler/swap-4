import { isNativeSolanaToken, normalizeSolanaMintForApi } from './address';
import { SOLANA_METADATA_BASE_URL, SOL_NATIVE_TOKEN_ID } from './config';

export type SolanaRiskSource = 'rugcheck' | 'goplus' | 'tokenSolanaSecurity2';
export type SolanaRiskItemLevel = 'danger' | 'warn';
export type SolanaRiskLevel = 'unknown' | 'low' | 'medium' | 'high';

export interface SolanaRiskItem {
  level: SolanaRiskItemLevel;
  name: string;
  value: string;
}

export interface SolanaTransferFeeInfo {
  current: number;
  next: number;
  nextBlock: number;
  showNext: boolean;
}

export interface SolanaRiskSourceReport {
  source: SolanaRiskSource;
  status: 'success' | 'error';
  risks: SolanaRiskItem[];
  totalHolders?: number;
  transferFee?: SolanaTransferFeeInfo;
  error?: string;
}

export interface SolanaRiskComparison {
  mint: string;
  reports: SolanaRiskSourceReport[];
}

export interface SolanaRiskSummary {
  level: SolanaRiskLevel;
  label: string;
}

function riskLevelFromValue(value: unknown): SolanaRiskItemLevel {
  const text = String(value ?? '').toLowerCase();
  return text.includes('danger') || text.includes('high') || text === 'critical' ? 'danger' : 'warn';
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function normalizeRisks(value: unknown): SolanaRiskItem[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item): SolanaRiskItem | undefined => {
      if (!item || typeof item !== 'object') return undefined;
      const record = item as Record<string, unknown>;
      const name = String(record.name ?? record.title ?? record.risk ?? 'Risk');
      const rawValue = String(record.value ?? record.description ?? record.message ?? record.level ?? '');
      return {
        level: riskLevelFromValue(record.level ?? record.severity ?? rawValue),
        name,
        value: rawValue,
      };
    })
    .filter((item): item is SolanaRiskItem => Boolean(item));
}

function normalizeTransferFee(value: unknown): SolanaTransferFeeInfo | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  const current = asNumber(record.current ?? record.transferFee ?? record.currentFee);
  const next = asNumber(record.next ?? record.nextTransferFee ?? record.nextFee);
  const nextBlock = asNumber(record.nextBlock ?? record.epoch ?? record.nextEpoch);
  if (current === undefined && next === undefined && nextBlock === undefined) return undefined;
  return {
    current: current ?? 0,
    next: next ?? current ?? 0,
    nextBlock: nextBlock ?? 0,
    showNext: Boolean(record.showNext ?? next !== undefined),
  };
}

function sourceError(source: SolanaRiskSource, error: unknown): SolanaRiskSourceReport {
  return {
    source,
    status: 'error',
    risks: [],
    error: error instanceof Error ? error.message : String(error || 'Risk source unavailable'),
  };
}

function normalizeRugCheckReport(value: unknown): SolanaRiskSourceReport {
  const record = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  return {
    source: 'rugcheck',
    status: 'success',
    risks: normalizeRisks(record.risks),
    totalHolders: asNumber(record.totalHolders ?? record.holder_count ?? record.total_holders),
    transferFee: normalizeTransferFee(record.transferFee),
  };
}

function unwrapMuskcloudPayload(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object') return {};
  const record = value as Record<string, unknown>;
  const data = record.data;
  if (Array.isArray(data)) return (data[0] && typeof data[0] === 'object' ? data[0] : {}) as Record<string, unknown>;
  if (data && typeof data === 'object') {
    const values = Object.values(data as Record<string, unknown>);
    if (values[0] && typeof values[0] === 'object') return values[0] as Record<string, unknown>;
    return data as Record<string, unknown>;
  }
  return record;
}

function normalizeMuskcloudReport(value: unknown): SolanaRiskSourceReport {
  const record = unwrapMuskcloudPayload(value);
  return {
    source: 'tokenSolanaSecurity2',
    status: 'success',
    risks: normalizeRisks(record.risks ?? record.risk_items ?? record.securityRisks),
    totalHolders: asNumber(record.totalHolders ?? record.holder_count ?? record.holders),
    transferFee: normalizeTransferFee(record.transferFee ?? record.transfer_fee),
  };
}

function riskFromGoPlusStatus(record: Record<string, unknown>, key: string, label: string): SolanaRiskItem | undefined {
  const value = record[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'object') {
    const status = (value as Record<string, unknown>).status;
    if (status === '1' || status === 1 || status === true) {
      return { level: 'warn', name: label, value: String(status) };
    }
    return undefined;
  }
  if (value === '1' || value === 1 || value === true || String(value).toLowerCase() === 'yes') {
    return { level: 'warn', name: label, value: String(value) };
  }
  return undefined;
}

function normalizeGoPlusReport(value: unknown, mint: string): SolanaRiskSourceReport {
  const record = unwrapMuskcloudPayload(value);
  const result = record.result && typeof record.result === 'object' ? record.result as Record<string, unknown> : record;
  const token = (
    result[mint] && typeof result[mint] === 'object'
      ? result[mint]
      : result[normalizeSolanaMintForApi(mint)] && typeof result[normalizeSolanaMintForApi(mint)] === 'object'
        ? result[normalizeSolanaMintForApi(mint)]
        : result
  ) as Record<string, unknown>;
  const risks = [
    riskFromGoPlusStatus(token, 'mintable', 'Mintable'),
    riskFromGoPlusStatus(token, 'freezable', 'Freezable'),
    riskFromGoPlusStatus(token, 'metadata_mutable', 'Metadata mutable'),
    riskFromGoPlusStatus(token, 'balance_mutable_authority', 'Balance mutable authority'),
    riskFromGoPlusStatus(token, 'closable', 'Closable token account'),
    riskFromGoPlusStatus(token, 'default_account_state_upgradable', 'Default account state upgradable'),
    riskFromGoPlusStatus(token, 'non_transferable', 'Non-transferable'),
  ].filter((risk): risk is SolanaRiskItem => Boolean(risk));
  return {
    source: 'goplus',
    status: 'success',
    risks,
    totalHolders: asNumber(token.holder_count ?? token.holders ?? token.totalHolders),
    transferFee: normalizeTransferFee(token.transfer_fee ?? token.transferFee),
  };
}

async function fetchJson(fetcher: typeof fetch, url: string): Promise<unknown> {
  const response = await fetcher(url);
  const body = await response.json().catch(() => undefined);
  if (!response.ok) {
    throw new Error(`Risk request failed: ${response.status}`);
  }
  return body;
}

export async function fetchSolanaRiskSourceReports(
  mint: string,
  fetcher: typeof fetch = fetch,
): Promise<SolanaRiskSourceReport[]> {
  if (mint === SOL_NATIVE_TOKEN_ID || isNativeSolanaToken(mint)) return [];
  const normalizedMint = normalizeSolanaMintForApi(mint);
  const rugcheckUrl = `https://api.rugcheck.xyz/v1/tokens/${encodeURIComponent(normalizedMint)}/report`;
  const goPlusUrl = `https://api.gopluslabs.io/api/v1/solana/token_security?contract_addresses=${encodeURIComponent(normalizedMint)}`;
  const muskcloudUrl = `${SOLANA_METADATA_BASE_URL}/swap/tokenSolanaSecurity2?contractAddresses=${encodeURIComponent(normalizedMint)}`;

  const [rugcheck, goplus, muskcloud] = await Promise.allSettled([
    fetchJson(fetcher, rugcheckUrl),
    fetchJson(fetcher, goPlusUrl),
    fetchJson(fetcher, muskcloudUrl),
  ]);

  return [
    rugcheck.status === 'fulfilled' ? normalizeRugCheckReport(rugcheck.value) : sourceError('rugcheck', rugcheck.reason),
    goplus.status === 'fulfilled' ? normalizeGoPlusReport(goplus.value, normalizedMint) : sourceError('goplus', goplus.reason),
    muskcloud.status === 'fulfilled' ? normalizeMuskcloudReport(muskcloud.value) : sourceError('tokenSolanaSecurity2', muskcloud.reason),
  ];
}

export async function fetchSolanaTokenRiskComparison(
  mint: string,
  fetcher: typeof fetch = fetch,
): Promise<SolanaRiskComparison> {
  return {
    mint,
    reports: await fetchSolanaRiskSourceReports(mint, fetcher),
  };
}

export function summarizeSolanaRiskSource(report: SolanaRiskSourceReport): SolanaRiskSummary {
  if (report.status === 'error') return { level: 'unknown', label: 'Unknown' };
  if (report.risks.some((risk) => risk.level === 'danger')) return { level: 'high', label: 'High risk' };
  if (report.risks.some((risk) => risk.level === 'warn')) return { level: 'medium', label: 'Medium risk' };
  return { level: 'low', label: 'Low risk' };
}

export function summarizeSolanaRiskComparison(comparison: SolanaRiskComparison): SolanaRiskSummary {
  const levels = comparison.reports.map((report) => summarizeSolanaRiskSource(report).level);
  if (levels.includes('high')) return { level: 'high', label: 'High risk' };
  if (levels.includes('medium')) return { level: 'medium', label: 'Medium risk' };
  if (levels.includes('low')) return { level: 'low', label: 'Low risk' };
  return { level: 'unknown', label: 'Unknown' };
}
