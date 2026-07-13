export interface TransactionRecordStatistics {
  quantity: string;
  rank: string;
}

export interface RemoteTransactionRecord {
  hash: string;
  time: string;
  outSymbol: string;
  outQuantity: string;
  inSymbol: string;
  inQuantity: string;
}

export interface TransactionRecordPageResult {
  total: number;
  rows: RemoteTransactionRecord[];
}

export interface TransactionRecordRequest {
  chainId: number;
  address: string;
  signal?: AbortSignal;
}

export interface TransactionRecordPageRequest extends TransactionRecordRequest {
  page: number;
}

export interface TransactionRecordsClient {
  getStatistics(request: TransactionRecordRequest): Promise<TransactionRecordStatistics>;
  getPage(request: TransactionRecordPageRequest): Promise<TransactionRecordPageResult>;
}

export type TransactionRecordDirection = 'in' | 'out';

export interface TransactionRecordAmountView {
  id: string;
  symbol: string;
  amount: string;
  direction: TransactionRecordDirection;
}

export interface TransactionRecordRowView {
  id: string;
  dateTime: string;
  amounts: TransactionRecordAmountView[];
}
