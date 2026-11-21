import type { ComponentChildren } from 'preact';
import type { SwapRiskLevel } from './RiskIndicatorView';

export interface SwapTokenView {
  id: string;
  symbol: string;
  decimals?: number;
  name?: string;
  logoUrl?: string;
  avatar?: ComponentChildren;
  addressLabel?: string;
  chainBadge?: string;
  imported?: boolean;
}

export interface SwapRiskView {
  level: SwapRiskLevel;
  label: string;
  loading?: boolean;
}

export interface TokenBalanceActionView {
  iconSrc: string;
  label: string;
  disabled?: boolean;
  busy?: boolean;
  feedback?: {
    message: string;
    tone: 'success' | 'error' | 'neutral';
  };
  onClick: () => void;
  onIntent?: () => void;
}

export interface TokenAmountFieldViewProps {
  label: string;
  name: string;
  amount: string;
  maxSignificantFractionDigits?: number;
  token?: SwapTokenView;
  balance?: string;
  hint?: string;
  usdText?: string;
  priceImpactText?: string;
  priceImpactLevel?: 'low' | 'medium' | 'high';
  risk?: SwapRiskView;
  readonly?: boolean;
  loading?: boolean;
  refreshing?: boolean;
  balanceAction?: TokenBalanceActionView;
  tokenSelectionDisabled?: boolean;
  tokenSelectionLabel?: string;
  onAmount: (value: string) => void;
  onIssue?: (invalid: boolean) => void;
  onAmountIntent?: () => void;
  onToken: () => void;
  onTokenIntent?: () => void;
  onOpenRisk?: () => void;
  onQuick?: (percent: number) => void;
}

export interface SwapPanelViewProps {
  title: string;
  pay: TokenAmountFieldViewProps;
  receive: TokenAmountFieldViewProps;
  recipientField?: ComponentChildren;
  submitAction: ComponentChildren;
  error?: string;
  details?: ComponentChildren;
  showDetails?: boolean;
  riskNotice?: ComponentChildren;
  onSwitchTokens: () => void;
  onSettings?: () => void;
  onOpenHistory?: () => void;
  onOpenChart?: () => void;
  onToggleRanking?: () => void;
  rankingVisible?: boolean;
}
