import type {
  RemoteTransactionRecord,
  TransactionRecordPageRequest,
  TransactionRecordPageResult,
  TransactionRecordRequest,
  TransactionRecordStatistics,
  TransactionRecordsClient,
} from './types';

const DEFAULT_TRANSACTION_RECORDS_BASE_URL = 'https://swapdata.muskcloud.club';

export const TRANSACTION_RECORDS_PAGE_SIZE = 10;

export interface TransactionRecordsClientOptions {
  baseUrl?: string;
  fetcher?: typeof fetch;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Invalid transaction records ${field}`);
  }
  return value;
}

function readNumericText(value: unknown, field: string): string {
  if (typeof value === 'string' && value.trim().length > 0) return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  throw new Error(`Invalid transaction records ${field}`);
}

function parseStatistics(body: Record<string, unknown>): TransactionRecordStatistics {
  const data = body.data;
  if (!isObject(data) || !isObject(data.ranking)) {
    throw new Error('Invalid transaction records ranking');
  }
  return {
    quantity: readNumericText(data.ranking.quantity, 'quantity'),
    rank: readNumericText(data.ranking.rank, 'rank'),
  };
}

function parseRow(value: unknown): RemoteTransactionRecord {
  if (!isObject(value)) throw new Error('Invalid transaction records row');
  return {
    hash: readNonEmptyString(value.hash, 'hash'),
    time: readNonEmptyString(value.time, 'time'),
    outSymbol: readNonEmptyString(value.outSymbol, 'outSymbol'),
    outQuantity: readNumericText(value.outQuantity, 'outQuantity'),
    inSymbol: readNonEmptyString(value.inSymbol, 'inSymbol'),
    inQuantity: readNumericText(value.inQuantity, 'inQuantity'),
  };
}

function parsePage(body: Record<string, unknown>): TransactionRecordPageResult {
  if (typeof body.total !== 'number' || !Number.isSafeInteger(body.total) || body.total < 0) {
    throw new Error('Invalid transaction records total');
  }
  if (!Array.isArray(body.rows)) throw new Error('Invalid transaction records rows');
  return {
    total: body.total,
    rows: body.rows.map(parseRow),
  };
}

async function readResponse(response: Response): Promise<Record<string, unknown>> {
  if (!response.ok) throw new Error(`Transaction records request failed with HTTP ${response.status}`);
  const body = await response.json() as unknown;
  if (!isObject(body)) throw new Error('Invalid transaction records response');
  if (body.code !== 200) {
    const msg = typeof body.msg === 'string' && body.msg.trim() ? body.msg : undefined;
    const fallbackError = typeof body.error === 'string' && body.error.trim() ? body.error : undefined;
    const detail = msg ?? fallbackError;
    const suffix = detail ? `: ${detail}` : '';
    throw new Error(`Transaction records request failed${suffix}`);
  }
  return body;
}

function createRequestUrl(
  baseUrl: string,
  path: string,
  request: TransactionRecordRequest,
  page?: number,
): URL {
  const url = new URL(path, baseUrl);
  const searchParams = new URLSearchParams({
    chainId: String(request.chainId),
    address: request.address,
    type: 'all',
  });
  if (page !== undefined) {
    searchParams.set('pageNum', String(page));
    searchParams.set('pageSize', String(TRANSACTION_RECORDS_PAGE_SIZE));
  }
  url.search = searchParams.toString();
  return url;
}

export function createTransactionRecordsClient(
  options: TransactionRecordsClientOptions = {},
): TransactionRecordsClient {
  const baseUrl = options.baseUrl ?? DEFAULT_TRANSACTION_RECORDS_BASE_URL;
  const fetcher = options.fetcher ?? ((input, init) => globalThis.fetch(input, init));

  return {
    async getStatistics(request) {
      const url = createRequestUrl(baseUrl, '/swap/getAddressStatistics', request);
      const response = await fetcher(url, { method: 'GET', signal: request.signal });
      return parseStatistics(await readResponse(response));
    },

    async getPage(request: TransactionRecordPageRequest) {
      const url = createRequestUrl(baseUrl, '/swap/getAddressSwapData', request, request.page);
      const response = await fetcher(url, { method: 'GET', signal: request.signal });
      return parsePage(await readResponse(response));
    },
  };
}

// 后端迁移期间停用页面 HTTP 查询；迁移完成后在此恢复远程客户端。
const defaultClient: TransactionRecordsClient = {
  async getStatistics() {
    return { quantity: '', rank: '' };
  },
  async getPage() {
    return { total: 0, rows: [] };
  },
};

export function getDefaultTransactionRecordsClient(): TransactionRecordsClient {
  return defaultClient;
}
