import { t } from '../../../../shared/i18n';
import type { GoPlusSecurityPayload } from './goplus';
import type { HoneypotIsHoneypotPayload } from './honeypot';

export type RiskSeverity = 'unknown' | 'low' | 'medium' | 'high' | 'critical';
export type RiskItemStatus = 'safe' | 'warning' | 'danger' | 'unknown';
type RiskWhen = 'yes' | 'no';
export type TokenRiskSourceId = 'goplus' | 'honeypot';
export type TokenRiskTaxFormat = 'fraction' | 'percent';

export interface TokenRiskItem {
  key: string;
  labelKey: string;
  descriptionKey: string;
  value: string;
  status: RiskItemStatus;
}

export interface TokenRiskSourceSummary {
  id: TokenRiskSourceId;
  status: 'success' | 'error';
  severity: RiskSeverity;
  flags: string[];
  buyTax?: string;
  sellTax?: string;
  taxFormat?: TokenRiskTaxFormat;
  simulationSuccess?: boolean;
  totalHolders?: string;
  trusted?: boolean;
  error?: string;
  items: TokenRiskItem[];
}

export interface TokenRiskSummary {
  severity: RiskSeverity;
  flags: string[];
  buyTax?: string;
  sellTax?: string;
  trusted: boolean;
  raw?: GoPlusSecurityPayload | null;
  items: TokenRiskItem[];
  sources?: TokenRiskSourceSummary[];
}

export const RISK_INDICATOR_LABELS: Record<RiskSeverity | 'loading', string> = {
  low: 'Low risk',
  medium: 'Attention',
  high: 'High risk',
  critical: 'High risk',
  unknown: 'Unchecked',
  loading: 'Checking',
};

const HIGH_FLAGS: Array<keyof GoPlusSecurityPayload> = [
  'is_honeypot',
  'is_blacklisted',
  'cannot_buy',
];

const MEDIUM_FLAGS: Array<keyof GoPlusSecurityPayload> = [
  'is_mintable',
  'is_proxy',
  'transfer_pausable',
  'hidden_owner',
  'is_anti_whale',
  'external_call',
  'cannot_sell_all',
  'trading_cooldown',
];

const RISK_ITEM_DEFINITIONS: Array<{
  key: keyof GoPlusSecurityPayload;
  labelKey: string;
  descriptionKey: string;
  riskWhen: RiskWhen;
  danger?: boolean;
}> = [
  { key: 'is_honeypot', labelKey: 'Honeypot token', descriptionKey: 'If a token is a honeypot, users may be able to buy it but cannot sell normally.', riskWhen: 'yes', danger: true },
  { key: 'cannot_buy', labelKey: 'Can buy', descriptionKey: 'If buying is restricted by the contract, users may not be able to buy this token through a DEX.', riskWhen: 'yes', danger: true },
  { key: 'cannot_sell_all', labelKey: 'Can sell all', descriptionKey: 'If the full balance cannot be sold, users may only sell part of their balance or the trade may fail.', riskWhen: 'yes' },
  { key: 'external_call', labelKey: 'External call risk', descriptionKey: 'The contract may depend on external contracts. If those contracts fail or are attacked, token behavior may be affected.', riskWhen: 'yes' },
  { key: 'is_blacklisted', labelKey: 'Blacklist function', descriptionKey: 'A blacklist function may restrict transfers or trades for selected addresses.', riskWhen: 'yes', danger: true },
  { key: 'is_whitelisted', labelKey: 'Whitelist function', descriptionKey: 'A whitelist function may allow only selected addresses to transfer or trade.', riskWhen: 'yes' },
  { key: 'is_anti_whale', labelKey: 'Anti-whale rule', descriptionKey: 'Anti-whale rules may limit trade size or wallet holdings and cause large trades to fail.', riskWhen: 'yes' },
  { key: 'trading_cooldown', labelKey: 'Trading cooldown', descriptionKey: 'A cooldown limits repeated trades and may block another buy or sell for a period of time.', riskWhen: 'yes' },
  { key: 'transfer_pausable', labelKey: 'Pausable transfer', descriptionKey: 'If transfers can be paused, the administrator may stop transfers or trading.', riskWhen: 'yes' },
  { key: 'is_mintable', labelKey: 'Mintable token', descriptionKey: 'Mintable supply can change over time and may affect token price and holders.', riskWhen: 'yes' },
  { key: 'is_open_source', labelKey: 'Open source', descriptionKey: 'Closed-source contracts are harder to review, making security risk harder to evaluate.', riskWhen: 'no' },
  { key: 'is_proxy', labelKey: 'Proxy contract', descriptionKey: 'Proxy contracts may allow logic upgrades, so behavior can change later.', riskWhen: 'yes' },
  { key: 'hidden_owner', labelKey: 'Hidden owner permission', descriptionKey: 'A hidden owner may keep privileged permissions that users cannot easily identify.', riskWhen: 'yes' },
  {
    key: 'can_take_back_ownership',
    labelKey: 'Can take back ownership',
    descriptionKey: 'Ownership may be reclaimed even after it appears to have been renounced.',
    riskWhen: 'yes',
  },
  { key: 'owner_change_balance', labelKey: 'Owner can change balance', descriptionKey: 'If the owner can change balances, user holdings may be increased or reduced unexpectedly.', riskWhen: 'yes' },
];

function isTrue(value: string | undefined): boolean {
  return value === '1' || value?.toLowerCase() === 'true';
}

function isFalse(value: string | undefined): boolean {
  return value === '0' || value?.toLowerCase() === 'false';
}

function normalizeValue(value: string | undefined): string {
  if (isTrue(value)) return 'yes';
  if (isFalse(value)) return 'no';
  return value ?? '-';
}

function riskItemStatus(value: string | undefined, riskWhen: RiskWhen, danger?: boolean): RiskItemStatus {
  if (value === undefined) return 'unknown';
  const risky = riskWhen === 'yes' ? isTrue(value) : isFalse(value);
  if (!risky) return 'safe';
  return danger ? 'danger' : 'warning';
}

function label(flag: keyof GoPlusSecurityPayload): string {
  const labels: Partial<Record<keyof GoPlusSecurityPayload, string>> = {
    is_honeypot: t('Possible honeypot'),
    is_blacklisted: t('Blacklist risk'),
    cannot_buy: t('May be unable to buy'),
    is_mintable: t('Mintable'),
    is_proxy: t('Proxy contract'),
    transfer_pausable: t('Transfer can be paused'),
    hidden_owner: t('Hidden owner'),
    is_anti_whale: t('Anti-whale limit'),
  };
  return labels[flag] ?? flag;
}

function errorSource(id: TokenRiskSourceId, error: unknown): TokenRiskSourceSummary {
  return {
    id,
    status: 'error',
    severity: 'unknown',
    flags: [t('No third-party risk data')],
    error: error instanceof Error ? error.message : t('Risk source unavailable'),
    items: [],
  };
}

export function summarizeGoPlusRiskError(error: unknown): TokenRiskSourceSummary {
  return errorSource('goplus', error);
}

export function summarizeHoneypotRiskError(error: unknown): TokenRiskSourceSummary {
  return errorSource('honeypot', error);
}

export function summarizeGoPlusRiskSource(payload: GoPlusSecurityPayload | null): TokenRiskSourceSummary {
  if (!payload) {
    return {
      id: 'goplus',
      status: 'success',
      severity: 'unknown',
      flags: [t('No third-party risk data')],
      trusted: false,
      items: [],
    };
  }

  const high = HIGH_FLAGS.filter((flag) => isTrue(payload[flag]));
  const medium = MEDIUM_FLAGS.filter((flag) => isTrue(payload[flag]));
  const flags = [...high, ...medium].map(label);
  const trusted = isTrue(payload.trust_list);
  const items = RISK_ITEM_DEFINITIONS.map((definition) => ({
    key: definition.key,
    labelKey: definition.labelKey,
    descriptionKey: definition.descriptionKey,
    value: normalizeValue(payload[definition.key]),
    status: riskItemStatus(payload[definition.key], definition.riskWhen, definition.danger),
  }));

  let severity: RiskSeverity = 'low';
  if (high.length > 0) severity = 'critical';
  else if (medium.length >= 2) severity = 'high';
  else if (medium.length === 1) severity = 'medium';

  return {
    id: 'goplus',
    status: 'success',
    severity: trusted && severity !== 'critical' ? 'low' : severity,
    flags: flags.length ? flags : [t('No major risk flags found')],
    buyTax: payload.buy_tax,
    sellTax: payload.sell_tax,
    taxFormat: 'fraction',
    trusted,
    items,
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

function normalizeBooleanValue(value: boolean | undefined): string {
  if (value === true) return 'yes';
  if (value === false) return 'no';
  return '-';
}

function booleanRiskItem(
  key: string,
  labelKey: string,
  descriptionKey: string,
  value: boolean | undefined,
  options: { riskWhen?: boolean; danger?: boolean } = {},
): TokenRiskItem {
  if (value === undefined) {
    return { key, labelKey, descriptionKey, value: '-', status: 'unknown' };
  }
  const risky = value === (options.riskWhen ?? true);
  return {
    key,
    labelKey,
    descriptionKey,
    value: normalizeBooleanValue(value),
    status: risky ? (options.danger ? 'danger' : 'warning') : 'safe',
  };
}

function countRiskItem(
  key: string,
  labelKey: string,
  descriptionKey: string,
  value: unknown,
  danger = false,
): TokenRiskItem | undefined {
  const count = asNumber(value);
  if (count === undefined) return undefined;
  return {
    key,
    labelKey,
    descriptionKey,
    value: count.toLocaleString(undefined, { maximumFractionDigits: 0 }),
    status: count > 0 ? (danger ? 'danger' : 'warning') : 'safe',
  };
}

function percentRiskItem(
  key: string,
  labelKey: string,
  descriptionKey: string,
  value: unknown,
): TokenRiskItem | undefined {
  const percent = asNumber(value);
  if (percent === undefined) return undefined;
  return {
    key,
    labelKey,
    descriptionKey,
    value: `${percent.toLocaleString(undefined, { maximumFractionDigits: 2 })}%`,
    status: percent >= 50 ? 'danger' : percent > 0 ? 'warning' : 'safe',
  };
}

function honeypotRiskSeverity(payload: HoneypotIsHoneypotPayload): RiskSeverity {
  if (payload.honeypotResult?.isHoneypot) return 'critical';
  const risk = payload.summary?.risk?.toLowerCase();
  const riskLevel = asNumber(payload.summary?.riskLevel);
  if (risk === 'honeypot') return 'critical';
  if (riskLevel !== undefined) {
    if (riskLevel >= 90) return 'critical';
    if (riskLevel >= 60) return 'high';
    if (riskLevel >= 20) return 'medium';
    return 'low';
  }
  if (risk === 'very_high' || risk === 'high') return 'high';
  if (risk === 'medium') return 'medium';
  if (risk === 'very_low' || risk === 'low') return 'low';
  return 'unknown';
}

function honeypotFlags(payload: HoneypotIsHoneypotPayload): string[] {
  const flags: string[] = [];
  if (payload.honeypotResult?.honeypotReason) {
    flags.push(`${t('Honeypot reason')}: ${payload.honeypotResult.honeypotReason}`);
  }
  if (payload.simulationSuccess === false && payload.simulationError) {
    flags.push(`${t('Simulation error')}: ${payload.simulationError}`);
  }
  for (const flag of payload.summary?.flags ?? []) {
    if (flag.description) flags.push(flag.description);
    else if (flag.flag) flags.push(flag.flag);
  }
  for (const flag of payload.flags ?? []) flags.push(flag);
  return flags.length ? flags : [t('No major risk flags found')];
}

function honeypotItems(payload: HoneypotIsHoneypotPayload): TokenRiskItem[] {
  return [
    booleanRiskItem(
      'honeypotStatus',
      'Honeypot token',
      'If a token is a honeypot, users may be able to buy it but cannot sell normally.',
      payload.honeypotResult?.isHoneypot,
      { danger: true },
    ),
    booleanRiskItem(
      'simulationSuccess',
      'Trade simulation succeeded',
      'Honeypot simulation checks whether a buy or sell path can complete. A failed simulation may indicate blocked trading or missing liquidity.',
      payload.simulationSuccess,
      { riskWhen: false },
    ),
    percentRiskItem(
      'transferTax',
      'Transfer tax',
      'Transfer tax is deducted during token transfers and may reduce received amount or block normal movement.',
      payload.simulationResult?.transferTax,
    ),
    booleanRiskItem(
      'contractOpenSource',
      'Open source',
      'Closed-source contracts are harder to review, making security risk harder to evaluate.',
      payload.contractCode?.openSource,
      { riskWhen: false },
    ),
    booleanRiskItem(
      'rootOpenSource',
      'Root contract open source',
      'Root contract source code should be available so the scanned token logic can be reviewed directly.',
      payload.contractCode?.rootOpenSource,
      { riskWhen: false },
    ),
    booleanRiskItem(
      'isProxy',
      'Proxy contract',
      'Proxy contracts may allow logic upgrades, so behavior can change later.',
      payload.contractCode?.isProxy,
    ),
    booleanRiskItem(
      'hasProxyCalls',
      'Proxy calls in path',
      'Delegate calls in the execution path can route behavior through upgradeable or external logic.',
      payload.contractCode?.hasProxyCalls,
    ),
    countRiskItem(
      'holderSellFailures',
      'Holder sell failures',
      'Holder analysis found wallets that could not sell during simulation.',
      payload.holderAnalysis?.failed,
    ),
    countRiskItem(
      'siphonedHolders',
      'Siphoned holders',
      'Siphoned holders may have had tokens moved without consent according to Honeypot holder analysis.',
      payload.holderAnalysis?.siphoned,
      true,
    ),
    countRiskItem(
      'highTaxWallets',
      'High-tax wallets',
      'High-tax wallets pay at least 50% tax when selling in Honeypot holder analysis.',
      payload.holderAnalysis?.highTaxWallets,
    ),
  ].filter((item): item is TokenRiskItem => Boolean(item));
}

export function summarizeHoneypotRiskSource(payload: HoneypotIsHoneypotPayload | null): TokenRiskSourceSummary {
  if (!payload) {
    return {
      id: 'honeypot',
      status: 'success',
      severity: 'unknown',
      flags: [t('No third-party risk data')],
      items: [],
    };
  }
  return {
    id: 'honeypot',
    status: 'success',
    severity: honeypotRiskSeverity(payload),
    flags: honeypotFlags(payload),
    buyTax: payload.simulationResult?.buyTax === undefined ? undefined : String(payload.simulationResult.buyTax),
    sellTax: payload.simulationResult?.sellTax === undefined ? undefined : String(payload.simulationResult.sellTax),
    taxFormat: 'percent',
    simulationSuccess: payload.simulationSuccess,
    totalHolders: payload.token?.totalHolders === undefined ? undefined : String(payload.token.totalHolders),
    items: honeypotItems(payload),
  };
}

const SEVERITY_RANK: Record<RiskSeverity, number> = {
  unknown: 0,
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

function mergeSeverity(left: RiskSeverity, right: RiskSeverity): RiskSeverity {
  return SEVERITY_RANK[left] >= SEVERITY_RANK[right] ? left : right;
}

export function summarizeTokenRiskSources(sources: TokenRiskSourceSummary[]): TokenRiskSummary {
  const successfulSources = sources.filter((source) => source.status === 'success');
  const severity = successfulSources.reduce<RiskSeverity>(
    (current, source) => mergeSeverity(current, source.severity),
    'unknown',
  );
  const flags = sources.flatMap((source) => source.flags);
  const goPlusSource = sources.find((source) => source.id === 'goplus');
  const firstSourceWithItems = sources.find((source) => source.items.length);

  return {
    severity,
    flags: flags.length ? flags : [t('No major risk flags found')],
    buyTax: goPlusSource?.buyTax,
    sellTax: goPlusSource?.sellTax,
    trusted: Boolean(goPlusSource?.trusted) && severity !== 'critical',
    raw: null,
    items: firstSourceWithItems?.items ?? [],
    sources,
  };
}

export function summarizeTokenRisk(payload: GoPlusSecurityPayload | null): TokenRiskSummary {
  const source = summarizeGoPlusRiskSource(payload);
  return {
    ...summarizeTokenRiskSources([source]),
    buyTax: payload?.buy_tax,
    sellTax: payload?.sell_tax,
    trusted: source.trusted ?? false,
    raw: payload,
    items: source.items,
  };
}
