import type { ComponentChildren } from 'preact';

export interface SwapTokenView {
  id: string;
  symbol: string;
  name?: string;
  logoUrl?: string;
  addressLabel?: string;
  chainBadge?: string;
  imported?: boolean;
}

export interface TokenAmountFieldViewProps {
  label: string;
  name: string;
  amount: string;
  token?: SwapTokenView;
  balance?: string;
  readonly?: boolean;
  loading?: boolean;
  onAmount: (value: string) => void;
  onToken: () => void;
  onQuick?: (percent: number) => void;
}

export interface SwapPanelViewProps {
  title: string;
  pay: TokenAmountFieldViewProps;
  receive: TokenAmountFieldViewProps;
  submitText: string;
  submitDisabled?: boolean;
  submitLoading?: boolean;
  error?: string;
  details?: ComponentChildren;
  onSubmit: () => void;
  onSwitchTokens: () => void;
  onSettings?: () => void;
  onOpenHistory?: () => void;
  onOpenChart?: () => void;
}
