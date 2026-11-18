import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/preact';
import { setLocale } from '../../src/shared/i18n';
import { LimitPanel } from '../../src/ecosystems/evm/features/limit-orders/LimitPanel';
import type { WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';
import { LIMIT_CONTRACT, orderDigest, orderFields, type OrderView, type PrepareRequest } from '../../src/ecosystems/evm/domains/limit-orders/client';
import { sendTxPayload, waitForSubmittedTxReceipt } from '../../src/ecosystems/evm/domains/wallet/transactions';
import { readFunding } from '../../src/ecosystems/evm/domains/limit-orders/workflow';

vi.mock('../../src/ecosystems/evm/features/swap/modes/swap-aggregator/market-prices', () => ({
  getTokenPrices: async (_chain: number, tokens: { address: string }[]) => Object.fromEntries(tokens.map((t) => [t.address, 1])),
}));
vi.mock('../../src/ecosystems/evm/domains/limit-orders/workflow', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/ecosystems/evm/domains/limit-orders/workflow')>(), readFunding: vi.fn(),
}));
vi.mock('../../src/ecosystems/evm/domains/wallet/transactions', () => ({
  sendTxPayload: vi.fn(), waitForSubmittedTxReceipt: vi.fn(),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); setLocale('zh-CN'); });

it.each(['CANCELLED', 'FILLED'] as const)('logs in, approves, signs and reconciles a reported cancellation with final state %s', async (finalState) => {
  setLocale('en-US');
  const maker = '0x1111111111111111111111111111111111111111' as const;
  const tokenIn = { chainId: 56, address: '0x2222222222222222222222222222222222222222' as const, symbol: 'AAA', decimals: 6 };
  const tokenOut = { chainId: 56, address: '0x3333333333333333333333333333333333333333' as const, symbol: 'BBB', decimals: 18 };
  let approved = false, listed: OrderView | undefined, prepared: OrderView | undefined;
  vi.mocked(readFunding).mockImplementation(async () => ({ needsApproval: !approved, allowance: 0n }));
  const tx = ('0x' + '22'.repeat(32)) as `0x${string}`;
  vi.mocked(sendTxPayload).mockResolvedValue(tx);
  vi.mocked(waitForSubmittedTxReceipt).mockImplementation(async () => { approved = true; return { status: 'success' }; });
  const methods: string[] = [];
  const wallet: WalletState = { walletId: 'injected', chainId: 56, account: maker,
    provider: { async request<T>({ method }: { method: string }) {
      methods.push(method);
      return ({ eth_accounts: [maker], eth_chainId: '0x38', personal_sign: '0x1234', eth_signTypedData_v4: '0xaabb' }[method]) as T;
    } } };
  const http = vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = new URL(url, 'https://local.test').pathname.slice('/api/v1'.length);
    const body = init.body && JSON.parse(init.body as string);
    if (path === '/config') return Response.json({ chainId: 56, contract: LIMIT_CONTRACT });
    if (path === '/status') return Response.json({ chainId: 56, ready: true, apiReady: true, executionReady: true, broadcastEnabled: true });
    if (path === '/auth/challenges') return Response.json({ maker, message: 'Login challenge', id: 'challenge', expiresAt: Date.now() / 1000 + 300 });
    if (path === '/auth/sessions') return Response.json({ maker, token: 'test-session', expiresAt: Date.now() / 1000 + 3600 });
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer test-session');
    if (path === '/orders/prepare') {
      expect(body).toMatchObject({ tokenIn: tokenIn.address, tokenOut: tokenOut.address, amountIn: '25000000', minAmountOut: '25000000000000000000', lifetimeDays: 1 } satisfies PrepareRequest);
      expect(new Headers(init.headers).get('Idempotency-Key')).toBeTruthy();
      const order = { maker, tokenIn: tokenIn.address, tokenOut: tokenOut.address, amountIn: body.amountIn, minAmountOut: body.minAmountOut,
        createdAt: '1800000000', expiresAt: '1800086400', salt: '1', nonce: '0' };
      prepared = { order, orderHash: orderDigest(order), status: 'WAITING', chainStatus: 0, reason: null, updatedAt: Date.now(), lastServerCheckedAt: 0, transactions: [] };
      return Response.json({ ...prepared, prepareId: 'p1', prepareExpiresAt: String(Math.floor(Date.now() / 1000) + 300),
        approval: { token: tokenIn.address, amount: order.amountIn, spender: LIMIT_CONTRACT },
        typedData: { primaryType: 'Order', domain: { name: 'MuskLimitOrder', version: '2', chainId: 56, verifyingContract: LIMIT_CONTRACT }, types: { Order: orderFields }, message: order } });
    }
    if (path === '/orders' && init.method === 'POST') {
      expect(body).toEqual({ prepareId: 'p1', signature: '0xaabb' }); listed = prepared; return Response.json(listed);
    }
    if (path === '/orders') return Response.json({ items: listed ? [listed] : [], nextCursor: '' });
    if (listed && path === '/orders/' + listed.orderHash) return Response.json(listed);
    if (path === '/cancellation-reports' && listed) {
      expect(body).toEqual({ orderHash: listed.orderHash, transactionHash: tx });
      listed.status = 'CANCEL_PENDING'; return Response.json({ recorded: true, final: false });
    }
    throw Error(path);
  });
  vi.stubGlobal('fetch', http);
  const screen = render(<LimitPanel wallet={wallet} tokens={[tokenIn, tokenOut]} tokenIn={tokenIn} tokenOut={tokenOut}
    onWalletChange={vi.fn()} connectWallet={vi.fn()} onSelect={vi.fn()} onSwitch={vi.fn()} onBusy={vi.fn()} />);
  await screen.findByText('Automatic execution enabled');
  fireEvent.click(screen.getByRole('button', { name: 'Sign in with wallet' }));
  await screen.findByRole('heading', { name: 'My orders' });
  fireEvent.input(screen.getByLabelText('Pay'), { target: { value: '25' } });
  const create = screen.getByRole('button', { name: 'Create limit order' }) as HTMLButtonElement;
  await waitFor(() => expect(create.disabled).toBe(false)); fireEvent.click(create);
  const dialog = await screen.findByRole('dialog', { name: 'Approve token' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Approve token' }));
  const sign = await screen.findByRole('button', { name: 'Sign and submit order' });
  expect(methods).not.toContain('eth_signTypedData_v4'); fireEvent.click(sign);
  await screen.findByText('Order accepted');
  expect(methods.filter((m) => m === 'eth_signTypedData_v4')).toHaveLength(1);
  fireEvent.click(await screen.findByRole('button', { name: 'Order details' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel limit order' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm cancellation' }));
  await screen.findByText('Cancellation pending');
  expect(sendTxPayload).toHaveBeenCalledTimes(2);
  expect(screen.queryByText('Cancelled')).toBeNull();
  listed!.status = finalState;
  if (finalState === 'FILLED') listed!.settlement = { inputDebited: '25000000', outputReceived: '27000000000000000000' };
  fireEvent.click(screen.getByRole('button', { name: 'Order details' }));
  await screen.findByText(finalState === 'CANCELLED' ? 'Cancelled' : 'Filled');
  if (finalState === 'FILLED') {
    fireEvent.click(screen.getByRole('button', { name: 'Order details' }));
    await screen.findByText(/Net received.*27 BBB/);
  }
});
