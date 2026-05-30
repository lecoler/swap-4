import type { GoPlusSecurityPayload } from './goplus';

export type RiskSeverity = 'unknown' | 'low' | 'medium' | 'high' | 'critical';

export interface TokenRiskSummary {
  severity: RiskSeverity;
  flags: string[];
  buyTax?: string;
  sellTax?: string;
  trusted: boolean;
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
];

function isTrue(value: string | undefined): boolean {
  return value === '1' || value?.toLowerCase() === 'true';
}

function label(flag: keyof GoPlusSecurityPayload): string {
  const labels: Partial<Record<keyof GoPlusSecurityPayload, string>> = {
    is_honeypot: '疑似貔貅盘',
    is_blacklisted: '存在黑名单风险',
    cannot_buy: '可能无法买入',
    is_mintable: '可增发',
    is_proxy: '代理合约',
    transfer_pausable: '可暂停转账',
    hidden_owner: '隐藏所有者',
    is_anti_whale: '反巨鲸限制',
  };
  return labels[flag] ?? flag;
}

export function summarizeTokenRisk(payload: GoPlusSecurityPayload | null): TokenRiskSummary {
  if (!payload) {
    return { severity: 'unknown', flags: ['暂无第三方风险数据'], trusted: false };
  }

  const high = HIGH_FLAGS.filter((flag) => isTrue(payload[flag]));
  const medium = MEDIUM_FLAGS.filter((flag) => isTrue(payload[flag]));
  const flags = [...high, ...medium].map(label);
  const trusted = isTrue(payload.trust_list);

  let severity: RiskSeverity = 'low';
  if (high.length > 0) severity = 'critical';
  else if (medium.length >= 2) severity = 'high';
  else if (medium.length === 1) severity = 'medium';

  return {
    severity: trusted && severity !== 'critical' ? 'low' : severity,
    flags: flags.length ? flags : ['未发现主要风险标记'],
    buyTax: payload.buy_tax,
    sellTax: payload.sell_tax,
    trusted,
  };
}
