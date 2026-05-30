import type {
  ClientSession,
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
    const body = data as { message?: string; error?: string; code?: string } | null;
    throw new RouteFiError(
      body?.message || body?.error || `RouteFi request failed: ${response.status}`,
      response.status,
      body?.code,
    );
  }

  return data as T;
}

export class RouteFiClient {
  constructor(
    private readonly baseUrl: string,
    private readonly fetcher: typeof fetch = (input, init) => globalThis.fetch(input, init),
  ) {}

  createClientSession(): Promise<ClientSession> {
    return this.post('/v1/client-session', {});
  }

  getTokens(chainId: number): Promise<Token[]> {
    return this.get(`/v1/tokens?chainId=${chainId}`);
  }

  previewSwap(request: PreviewRequest): Promise<PreviewQuote> {
    return this.post('/v1/swap-preview', request);
  }

  getSignedMultihopQuote(request: FinalQuoteRequest): Promise<FinalQuote> {
    return this.post('/v1/signed-multihop-quote', request);
  }

  private get<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: 'GET' });
  }

  private post<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  private async request<T>(path: string, init: RequestInit): Promise<T> {
    const response = await this.fetcher(`${this.baseUrl}${path}`, init);
    return readJson<T>(response);
  }
}
