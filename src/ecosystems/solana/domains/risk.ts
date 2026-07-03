import { isNativeSolanaToken, normalizeSolanaMintForApi } from './address';
import { SOLANA_METADATA_BASE_URL, SOL_NATIVE_TOKEN_ID } from './config';
import { isSolanaCommonToken } from './token-list';

export type SolanaRiskSource = 'rugcheck' | 'goplus';
export type SolanaRiskCheckKey =
  | 'creationNormal'
  | 'tokenCanTransfer'
  | 'maliciousCreator'
  | 'externalProgram'
  | 'tradingFrozen'
  | 'taxRateChangeable'
  | 'taxAdjustable'
  | 'interestMechanism'
  | 'interestRateChangeable'
  | 'feeAuthority'
  | 'transferFeeExtension'
  | 'metadataMutable'
  | 'mintFunction'
  | 'closeFunction'
  | 'accountStateUpgradeable'
  | 'balanceMutable'
  | 'externalProgramUpgradeable'
  | 'newToken'
  | 'revokeAuthority'
  | 'delegateExtension';
export type SolanaRiskItemLevel = 'safe' | 'danger' | 'warn';
export type SolanaRiskLevel = 'unknown' | 'low' | 'medium' | 'high';

export interface SolanaRiskItem {
  key?: SolanaRiskCheckKey;
  level: SolanaRiskItemLevel;
  name: string;
  value: string;
  description?: string;
}

export const SOLANA_RISK_CHECK_DEFINITIONS: Array<{ key: SolanaRiskCheckKey; labelKey: string }> = [
  { key: 'creationNormal', labelKey: 'Token creation status is normal' },
  { key: 'tokenCanTransfer', labelKey: 'Token can transfer' },
  { key: 'maliciousCreator', labelKey: 'Creator is malicious address' },
  { key: 'externalProgram', labelKey: 'External program exists' },
  { key: 'tradingFrozen', labelKey: 'Trading frozen' },
  { key: 'taxRateChangeable', labelKey: 'Trading tax rate can be changed' },
  { key: 'taxAdjustable', labelKey: 'Trading tax can be adjusted' },
  { key: 'interestMechanism', labelKey: 'Interest mechanism exists' },
  { key: 'interestRateChangeable', labelKey: 'Interest rate can be changed' },
  { key: 'feeAuthority', labelKey: 'Fee authority exists' },
  { key: 'transferFeeExtension', labelKey: 'Transfer fee extension exists' },
  { key: 'metadataMutable', labelKey: 'Token metadata can be changed' },
  { key: 'mintFunction', labelKey: 'Mint function exists' },
  { key: 'closeFunction', labelKey: 'Close function exists' },
  { key: 'accountStateUpgradeable', labelKey: 'Account state can be upgraded' },
  { key: 'balanceMutable', labelKey: 'Balance can be changed' },
  { key: 'externalProgramUpgradeable', labelKey: 'External program can be upgraded' },
  { key: 'newToken', labelKey: 'New token' },
  { key: 'revokeAuthority', labelKey: 'Revoke authority exists' },
  { key: 'delegateExtension', labelKey: 'Delegate extension exists' },
];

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
  scoreNormalised?: number;
  rugged?: boolean;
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
  if (['safe', 'low', 'none', 'ok'].includes(text)) return 'safe';
  return text.includes('danger') || text.includes('high') || text === 'critical' ? 'danger' : 'warn';
}

function riskLabelKey(key: SolanaRiskCheckKey): string {
  return SOLANA_RISK_CHECK_DEFINITIONS.find((definition) => definition.key === key)?.labelKey ?? key;
}

function inferSolanaRiskCheckKey(name: string): SolanaRiskCheckKey | undefined {
  const text = name.toLowerCase();
  if (text.includes('mint')) return 'mintFunction';
  if (text.includes('freeze') || text.includes('frozen')) return 'tradingFrozen';
  if (text.includes('metadata')) return 'metadataMutable';
  if (text.includes('balance')) return 'balanceMutable';
  if (text.includes('close')) return 'closeFunction';
  if (text.includes('default account') || text.includes('account state')) return 'accountStateUpgradeable';
  if (text.includes('non-transfer') || text.includes('transferable')) return 'tokenCanTransfer';
  if (text.includes('creator') || text.includes('malicious')) return 'maliciousCreator';
  if (text.includes('external') && text.includes('upgrade')) return 'externalProgramUpgradeable';
  if (text.includes('external')) return 'externalProgram';
  if (text.includes('delegate')) return 'delegateExtension';
  if (text.includes('revoke')) return 'revokeAuthority';
  if (text.includes('fee authority')) return 'feeAuthority';
  if (text.includes('transfer fee') || text.includes('fee extension')) return 'transferFeeExtension';
  if (text.includes('new token') || text.includes('newly')) return 'newToken';
  if (text.includes('tax') && text.includes('rate')) return 'taxRateChangeable';
  if (text.includes('tax')) return 'taxAdjustable';
  if (text.includes('interest') && text.includes('rate')) return 'interestRateChangeable';
  if (text.includes('interest')) return 'interestMechanism';
  return undefined;
}

function booleanFromUnknown(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (value === 1) return true;
    if (value === 0) return false;
  }
  if (typeof value === 'string') {
    const text = value.trim().toLowerCase();
    if (['1', 'true', 'yes', 'y', 'enabled', 'enable', 'normal', 'ok'].includes(text)) return true;
    if (['0', 'false', 'no', 'n', 'disabled', 'disable', 'none'].includes(text)) return false;
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return booleanFromUnknown(record.status ?? record.value ?? record.enabled ?? record.result);
  }
  return undefined;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {};
}

function nestedRecord(record: Record<string, unknown>, key: string): Record<string, unknown> {
  return asRecord(record[key]);
}

function isSetAddress(value: unknown): boolean | undefined {
  if (value === null) return false;
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  if (!text || text === '11111111111111111111111111111111') return false;
  return true;
}

function readAddressPresence(record: Record<string, unknown>, keys: string[]): boolean | undefined {
  for (const key of keys) {
    const present = isSetAddress(record[key]);
    if (present !== undefined) return present;
  }
  return undefined;
}

function readBoolean(record: Record<string, unknown>, keys: string[]): boolean | undefined {
  for (const key of keys) {
    const value = booleanFromUnknown(record[key]);
    if (value !== undefined) return value;
  }
  return undefined;
}

function fixedRiskItem(
  key: SolanaRiskCheckKey,
  value: boolean | undefined,
  options: { riskWhen?: boolean; danger?: boolean } = {},
): SolanaRiskItem | undefined {
  if (value === undefined) return undefined;
  const risky = value === (options.riskWhen ?? true);
  return {
    key,
    level: risky ? (options.danger ? 'danger' : 'warn') : 'safe',
    name: riskLabelKey(key),
    value: value ? 'yes' : 'no',
  };
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function isRecentIsoDate(value: unknown, maxAgeDays: number): boolean | undefined {
  if (typeof value !== 'string' || !value) return undefined;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return undefined;
  const ageMs = Date.now() - timestamp;
  return ageMs >= 0 && ageMs <= maxAgeDays * 24 * 60 * 60 * 1000;
}

function normalizeRugCheckTransferFee(value: unknown): SolanaTransferFeeInfo | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  const pct = asNumber(record.pct ?? record.transferFee ?? record.current ?? record.currentFee);
  if (pct === undefined) return undefined;
  return {
    current: pct,
    next: pct,
    nextBlock: 0,
    showNext: false,
  };
}

function hasRugCheckTransferFeeExtension(value: unknown): boolean | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  const pct = asNumber(record.pct);
  const authority = isSetAddress(record.authority);
  if (pct !== undefined && pct > 0) return true;
  if (authority !== undefined) return authority;
  return pct === 0 ? false : undefined;
}

function normalizeRisks(value: unknown): SolanaRiskItem[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item): SolanaRiskItem | undefined => {
      if (!item || typeof item !== 'object') return undefined;
      const record = item as Record<string, unknown>;
      const name = String(record.name ?? record.title ?? record.risk ?? 'Risk');
      const rawValue = String(record.value ?? record.description ?? record.message ?? record.level ?? '');
      const key = inferSolanaRiskCheckKey(name);
      const level = riskLevelFromValue(record.level ?? record.severity ?? rawValue);
      return {
        key,
        level,
        name: key ? riskLabelKey(key) : name,
        value: rawValue || (level === 'safe' ? 'no' : 'yes'),
        description: typeof record.description === 'string' ? record.description : undefined,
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
  const token = nestedRecord(record, 'token');
  const tokenMeta = nestedRecord(record, 'tokenMeta');
  const tokenExtensions = nestedRecord(record, 'token_extensions');
  const transferFee = record.transferFee ?? tokenExtensions.transferFeeConfig;
  return {
    source: 'rugcheck',
    status: 'success',
    risks: [
      fixedRiskItem('creationNormal', readBoolean(token, ['isInitialized', 'is_initialized']), { riskWhen: false }),
      fixedRiskItem('tokenCanTransfer', booleanFromUnknown(tokenExtensions.nonTransferable) === undefined ? undefined : !booleanFromUnknown(tokenExtensions.nonTransferable), { riskWhen: false }),
      fixedRiskItem('tradingFrozen', readAddressPresence(token, ['freezeAuthority', 'freeze_authority'])),
      fixedRiskItem('metadataMutable', readBoolean(tokenMeta, ['mutable'])),
      fixedRiskItem('mintFunction', readAddressPresence(token, ['mintAuthority', 'mint_authority'])),
      fixedRiskItem('transferFeeExtension', hasRugCheckTransferFeeExtension(transferFee)),
      fixedRiskItem('newToken', readBoolean(record, ['isNew', 'is_new', 'newToken', 'new_token']) ?? isRecentIsoDate(record.detectedAt ?? record.createAt, 7)),
      fixedRiskItem('delegateExtension', readAddressPresence(asRecord(tokenExtensions.permanentDelegate), ['delegate', 'authority'])),
      fixedRiskItem('maliciousCreator', readBoolean(record, ['creatorMalicious', 'creator_malicious', 'is_malicious_creator']), { danger: true }),
      fixedRiskItem('closeFunction', readAddressPresence(nestedRecord(tokenExtensions, 'closeAuthority'), ['authority'])),
      fixedRiskItem('accountStateUpgradeable', readAddressPresence(nestedRecord(tokenExtensions, 'defaultAccountState'), ['authority'])),
      ...normalizeRisks(record.risks),
    ].filter((risk): risk is SolanaRiskItem => Boolean(risk)),
    totalHolders: asNumber(record.totalHolders ?? record.holder_count ?? record.total_holders),
    transferFee: normalizeRugCheckTransferFee(transferFee) ?? normalizeTransferFee(transferFee),
    scoreNormalised: asNumber(record.score_normalised ?? record.scoreNormalised),
    rugged: booleanFromUnknown(record.rugged),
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
    source: 'rugcheck',
    status: 'success',
    risks: [
      fixedRiskItem('creationNormal', readBoolean(record, ['creationNormal', 'token_creation_status_normal', 'tokenCreateNormal', 'is_token_create_normal']), { riskWhen: false }),
      fixedRiskItem('tokenCanTransfer', readBoolean(record, ['tokenCanTransfer', 'can_transfer', 'transferable', 'is_transferable']), { riskWhen: false }),
      fixedRiskItem('maliciousCreator', readBoolean(record, ['maliciousCreator', 'creator_malicious', 'is_malicious_creator']), { danger: true }),
      fixedRiskItem('externalProgram', readBoolean(record, ['externalProgram', 'external_program', 'has_external_program'])),
      fixedRiskItem('tradingFrozen', readBoolean(record, ['tradingFrozen', 'is_frozen', 'freezable', 'freeze_authority'])),
      fixedRiskItem('taxRateChangeable', readBoolean(record, ['taxRateChangeable', 'tax_rate_changeable', 'can_change_tax_rate'])),
      fixedRiskItem('taxAdjustable', readBoolean(record, ['taxAdjustable', 'tax_adjustable', 'can_adjust_tax'])),
      fixedRiskItem('interestMechanism', readBoolean(record, ['interestMechanism', 'interest_mechanism', 'has_interest'])),
      fixedRiskItem('interestRateChangeable', readBoolean(record, ['interestRateChangeable', 'interest_rate_changeable', 'can_change_interest_rate'])),
      fixedRiskItem('feeAuthority', readBoolean(record, ['feeAuthority', 'fee_authority', 'has_fee_authority'])),
      fixedRiskItem('transferFeeExtension', readBoolean(record, ['transferFeeExtension', 'transfer_fee_extension', 'has_transfer_fee_extension'])),
      fixedRiskItem('metadataMutable', readBoolean(record, ['metadataMutable', 'metadata_mutable', 'is_metadata_mutable'])),
      fixedRiskItem('mintFunction', readBoolean(record, ['mintable', 'mintFunction', 'mint_function', 'has_mint_authority'])),
      fixedRiskItem('closeFunction', readBoolean(record, ['closable', 'closeFunction', 'close_function', 'has_close_authority'])),
      fixedRiskItem('accountStateUpgradeable', readBoolean(record, ['accountStateUpgradeable', 'account_state_upgradable', 'default_account_state_upgradable'])),
      fixedRiskItem('balanceMutable', readBoolean(record, ['balanceMutable', 'balance_mutable_authority', 'can_change_balance'])),
      fixedRiskItem('externalProgramUpgradeable', readBoolean(record, ['externalProgramUpgradeable', 'external_program_upgradeable', 'is_external_program_upgradeable'])),
      fixedRiskItem('newToken', readBoolean(record, ['newToken', 'new_token', 'is_new'])),
      fixedRiskItem('revokeAuthority', readBoolean(record, ['revokeAuthority', 'revoke_authority', 'has_revoke_authority'])),
      fixedRiskItem('delegateExtension', readBoolean(record, ['delegateExtension', 'delegate_extension', 'has_delegate_extension'])),
      ...normalizeRisks(record.risks ?? record.risk_items ?? record.securityRisks),
    ].filter((risk): risk is SolanaRiskItem => Boolean(risk)),
    totalHolders: asNumber(record.totalHolders ?? record.holder_count ?? record.holders),
    transferFee: normalizeTransferFee(record.transferFee ?? record.transfer_fee),
  };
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
  const nonTransferable = readBoolean(token, ['non_transferable', 'nonTransferable']);
  const risks = [
    fixedRiskItem('creationNormal', Object.keys(token).length > 0 ? true : undefined, { riskWhen: false }),
    fixedRiskItem('tokenCanTransfer', nonTransferable === undefined ? undefined : !nonTransferable, { riskWhen: false }),
    fixedRiskItem('tradingFrozen', readBoolean(token, ['freezable', 'freeze_authority', 'freezeAuthority'])),
    fixedRiskItem('metadataMutable', readBoolean(token, ['metadata_mutable', 'metadataMutable'])),
    fixedRiskItem('mintFunction', readBoolean(token, ['mintable', 'mint_authority', 'mintAuthority'])),
    fixedRiskItem('closeFunction', readBoolean(token, ['closable', 'close_authority', 'closeAuthority'])),
    fixedRiskItem('accountStateUpgradeable', readBoolean(token, ['default_account_state_upgradable', 'defaultAccountStateUpgradable'])),
    fixedRiskItem('balanceMutable', readBoolean(token, ['balance_mutable_authority', 'balanceMutableAuthority'])),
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
  if (mint === SOL_NATIVE_TOKEN_ID || isNativeSolanaToken(mint) || isSolanaCommonToken(mint)) return [];
  const normalizedMint = normalizeSolanaMintForApi(mint);
  const rugcheckUrl = `https://api.rugcheck.xyz/v1/tokens/${encodeURIComponent(normalizedMint)}/report`;
  const goPlusUrl = `https://api.gopluslabs.io/api/v1/solana/token_security?contract_addresses=${encodeURIComponent(normalizedMint)}`;
  const muskcloudUrl = `${SOLANA_METADATA_BASE_URL}/swap/tokenSolanaSecurity2?contractAddresses=${encodeURIComponent(normalizedMint)}`;

  const [rugcheck, goplus] = await Promise.allSettled([
    fetchJson(fetcher, rugcheckUrl),
    fetchJson(fetcher, goPlusUrl),
  ]);

  const rugcheckReport = rugcheck.status === 'fulfilled'
    ? normalizeRugCheckReport(rugcheck.value)
    : await fetchJson(fetcher, muskcloudUrl)
      .then(normalizeMuskcloudReport)
      .catch((error) => sourceError('rugcheck', error));

  return [
    rugcheckReport,
    goplus.status === 'fulfilled' ? normalizeGoPlusReport(goplus.value, normalizedMint) : sourceError('goplus', goplus.reason),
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
  if (report.rugged) return { level: 'high', label: 'High risk' };
  if (report.risks.some((risk) => risk.level === 'danger')) return { level: 'high', label: 'High risk' };
  if (report.risks.some((risk) => risk.level === 'warn')) return { level: 'medium', label: 'Medium risk' };
  if (report.scoreNormalised !== undefined) {
    if (report.scoreNormalised >= 70) return { level: 'high', label: 'High risk' };
    if (report.scoreNormalised >= 40) return { level: 'medium', label: 'Medium risk' };
  }
  return { level: 'low', label: 'Low risk' };
}

export function summarizeSolanaRiskComparison(comparison: SolanaRiskComparison): SolanaRiskSummary {
  const levels = comparison.reports.map((report) => summarizeSolanaRiskSource(report).level);
  if (levels.includes('high')) return { level: 'high', label: 'High risk' };
  if (levels.includes('medium')) return { level: 'medium', label: 'Medium risk' };
  if (levels.includes('low')) return { level: 'low', label: 'Low risk' };
  return { level: 'unknown', label: 'Unknown' };
}
