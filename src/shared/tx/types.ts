import type { ComponentChildren } from 'preact';

export type TxViewStatus = 'submitting' | 'submitted' | 'success' | 'failed';
export type TradeHistoryViewStatus = 'submitted' | 'success' | 'failed';

export interface TxNotificationView {
  id: string;
  status: TxViewStatus;
  title: string;
  updatedAt?: number;
  chainLabel?: string;
  chainIconSrc?: string;
  txId?: string;
  txIdLabel?: string;
  explorerUrl?: string;
  explorerIconSrc?: string;
  recipient?: string;
  recipientLabel?: string;
}

export interface TradeHistoryRecordView {
  id: string;
  status: TradeHistoryViewStatus;
  createdAt: number;
  title?: string;
  description?: ComponentChildren;
  tokenInSymbol?: string;
  tokenOutSymbol?: string;
  amountIn?: string;
  amountOut?: string;
  executionPriceTokenSymbol?: string;
  executionPriceSide?: 'buy' | 'sell';
  executionPriceUsd?: number;
  routeLabel?: string;
  routeContent?: ComponentChildren;
  chainLabel: string;
  chainIconSrc?: string;
  txId?: string;
  txIdLabel?: string;
  explorerUrl?: string;
  explorerIconSrc?: string;
  recipient?: string;
  recipientLabel?: string;
}
