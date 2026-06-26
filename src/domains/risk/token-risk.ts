import { t } from '../../shared/i18n';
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
  { key: 'is_honeypot', labelKey: 'risk.items.isHoneypot.label', descriptionKey: 'risk.items.isHoneypot.description', riskWhen: 'yes', danger: true },
  { key: 'cannot_buy', labelKey: 'risk.items.cannotBuy.label', descriptionKey: 'risk.items.cannotBuy.description', riskWhen: 'yes', danger: true },
  { key: 'cannot_sell_all', labelKey: 'risk.items.cannotSellAll.label', descriptionKey: 'risk.items.cannotSellAll.description', riskWhen: 'yes' },
  { key: 'external_call', labelKey: 'risk.items.externalCall.label', descriptionKey: 'risk.items.externalCall.description', riskWhen: 'yes' },
  { key: 'is_blacklisted', labelKey: 'risk.items.isBlacklisted.label', descriptionKey: 'risk.items.isBlacklisted.description', riskWhen: 'yes', danger: true },
  { key: 'is_whitelisted', labelKey: 'risk.items.isWhitelisted.label', descriptionKey: 'risk.items.isWhitelisted.description', riskWhen: 'yes' },
  { key: 'is_anti_whale', labelKey: 'risk.items.isAntiWhale.label', descriptionKey: 'risk.items.isAntiWhale.description', riskWhen: 'yes' },
  { key: 'trading_cooldown', labelKey: 'risk.items.tradingCooldown.label', descriptionKey: 'risk.items.tradingCooldown.description', riskWhen: 'yes' },
  { key: 'transfer_pausable', labelKey: 'risk.items.transferPausable.label', descriptionKey: 'risk.items.transferPausable.description', riskWhen: 'yes' },
  { key: 'is_mintable', labelKey: 'risk.items.isMintable.label', descriptionKey: 'risk.items.isMintable.description', riskWhen: 'yes' },
  { key: 'is_open_source', labelKey: 'risk.items.isOpenSource.label', descriptionKey: 'risk.items.isOpenSource.description', riskWhen: 'no' },
  { key: 'is_proxy', labelKey: 'risk.items.isProxy.label', descriptionKey: 'risk.items.isProxy.description', riskWhen: 'yes' },
  { key: 'hidden_owner', labelKey: 'risk.items.hiddenOwner.label', descriptionKey: 'risk.items.hiddenOwner.description', riskWhen: 'yes' },
  {
    key: 'can_take_back_ownership',
    labelKey: 'risk.items.canTakeBackOwnership.label',
    descriptionKey: 'risk.items.canTakeBackOwnership.description',
    riskWhen: 'yes',
  },
  { key: 'owner_change_balance', labelKey: 'risk.items.ownerChangeBalance.label', descriptionKey: 'risk.items.ownerChangeBalance.description', riskWhen: 'yes' },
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
    is_honeypot: t('risk.flags.honeypot'),
    is_blacklisted: t('risk.flags.blacklisted'),
    cannot_buy: t('risk.flags.cannotBuy'),
    is_mintable: t('risk.flags.mintable'),
    is_proxy: t('risk.flags.proxy'),
    transfer_pausable: t('risk.flags.transferPausable'),
    hidden_owner: t('risk.flags.hiddenOwner'),
    is_anti_whale: t('risk.flags.antiWhale'),
  };
  return labels[flag] ?? flag;
}

export function summarizeTokenRisk(payload: GoPlusSecurityPayload | null): TokenRiskSummary {
  if (!payload) {
    return { severity: 'unknown', flags: [t('risk.flags.noData')], trusted: false, raw: null, items: [] };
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
    flags: flags.length ? flags : [t('risk.flags.noMajor')],
    buyTax: payload.buy_tax,
    sellTax: payload.sell_tax,
    trusted,
    raw: payload,
    items,
  };
}
