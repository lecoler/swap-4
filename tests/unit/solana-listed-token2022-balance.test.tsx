import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SolanaSwapPage } from '../../src/ecosystems/solana/pages/SolanaSwapPage';
import { globalRefreshScheduler } from '../../src/shared/scheduler/global-refresh-scheduler';
import { writeSolanaCustomTokens } from '../../src/ecosystems/solana/domains/custom-token-writer';
import type { SolanaToken } from '../../src/ecosystems/solana/domains/types';

const fixture = vi.hoisted(() => ({
  token: {
    id: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgZGH',
    mint: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgZGH',
    symbol: 'LIST22',
    name: 'Listed Token 2022',
    decimals: 6,
  },
  classify: vi.fn(),
}));
vi.mock('../../src/ecosystems/solana/domains/static-data', () => ({
  loadCachedSolanaStaticTokens: async () => [fixture.token],
  refreshSolanaStaticTokens: async () => [fixture.token],
}));
vi.mock('../../src/ecosystems/solana/domains/mint-program', () => ({ isSolanaToken2022MintLite: fixture.classify }));
vi.mock('../../src/shared/static-data/token-ranking-runtime', () => ({
  loadCachedActiveTokenRankings: async () => [], loadActiveTokenRankings: async () => [],
}));
vi.mock('../../src/shared/static-data/banner-runtime', () => ({
  loadCachedActiveStaticBanner: async () => [], loadActiveStaticBanner: async () => [],
}));

const walletAddress = '11111111111111111111111111111111';
beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  fixture.classify.mockReset();
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
  vi.stubGlobal('requestIdleCallback', (callback: () => void) => window.setTimeout(callback, 0));
  vi.stubGlobal('cancelIdleCallback', (id: number) => window.clearTimeout(id));
});
afterEach(() => { cleanup(); globalRefreshScheduler.clearTasks(); vi.useRealTimers(); vi.unstubAllGlobals(); });

function createConnection() {
  return {
    getBalance: vi.fn(async () => 1_000_000_000),
    getParsedTokenAccountsByOwner: vi.fn(async (_owner, { programId }) => ({
      value: programId.toBase58().startsWith('Tokenz') ? [{
        account: { data: { parsed: { info: { mint: fixture.token.mint, tokenAmount: { amount: '42000000', decimals: 6 } } } } },
      }] : [],
    })),
  };
}
function showPage(connection: ReturnType<typeof createConnection>) {
  return render(<SolanaSwapPage
    walletAddress={walletAddress}
    connection={connection as never}
    themeMode="light"
    onThemeChange={() => undefined}
    onConnectWallet={() => undefined}
    onTransaction={() => undefined} />);
}
async function selectListedToken() {
  fireEvent.click(screen.getByRole('button', { name: 'SOL' }));
  await waitFor(() => expect(screen.getByText('LIST22')).toBeTruthy(), { timeout: 5_000 });
  fireEvent.click(screen.getByText('LIST22'));
}
const payBalance = () => document.querySelectorAll('.amount-box')[0]?.querySelector('.amount-balance-value')?.textContent;
const token2022Scans = (connection: ReturnType<typeof createConnection>) => connection.getParsedTokenAccountsByOwner.mock.calls
  .filter(([,{ programId }]) => programId.toBase58().startsWith('Tokenz')).length;

it('reads listed Token2022 balance and rereads it when selected mint ownership is confirmed', async () => {
  let resolveProgram!: (value: boolean) => void;
  fixture.classify.mockReturnValue(new Promise<boolean>((resolve) => { resolveProgram = resolve; }));
  const connection = createConnection();
  showPage(connection);
  await selectListedToken();
  await waitFor(() => expect(fixture.classify).toHaveBeenCalled());
  await waitFor(() => expect(payBalance()).toBe('42'));
  const scansBefore = token2022Scans(connection);
  await act(async () => { resolveProgram(true); await vi.dynamicImportSettled(); });
  await waitFor(() => expect(token2022Scans(connection)).toBeGreaterThan(scansBefore));
  expect(payBalance()).toBe('42');
});

it('keeps confirmed custom program ownership when the same mint also has a listed name', async () => {
  await writeSolanaCustomTokens(localStorage, walletAddress, [{ ...fixture.token, symbol: 'CUSTOM22', isToken2022: true } as SolanaToken]);
  const connection = createConnection();
  showPage(connection);
  await selectListedToken();
  await waitFor(() => expect(payBalance()).toBe('42'));
  expect(screen.getByRole('button', { name: 'LIST22' })).toBeTruthy();
  expect(fixture.classify).not.toHaveBeenCalled();
});

it('recovers program identification and unavailable Token2022 balances without reselecting or reloading', async () => {
  fixture.classify.mockRejectedValueOnce(new Error('Mint RPC unavailable')).mockResolvedValue(true);
  const connection = createConnection();
  const read = connection.getParsedTokenAccountsByOwner.getMockImplementation()!;
  let available = false;
  connection.getParsedTokenAccountsByOwner.mockImplementation(async (owner, filter) => {
    if (!available && filter.programId.toBase58().startsWith('Tokenz')) throw new Error('Balance RPC unavailable');
    return read(owner, filter);
  });
  const page = showPage(connection);
  await selectListedToken();
  await waitFor(() => expect(fixture.classify).toHaveBeenCalledTimes(1));
  expect(payBalance()).toBe('--');
  available = true;
  await waitFor(() => expect(payBalance()).toBe('42'), { timeout: 5_000 });
  await waitFor(() => expect(fixture.classify).toHaveBeenCalledTimes(2), { timeout: 5_000 });
  page.unmount();
  const calls = fixture.classify.mock.calls.length;
  vi.useFakeTimers();
  await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
  expect(fixture.classify).toHaveBeenCalledTimes(calls);
}, 12_000);
