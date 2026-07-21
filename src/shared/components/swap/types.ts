import type { ComponentChildren } from 'preact';
import type { SwapRiskLevel } from './RiskIndicatorView';

export interface SwapTokenView {
  id: string;
  symbol: string;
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

export interface TokenAmountFieldViewProps {
  label: string;
  name: string;
  amount: string;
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
  onAmount: (value: string) => void;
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
  submitText: string;
  submitDisabled?: boolean;
  submitLoading?: boolean;
  submitWarning?: boolean;
  submitAction?: ComponentChildren;
  error?: string;
  details?: ComponentChildren;
  showDetails?: boolean;
  onSubmit: () => void;
  onSwitchTokens: () => void;
  onSettings?: () => void;
  onOpenHistory?: () => void;
  onOpenChart?: () => void;
  onToggleRanking?: () => void;
  rankingVisible?: boolean;
}
