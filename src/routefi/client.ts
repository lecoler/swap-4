import type {
  ClientSession,
  ClientSessionRequest,
  FinalQuote,
  FinalQuoteRequest,
  PreviewQuote,
  PreviewRequest,
  Token,
} from './types';
import { RouteFiError } from './errors';

async function readJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  const data = text ? (JSON.parse(text) as unknown) : null;

  if (!response.ok) {
    const body = data as RouteFiErrorBody | null;
    throw new RouteFiError(readErrorMessage(body, response.status), response.status, readErrorCode(body));
  }

  return data as T;
}

interface RouteFiErrorBody {
  message?: unknown;
  error?: unknown;
  code?: unknown;
}

function readErrorMessage(body: RouteFiErrorBody | null, status: number): string {
  const candidates = [
    body?.message,
    typeof body?.error === 'object' && body.error ? (body.error as RouteFiErrorBody).message : undefined,
    body?.error,
  ];

  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) return candidate;
  }

  return `RouteFi request failed: ${status}`;
}

function readErrorCode(body: RouteFiErrorBody | null): string | undefined {
  const candidates = [
    body?.code,
    typeof body?.error === 'object' && body.error ? (body.error as RouteFiErrorBody).code : undefined,
  ];
  return candidates.find((candidate): candidate is string => typeof candidate === 'string');
}

interface RouteFiRequestOptions {
  signal?: AbortSignal;
}

export class RouteFiClient {
  private sessionToken: string | null = null;

  constructor(
    private readonly baseUrl: string,
    private readonly fetcher: typeof fetch = (input, init) => globalThis.fetch(input, init),
  ) {}

  async createClientSession(request: ClientSessionRequest): Promise<ClientSession> {
    const session = await this.post<ClientSession>('/v1/client-session', request);
    this.setSessionToken(session.sessionToken);
    return session;
  }

  setSessionToken(sessionToken: string | null | undefined): void {
    // session token 只作为请求头发送，不持久化到 localStorage。
    this.sessionToken = sessionToken ?? null;
  }

  async getTokens(chainId: number): Promise<Token[]> {
    const response = await this.get<Token[] | { tokens: Token[] }>(`/v1/tokens?chainId=${chainId}`);
    const tokens = Array.isArray(response) ? response : response.tokens;
    return tokens.map((token) => ({
      ...token,
      chainId: token.chainId ?? chainId,
      name: token.name ?? token.symbol,
    }));
  }

  previewSwap(request: PreviewRequest, options?: RouteFiRequestOptions): Promise<PreviewQuote> {
    return this.post('/v1/swap-preview', request, options);
  }

  getSignedMultihopQuote(request: FinalQuoteRequest, options?: RouteFiRequestOptions): Promise<FinalQuote> {
    return this.post('/v1/signed-multihop-quote', request, options);
  }

  private get<T>(path: string): Promise<T> {
    const headers: Record<string, string> = {};
    if (this.sessionToken) headers['X-RouteFi-Session'] = this.sessionToken;
    return this.request<T>(path, { method: 'GET', headers });
  }

  private post<T>(path: string, body: unknown, options?: RouteFiRequestOptions): Promise<T> {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (this.sessionToken) headers['X-RouteFi-Session'] = this.sessionToken;
    return this.request<T>(path, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: options?.signal,
    });
  }

  private async request<T>(path: string, init: RequestInit): Promise<T> {
    const response = await this.fetcher(`${this.baseUrl}${path}`, init);
    return readJson<T>(response);
  }
}
