import { t } from '../../../../shared/i18n';
import type { GoPlusSecurityPayload } from './goplus';

export type RiskSeverity = 'unknown' | 'low' | 'medium' | 'high' | 'critical';
export type RiskItemStatus = 'safe' | 'warning' | 'danger' | 'unknown';
type RiskWhen = 'yes' | 'no';

export interface TokenRiskItem {
  key: keyof GoPlusSecurityPayload;
  labelKey: string;
  descriptionKey: string;
  value: string;
  status: RiskItemStatus;
}

export interface TokenRiskSummary {
  severity: RiskSeverity;
  flags: string[];
  buyTax?: string;
  sellTax?: string;
  trusted: boolean;
  raw?: GoPlusSecurityPayload | null;
  items: TokenRiskItem[];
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

export function summarizeTokenRisk(payload: GoPlusSecurityPayload | null): TokenRiskSummary {
  if (!payload) {
    return { severity: 'unknown', flags: [t('No third-party risk data')], trusted: false, raw: null, items: [] };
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
    severity: trusted && severity !== 'critical' ? 'low' : severity,
    flags: flags.length ? flags : [t('No major risk flags found')],
    buyTax: payload.buy_tax,
    sellTax: payload.sell_tax,
    trusted,
    raw: payload,
    items,
  };
}
