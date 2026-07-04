import { isNativeSolanaToken, normalizeSolanaMintForApi } from './address';
import { SOLANA_METADATA_BASE_URL, SOL_NATIVE_TOKEN_ID } from './config';
import { isSolanaCommonToken } from './token-list';

export type SolanaRiskSource = 'rugcheck' | 'goplus' | 'jupshield';
export type SolanaRiskCheckKey =
  | 'creationNormal'
  | 'tokenCanTransfer'
  | 'maliciousCreator'
  | 'notVerified'
  | 'lowLiquidity'
  | 'notSellable'
  | 'lowOrganicActivity'
  | 'veryLowTradingActivity'
  | 'highSupplyConcentration'
  | 'highSingleOwnership'
  | 'suspiciousDevActivity'
  | 'suspiciousTopHolderActivity'
  | 'tradingFrozen'
  | 'transferFeeExtension'
  | 'metadataMutable'
  | 'mintFunction'
  | 'closeFunction'
  | 'accountStateUpgradeable'
  | 'newToken'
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
  { key: 'notVerified', labelKey: 'Token is not verified' },
  { key: 'lowLiquidity', labelKey: 'Low liquidity' },
  { key: 'notSellable', labelKey: 'Token is not sellable' },
  { key: 'lowOrganicActivity', labelKey: 'Low organic activity' },
  { key: 'veryLowTradingActivity', labelKey: 'Very low trading activity' },
  { key: 'highSupplyConcentration', labelKey: 'High supply concentration' },
  { key: 'highSingleOwnership', labelKey: 'High single ownership' },
  { key: 'suspiciousDevActivity', labelKey: 'Suspicious developer activity' },
  { key: 'suspiciousTopHolderActivity', labelKey: 'Suspicious top holder activity' },
  { key: 'tradingFrozen', labelKey: 'Trading frozen' },
  { key: 'transferFeeExtension', labelKey: 'Transfer fee extension exists' },
  { key: 'metadataMutable', labelKey: 'Token metadata can be changed' },
  { key: 'mintFunction', labelKey: 'Mint function exists' },
  { key: 'closeFunction', labelKey: 'Close function exists' },
  { key: 'accountStateUpgradeable', labelKey: 'Account state can be upgraded' },
  { key: 'newToken', labelKey: 'New token' },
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
  if (text.includes('not verified') || text.includes('unverified')) return 'notVerified';
  if (text.includes('low liquidity') || text.includes('liquidity')) return 'lowLiquidity';
  if (text.includes('not sellable') || text.includes('unsellable')) return 'notSellable';
  if (text.includes('organic')) return 'lowOrganicActivity';
  if (text.includes('very low trading') || text.includes('low trading activity')) return 'veryLowTradingActivity';
  if (text.includes('supply concentration') || text.includes('concentrated supply')) return 'highSupplyConcentration';
  if (text.includes('single ownership') || text.includes('single owner')) return 'highSingleOwnership';
  if (text.includes('suspicious') && text.includes('dev')) return 'suspiciousDevActivity';
  if (text.includes('suspicious') && text.includes('holder')) return 'suspiciousTopHolderActivity';
  if (text.includes('mint')) return 'mintFunction';
  if (text.includes('freeze') || text.includes('frozen')) return 'tradingFrozen';
  if (text.includes('metadata')) return 'metadataMutable';
  if (text.includes('close')) return 'closeFunction';
  if (text.includes('default account') || text.includes('account state')) return 'accountStateUpgradeable';
  if (text.includes('non-transfer') || text.includes('transferable')) return 'tokenCanTransfer';
  if (text.includes('creator') || text.includes('malicious')) return 'maliciousCreator';
  if (text.includes('delegate')) return 'delegateExtension';
  if (text.includes('transfer fee') || text.includes('fee extension')) return 'transferFeeExtension';
  if (text.includes('new token') || text.includes('newly')) return 'newToken';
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
      fixedRiskItem('tradingFrozen', readBoolean(record, ['tradingFrozen', 'is_frozen', 'freezable', 'freeze_authority'])),
      fixedRiskItem('transferFeeExtension', readBoolean(record, ['transferFeeExtension', 'transfer_fee_extension', 'has_transfer_fee_extension'])),
      fixedRiskItem('metadataMutable', readBoolean(record, ['metadataMutable', 'metadata_mutable', 'is_metadata_mutable'])),
      fixedRiskItem('mintFunction', readBoolean(record, ['mintable', 'mintFunction', 'mint_function', 'has_mint_authority'])),
      fixedRiskItem('closeFunction', readBoolean(record, ['closable', 'closeFunction', 'close_function', 'has_close_authority'])),
      fixedRiskItem('accountStateUpgradeable', readBoolean(record, ['accountStateUpgradeable', 'account_state_upgradable', 'default_account_state_upgradable'])),
      fixedRiskItem('newToken', readBoolean(record, ['newToken', 'new_token', 'is_new'])),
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
  ].filter((risk): risk is SolanaRiskItem => Boolean(risk));
  return {
    source: 'goplus',
    status: 'success',
    risks,
    totalHolders: asNumber(token.holder_count ?? token.holders ?? token.totalHolders),
    transferFee: normalizeTransferFee(token.transfer_fee ?? token.transferFee),
  };
}

function jupShieldWarningKey(type: string): SolanaRiskCheckKey | undefined {
  const normalizedType = type.trim().toUpperCase();
  if (/^\d+(?:\.\d+)?%_TRANSFER_FEES$/.test(normalizedType) || normalizedType === '{}%_TRANSFER_FEES') return 'transferFeeExtension';
  switch (normalizedType) {
    case 'NOT_VERIFIED':
      return 'notVerified';
    case 'LOW_LIQUIDITY':
      return 'lowLiquidity';
    case 'NOT_SELLABLE':
      return 'notSellable';
    case 'LOW_ORGANIC_ACTIVITY':
      return 'lowOrganicActivity';
    case 'HAS_MINT_AUTHORITY':
      return 'mintFunction';
    case 'HAS_FREEZE_AUTHORITY':
      return 'tradingFrozen';
    case 'HAS_PERMANENT_DELEGATE':
      return 'delegateExtension';
    case 'NEW_LISTING':
      return 'newToken';
    case 'VERY_LOW_TRADING_ACTIVITY':
      return 'veryLowTradingActivity';
    case 'HIGH_SUPPLY_CONCENTRATION':
      return 'highSupplyConcentration';
    case 'NON_TRANSFERABLE':
      return 'tokenCanTransfer';
    case 'MUTABLE_TRANSFER_FEES':
      return 'transferFeeExtension';
    case 'SUSPICIOUS_DEV_ACTIVITY':
      return 'suspiciousDevActivity';
    case 'SUSPICIOUS_TOP_HOLDER_ACTIVITY':
      return 'suspiciousTopHolderActivity';
    case 'HIGH_SINGLE_OWNERSHIP':
      return 'highSingleOwnership';
    default:
      return undefined;
  }
}

function jupShieldWarningLevel(severity: unknown): SolanaRiskItemLevel {
  return String(severity ?? '').toLowerCase() === 'critical' ? 'danger' : 'warn';
}

function jupShieldWarningValue(type: string, key: SolanaRiskCheckKey): string {
  const transferFee = type.trim().toUpperCase().match(/^(\d+(?:\.\d+)?)%_TRANSFER_FEES$/);
  if (transferFee) return `${transferFee[1]}%`;
  if (key === 'tokenCanTransfer') return 'no';
  return 'yes';
}

function mergeRiskItemsByKey(items: SolanaRiskItem[]): SolanaRiskItem[] {
  const merged = new Map<string, SolanaRiskItem>();
  for (const item of items) {
    const key = item.key ?? item.name;
    const previous = merged.get(key);
    if (!previous) {
      merged.set(key, item);
      continue;
    }
    const level: SolanaRiskItemLevel = previous.level === 'danger' || item.level === 'danger' ? 'danger' : previous.level === 'warn' || item.level === 'warn' ? 'warn' : 'safe';
    const value = previous.value === item.value ? previous.value : previous.value === 'yes' || item.value === 'yes' ? 'yes' : `${previous.value}, ${item.value}`;
    const description = [previous.description, item.description].filter((text, index, list): text is string => typeof text === 'string' && text.length > 0 && list.indexOf(text) === index).join('\n');
    merged.set(key, {
      ...previous,
      level,
      value,
      description: description || undefined,
    });
  }
  return Array.from(merged.values());
}

function normalizeJupShieldReport(value: unknown, mint: string): SolanaRiskSourceReport {
  const record = asRecord(value);
  const warningsRecord = asRecord(record.warnings ?? asRecord(record.data).warnings);
  const normalizedMint = normalizeSolanaMintForApi(mint);
  const warnings = [warningsRecord[mint], warningsRecord[normalizedMint]]
    .find((item): item is unknown[] => Array.isArray(item)) ?? [];
  const risks = warnings
    .map((warning): SolanaRiskItem | undefined => {
      const warningRecord = asRecord(warning);
      const type = String(warningRecord.type ?? '');
      const key = jupShieldWarningKey(type);
      if (!key) return undefined;
      return {
        key,
        level: jupShieldWarningLevel(warningRecord.severity),
        name: riskLabelKey(key),
        value: jupShieldWarningValue(type, key),
        description: typeof warningRecord.message === 'string' ? warningRecord.message : undefined,
      };
    })
    .filter((item): item is SolanaRiskItem => Boolean(item));

  return {
    source: 'jupshield',
    status: 'success',
    risks: mergeRiskItemsByKey(risks),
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
  const jupShieldUrl = `https://lite-api.jup.ag/ultra/v1/shield?mints=${encodeURIComponent(normalizedMint)}`;
  const muskcloudUrl = `${SOLANA_METADATA_BASE_URL}/swap/tokenSolanaSecurity2?contractAddresses=${encodeURIComponent(normalizedMint)}`;

  const [rugcheck, goplus, jupshield] = await Promise.allSettled([
    fetchJson(fetcher, rugcheckUrl),
    fetchJson(fetcher, goPlusUrl),
    fetchJson(fetcher, jupShieldUrl),
  ]);

  const rugcheckReport = rugcheck.status === 'fulfilled'
    ? normalizeRugCheckReport(rugcheck.value)
    : await fetchJson(fetcher, muskcloudUrl)
      .then(normalizeMuskcloudReport)
      .catch((error) => sourceError('rugcheck', error));

  return [
    rugcheckReport,
    goplus.status === 'fulfilled' ? normalizeGoPlusReport(goplus.value, normalizedMint) : sourceError('goplus', goplus.reason),
    jupshield.status === 'fulfilled' ? normalizeJupShieldReport(jupshield.value, normalizedMint) : sourceError('jupshield', jupshield.reason),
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
