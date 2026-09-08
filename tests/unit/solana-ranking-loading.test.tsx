import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SolanaSwapPage } from '../../src/ecosystems/solana/pages/SolanaSwapPage';
import { useSolanaQuote } from '../../src/ecosystems/solana/pages/use-solana-quote';
import { getSolanaCommonTokens } from '../../src/ecosystems/solana/domains/token-list';
import { useTokenRankingContent } from '../../src/shared/token-ranking/use-token-ranking-content';
import { globalRefreshScheduler } from '../../src/shared/scheduler/global-refresh-scheduler';
import type { SolanaQuoteRequest } from '../../src/ecosystems/solana/domains/quote';
import type { SolanaTrade } from '../../src/ecosystems/solana/domains/types';
import type { ActiveStaticTokenRankingItem } from '../../src/shared/static-data';

const mocks = vi.hoisted(() => ({ quote: vi.fn(), cached: vi.fn(), fresh: vi.fn() }));
vi.mock('../../src/ecosystems/solana/domains/quote', () => ({ fetchSolanaQuote: mocks.quote }));
vi.mock('../../src/ecosystems/solana/domains/static-data', () => ({
  loadCachedSolanaStaticTokens: async () => [], refreshSolanaStaticTokens: async () => [],
}));
vi.mock('../../src/shared/static-data/token-ranking-runtime', () => ({
  loadCachedActiveTokenRankings: mocks.cached, loadActiveTokenRankings: mocks.fresh,
}));
vi.mock('../../src/shared/static-data/banner-runtime', () => ({
  loadCachedActiveStaticBanner: async () => [], loadActiveStaticBanner: async () => [],
}));
const [sol,,usdt] = getSolanaCommonTokens();
const cached: ActiveStaticTokenRankingItem = {
  address: usdt.mint, symbol: 'USDT', logoUrl: '', description: 'Cached lineup', status: 'launched', visible: true,
};
const trade = (request: SolanaQuoteRequest): SolanaTrade => ({
  inputToken: request.inputToken, outputToken: request.outputToken,
  inputAmount: request.rawAmount, outputAmount: '1000000',
});
async function advance(ms: number) {
  // Flush render/effects between scheduler events, matching separate browser tasks.
  for (let elapsed = 0;elapsed < ms;elapsed += 100) {
    await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(100, ms - elapsed)); });
    await act(async () => { await vi.dynamicImportSettled(); });
  }
}
function renderPage() {
  render(<SolanaSwapPage
    walletAddress="11111111111111111111111111111111"
    connection={{ getBalance: async () => 1_000_000_000, getParsedTokenAccountsByOwner: async () => ({ value: [] }) } as never}
    themeMode="light"
    onThemeChange={() => undefined}
    onConnectWallet={() => undefined}
    onTransaction={() => undefined} />);
  fireEvent.input(document.querySelector<HTMLInputElement>('input[name="solana-swap-pay-amount"]')!, { target: { value: '0.1' } });
}
beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
  vi.stubGlobal('requestIdleCallback', (callback: () => void) => window.setTimeout(callback, 0));
  vi.stubGlobal('cancelIdleCallback', (id: number) => window.clearTimeout(id));
  mocks.quote.mockReset();
  mocks.cached.mockReset().mockResolvedValue([]);
  mocks.fresh.mockReset().mockResolvedValue([]);
});
afterEach(() => { cleanup(); globalRefreshScheduler.clearTasks(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('loads rankings during 1500ms quote refreshes with 600ms latency without aborting the slow refresh or hiding cached content', async () => {
  mocks.quote.mockImplementation((request: SolanaQuoteRequest) => new Promise<SolanaTrade>((resolve) => {
    setTimeout(() => resolve(trade(request)), 600);
  }));
  mocks.cached.mockResolvedValue([cached]);
  let finishRanking!: (items: ActiveStaticTokenRankingItem[]) => void;
  mocks.fresh.mockReturnValue(new Promise<ActiveStaticTokenRankingItem[]>((resolve) => { finishRanking = resolve; }));
  renderPage();
  await advance(600);
  expect(mocks.fresh).not.toHaveBeenCalled();
  await advance(1900);
  expect(mocks.quote.mock.calls.length).toBeGreaterThanOrEqual(2);
  expect(mocks.fresh).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Cached lineup')).toBeTruthy();
  const signal = mocks.fresh.mock.calls[0][0].signal as AbortSignal;
  await advance(7500);
  expect(mocks.quote.mock.calls.length).toBeGreaterThanOrEqual(6);
  expect(mocks.fresh).toHaveBeenCalledTimes(1);
  expect(signal.aborted).toBe(false);
  expect(screen.getByText('Cached lineup')).toBeTruthy();
  await act(async () => { finishRanking([{ ...cached, description: 'Fresh lineup' }]); });
  await advance(50);
  expect(screen.queryByText('Cached lineup')).toBeNull();
  expect(screen.getByText('Fresh lineup')).toBeTruthy();
});

it('bounds the first quote priority window on slow networks while the trade still waits for a valid quote', async () => {
  mocks.quote.mockReturnValue(new Promise(() => undefined));
  mocks.fresh.mockResolvedValue([cached]);
  renderPage();
  await advance(11900);
  expect(mocks.fresh).not.toHaveBeenCalled();
  await advance(1500);
  expect(mocks.fresh).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Cached lineup')).toBeTruthy();
  expect(screen.getByRole('button', { name: /正在寻找最优交易路径|Finding the best route/ }).hasAttribute('disabled')).toBe(true);
});

function SubmittingHarness({ submitting }: { submitting: boolean; }) {
  const { quoteCriticalWindowActive } = useSolanaQuote({
    payToken: sol, receiveToken: usdt, rawPayAmount: 1n, slippageBps: 500,
    autoSlippage: false, setReceiveAmount: () => undefined,
  });
  useTokenRankingContent(-1, usdt.mint, true, true, quoteCriticalWindowActive || submitting, 1200);
  return null;
}
it('keeps submission protection after the quote timeout and resumes rankings when submission ends', async () => {
  mocks.quote.mockReturnValue(new Promise(() => undefined));
  const { rerender } = render(<SubmittingHarness submitting />);
  await advance(15000);
  expect(mocks.cached).not.toHaveBeenCalled();
  expect(mocks.fresh).not.toHaveBeenCalled();
  rerender(<SubmittingHarness submitting={false} />);
  await advance(1300);
  expect(mocks.fresh).toHaveBeenCalledTimes(1);
});
