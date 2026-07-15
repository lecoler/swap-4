import type { GoPlusSecurityPayload } from './goplus';

export type RiskSeverity = 'unknown' | 'low' | 'medium' | 'high' | 'critical';
export type RiskItemStatus = 'safe' | 'warning' | 'danger' | 'unknown';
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
