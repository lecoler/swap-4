import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/preact';
import { setLocale } from '../../src/shared/i18n';
import { LimitPanel } from '../../src/ecosystems/evm/features/limit-orders/LimitPanel';
import { LimitOrderForm } from '../../src/ecosystems/evm/features/limit-orders/LimitOrderForm';
import { BSC_TOKEN_PROFILE } from '../../src/ecosystems/evm/config/profiles/bsc/tokens';
import { getTokenPrices } from '../../src/ecosystems/evm/features/swap/modes/swap-aggregator/market-prices';
import type { WalletState } from '../../src/ecosystems/evm/domains/wallet/wallet-types';
import { LIMIT_CONTRACT, orderDigest, orderFields, type OrderView, type PrepareRequest } from '../../src/ecosystems/evm/domains/limit-orders/client';
import { sendTxPayload, waitForSubmittedTxReceipt } from '../../src/ecosystems/evm/domains/wallet/transactions';
import { readFunding } from '../../src/ecosystems/evm/domains/limit-orders/workflow';
import { TxToast } from '../../src/ecosystems/evm/components/TxToast';
import { clearTxNotifications } from '../../src/ecosystems/evm/domains/tx/tx-notifications';

vi.mock('../../src/ecosystems/evm/features/swap/modes/swap-aggregator/market-prices', () => ({
  getTokenPrices: vi.fn(async (_chain: number, tokens: { address: string }[]) => Object.fromEntries(tokens.map((t) => [t.address, 1]))),
}));
vi.mock('../../src/ecosystems/evm/domains/limit-orders/workflow', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/ecosystems/evm/domains/limit-orders/workflow')>(), readFunding: vi.fn(),
}));
vi.mock('../../src/ecosystems/evm/domains/wallet/transactions', () => ({
  sendTxPayload: vi.fn(), waitForSubmittedTxReceipt: vi.fn(),
}));
afterEach(() => { cleanup(); clearTxNotifications(); vi.unstubAllGlobals(); vi.clearAllMocks(); setLocale('zh-CN'); });

it('keeps BNB on rejection or revert, and rechecks an unknown wrap receipt without resending', async () => {
  setLocale('en-US');
  const bnb = BSC_TOKEN_PROFILE.commonTokens.find((token) => token.symbol === 'BNB')!;
  const usdt = BSC_TOKEN_PROFILE.commonTokens.find((token) => token.symbol === 'USDT')!;
  const account = '0x4444444444444444444444444444444444444444' as const;
  const wallet: WalletState = { account, walletId: 'injected', chainId: 56, provider: {
    request: async <T,>({ method }: { method: string }) => (method === 'eth_chainId' ? '0x38' : [account]) as T,
  } };
  const onSelectWrappedPay = vi.fn();
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ chainId: 56, contract: LIMIT_CONTRACT, apiReady: false })));
  const panel = render(<LimitPanel wallet={wallet} tokens={[bnb, usdt]} tokenIn={bnb} tokenOut={usdt}
    onSelectWrappedPay={onSelectWrappedPay} payBalance="1" gasPriceWei="1000000000" slippageBps={100}
    protectionDetails={null} onQuoteAmount={vi.fn()} onBusy={vi.fn()} onWalletChange={vi.fn()}
    connectWallet={vi.fn()} onSelect={vi.fn()} onSwitch={vi.fn()} />);
  const pay = panel.getByLabelText('Pay') as HTMLInputElement;
  const wrap = panel.getByRole('button', { name: 'Wrap BNB to WBNB' }) as HTMLButtonElement;
  fireEvent.input(pay, { target: { value: '1' } });
  expect(wrap.disabled).toBe(true);
  fireEvent.click(panel.getByRole('button', { name: 'MAX' }));
  expect(pay.value).toBe('0.99988');
  fireEvent.input(pay, { target: { value: '0.02050' } });
  vi.mocked(sendTxPayload).mockRejectedValueOnce(Object.assign(new Error('Rejected'), { code: 4001 }));
  fireEvent.click(wrap);
  await panel.findByText('Wallet request rejected.');
  expect(onSelectWrappedPay).not.toHaveBeenCalled();
  const hash = ('0x' + 'ab'.repeat(32)) as `0x${string}`;
  vi.mocked(sendTxPayload).mockResolvedValueOnce(hash);
  vi.mocked(waitForSubmittedTxReceipt).mockRejectedValueOnce(Error('Receipt confirmation timed out'))
    .mockResolvedValueOnce({ status: 'reverted' });
  fireEvent.click(wrap);
  await panel.findByText('Wrap submitted. Check its status before trying again.');
  fireEvent.click(panel.getByRole('button', { name: 'Check wrap status' }));
  await panel.findByText('Transaction failed. Please retry.');
  expect(sendTxPayload).toHaveBeenCalledTimes(2);
  expect(waitForSubmittedTxReceipt).toHaveBeenCalledTimes(2);
  expect(waitForSubmittedTxReceipt).toHaveBeenLastCalledWith(wallet, hash);
  expect(onSelectWrappedPay).not.toHaveBeenCalled();
  expect(pay.value).toBe('0.02050');
});

it('leaves the FIST buy target blank until chosen, then uses its six-decimal price', async () => {
  setLocale('en-US');
  const usdt = BSC_TOKEN_PROFILE.commonTokens.find((token) => token.symbol === 'USDT')!;
  const fist = BSC_TOKEN_PROFILE.commonTokens.find((token) => token.symbol === 'FIST')!;
  vi.mocked(getTokenPrices).mockResolvedValueOnce({ [usdt.address]: 1, [fist.address]: 0.1234567891234567 });
  const form = render(<LimitOrderForm tokenIn={usdt} tokenOut={fist} slippageBps={0} protectionDetails={null} onWrapped={vi.fn()}
    loggedIn={false} ready onLogin={vi.fn()} onAccepted={vi.fn()} onUnauthorized={vi.fn()}
    onQuoteAmount={vi.fn()} onBusy={vi.fn()} onSelect={vi.fn()} onSwitch={vi.fn()} />);
  const target = form.getByLabelText('FIST buy target price') as HTMLInputElement;
  const market = form.getByRole('button', { name: 'Use market price' }) as HTMLButtonElement;
  await waitFor(() => expect(market.disabled).toBe(false));
  expect(target.value).toBe('');
  fireEvent.click(market);
  expect(target.value).toBe('0.123456');
  fireEvent.input(form.getByLabelText('Pay'), { target: { value: '1.23456' } });
  const receive = form.getByLabelText('Minimum received') as HTMLInputElement;
  expect(receive.value).toBe('10');

  fireEvent.input(target, { target: { value: target.value + '7' } });
  expect(target.value).toBe('0.123456');
  expect(target.getAttribute('aria-invalid')).toBe('true');
  fireEvent.input(target, { target: { value: target.value.slice(0, -1) } });
  expect(target.value).toBe('0.12345');
  expect(target.getAttribute('aria-invalid')).toBe('false');
  fireEvent.input(target, { target: { value: '' } });
  expect(target.value).toBe('');
  expect(receive.value).toBe('');
  fireEvent.click(form.getByRole('button', { name: 'Down 5%' }));
  expect(target.value).toBe('0.117283');
  fireEvent.click(form.getByRole('button', { name: 'Use market price' }));
  expect(target.value).toBe('0.123456');
  expect(receive.value).toBe('10');
});

it('prices the sold FIST and compares a matching quote with the exact minimum after slippage', async () => {
  setLocale('en-US');
  const tokenIn = BSC_TOKEN_PROFILE.commonTokens.find((token) => token.symbol === 'FIST')!;
  const tokenOut = BSC_TOKEN_PROFILE.commonTokens.find((token) => token.symbol === 'USDT')!;
  const props = { tokenIn, tokenOut, loggedIn: false, ready: true, onLogin: vi.fn(), onAccepted: vi.fn(), onUnauthorized: vi.fn(), onWrapped: vi.fn(),
    slippageBps: 0, protectionDetails: null, onQuoteAmount: vi.fn(), onBusy: vi.fn(), onSelect: vi.fn(), onSwitch: vi.fn() };
  const minOut = 99n * 10n ** 18n;
  const quote = { sourceId: 'external:swap-aggregator' as const, routeLabel: '', routeTokens: [], requestKey: 'sell', raw: {},
    inputAmount: '100000000', outputAmount: minOut.toString(), amountQuoteConfirmed: true, previewRequest: {
      chainId: 56, quoteSide: 'EXACT_INPUT' as const, feeMode: 'FROM_INPUT' as const, slippageBps: 0,
      tokenIn: tokenIn.address, tokenOut: tokenOut.address } };
  const form = render(<LimitOrderForm {...props} currentQuote={quote} />);
  const target = form.getByLabelText('FIST sell target price') as HTMLInputElement;
  await form.findByText('1 FIST = $1');
  expect(form.getByRole('heading', { name: 'Sell FIST · Buy USDT' })).toBeTruthy();
  expect(target.value).toBe('');
  fireEvent.click(form.getByRole('button', { name: 'Up 10%' }));
  expect(target.value).toBe('1.1');
  fireEvent.click(form.getByRole('button', { name: 'Use market price' }));
  fireEvent.input(form.getByLabelText('Pay'), { target: { value: '100' } });
  const warning = 'The current quote meets your minimum after slippage. This order may fill immediately.';
  expect(form.queryByText(warning)).toBeNull();
  form.rerender(<LimitOrderForm {...props} currentQuote={quote} slippageBps={100} />);
  expect(form.getByText(warning)).toBeTruthy();
  form.rerender(<LimitOrderForm {...props} currentQuote={{ ...quote, outputAmount: (minOut - 1n).toString() }} slippageBps={100} />);
  expect(form.queryByText(warning)).toBeNull();
  for (const stale of [undefined, { ...quote, inputAmount: '10' }, { ...quote, provisional: true, amountQuoteConfirmed: false },
    { ...quote, previewRequest: { ...quote.previewRequest, tokenOut: tokenIn.address } }]) {
    form.rerender(<LimitOrderForm {...props} currentQuote={stale} slippageBps={100} />);
    expect(form.queryByText(warning)).toBeNull();
    expect(form.getByText('Waiting for a current quote to check for an immediate fill.')).toBeTruthy();
  }
});

it('uses the selected quote for market prices and preserves manual precision when prices arrive', async () => {
  setLocale('en-US');
  const tokenIn = { chainId: 56, address: '0x1111111111111111111111111111111111111111' as const, symbol: 'USD', decimals: 6 };
  const tokenOut = { chainId: 56, address: '0x5f9dd0474eaa64eea2eeb70580ac1ea77df67777' as const, symbol: 'FUTURE', decimals: 18 };
  const props = { tokenIn, tokenOut, loggedIn: false, ready: true, onLogin: vi.fn(), onAccepted: vi.fn(), onUnauthorized: vi.fn(), onWrapped: vi.fn(),
    slippageBps: 0, protectionDetails: null, onQuoteAmount: vi.fn(), onBusy: vi.fn(), onSelect: vi.fn(), onSwitch: vi.fn() };
  vi.mocked(getTokenPrices).mockResolvedValueOnce({});
  const form = render(<LimitOrderForm {...props} />);
  const target = form.getByLabelText('FUTURE buy target price') as HTMLInputElement;
  const pay = form.getByLabelText('Pay') as HTMLInputElement;
  const receive = form.getByLabelText('Minimum received') as HTMLInputElement;
  const payBox = within(pay.closest('section')!);
  const receiveBox = within(receive.closest('section')!);
  expect(form.container.querySelector('.amount-usd')).toBeNull();
  fireEvent.input(target, { target: { value: '0.' } });
  expect(target.value).toBe('0.');
  fireEvent.input(target, { target: { value: '0.00050' } });
  fireEvent.input(pay, { target: { value: '25.123456' } });
  expect(receive.value).toBe('');
  expect(payBox.getByText('--', { selector: '.amount-usd' })).toBeTruthy();
  const priceQuote = { sourceId: 'external:swap-aggregator' as const, requestKey: 'selection', routeLabel: '', routeTokens: [], raw: {} };
  vi.mocked(getTokenPrices).mockResolvedValueOnce({ [tokenIn.address]: 1, [tokenOut.address]: 0.00048 });
  form.rerender(<LimitOrderForm {...props} priceQuote={priceQuote} />);
  await form.findByText('1 FUTURE = $0.00048');
  expect(getTokenPrices).toHaveBeenLastCalledWith(56, [tokenIn, tokenOut], { quoteResult: priceQuote });
  expect(target.value).toBe('0.00050');
  await waitFor(() => expect(receive.value).toBe('50246.912'));
  expect(payBox.getByText('$25.123456')).toBeTruthy();
  expect(receiveBox.getByText('$24.118518')).toBeTruthy();
  form.rerender(<LimitOrderForm {...props} priceQuote={priceQuote} slippageBps={100} />);
  expect(receive.value).toBe('49744.44288');
  fireEvent.input(receive, { target: { value: '40000' } });
  expect(pay.value).toBe('20.20202');
  expect(receive.value).toBe('40000');
  form.rerender(<LimitOrderForm {...props} priceQuote={priceQuote} />);
  expect(receiveBox.getByText('$19.2')).toBeTruthy();
  expect(payBox.getByText('$20')).toBeTruthy();
  expect(form.queryByText('Minimum order value is $20.')).toBeNull();
  fireEvent.input(receive, { target: { value: '39999' } });
  expect(form.getByText('Minimum order value is $20.')).toBeTruthy();
  for (const field of [target, receive]) {
    fireEvent.input(field, { target: { value: '0.123456789012345678' } });
    fireEvent.input(field, { target: { value: '0.1234567890123456789' } });
    expect(field.value).toBe('0.123456789012345678');
    expect(field.getAttribute('aria-invalid')).toBe('true');
  }
  fireEvent.click(form.getByRole('button', { name: 'Switch price token' }));
  const inverted = form.getByLabelText('USD sell target price') as HTMLInputElement;
  for (const field of [inverted, pay]) {
    fireEvent.input(field, { target: { value: '1.123456' } });
    fireEvent.input(field, { target: { value: '1.1234567' } });
    expect(field.value).toBe('1.123456');
    expect(field.getAttribute('aria-invalid')).toBe('true');
  }
});

it.each(['CANCELLED', 'FILLED'] as const)('logs in, approves, signs and reconciles a reported cancellation with final state %s', async (finalState) => {
  setLocale('en-US');
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
  const maker = '0x1111111111111111111111111111111111111111' as const;
  const tokenIn = { chainId: 56, address: '0x2222222222222222222222222222222222222222' as const, symbol: 'AAA', decimals: 6 };
  const tokenOut = { chainId: 56, address: '0x3333333333333333333333333333333333333333' as const, symbol: 'BBB', decimals: 18 };
  const targetSymbol = finalState === 'FILLED' ? 'BBB' : 'AAA';
  const targetUsd = finalState === 'FILLED' ? '0.800000000000000001' : '0.800000';
  const minAmountOut = finalState === 'FILLED' ? '30937499999999999962' : '19800000000000000000';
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
    if (path === '/auth/session' && init.method === 'DELETE') return new Response(null, { status: 204 });
    if (path === '/orders/prepare') {
      expect(body).toEqual({ tokenIn: tokenIn.address, tokenOut: tokenOut.address, amountIn: '25000000', minAmountOut, lifetimeDays: 1 } satisfies PrepareRequest);
      expect(new Headers(init.headers).get('Idempotency-Key')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      const order = { maker, tokenIn: tokenIn.address, tokenOut: tokenOut.address, amountIn: body.amountIn, minAmountOut: body.minAmountOut,
        createdAt: '1800000000', expiresAt: '1800086400', salt: '1', nonce: '0' };
      prepared = { order, orderHash: orderDigest(order), status: 'WAITING', chainStatus: 0, reason: null, updatedAt: Date.now(), lastServerCheckedAt: 0, transactions: [] };
      return Response.json({ ...prepared, prepareId: 'p1', prepareExpiresAt: String(Math.floor(Date.now() / 1000) + 300),
        approval: { token: tokenIn.address, amount: order.amountIn, spender: LIMIT_CONTRACT },
        typedData: { primaryType: 'Order', domain: { name: 'MuskLimitOrder', version: '2', chainId: 56, verifyingContract: LIMIT_CONTRACT }, types: { Order: orderFields }, message: order } });
    }
    if (path === '/orders' && init.method === 'POST') {
      expect(body).toEqual({ prepareId: 'p1', signature: '0xaabb' }); listed = prepared;
      if (finalState === 'FILLED') throw Error('Lost submit response');
      return Response.json(listed);
    }
    if (path === '/orders') {
      const status = new URL(url, 'https://local.test').searchParams.get('status');
      return Response.json({ items: listed && listed.status === status ? [listed] : [], nextCursor: '' });
    }
    if (listed && path === '/orders/' + listed.orderHash) return Response.json(listed);
    if (path === '/cancellation-reports' && listed) {
      expect(body).toEqual(finalState === 'CANCELLED' ? { transactionHash: tx } : { orderHash: listed.orderHash, transactionHash: tx });
      listed.status = 'CANCEL_PENDING'; return Response.json({ recorded: true, final: false });
    }
    throw Error(path);
  });
  vi.stubGlobal('fetch', http);
  const panelProps = { tokens: [tokenIn, tokenOut], tokenIn, tokenOut, onWalletChange: vi.fn(), onSelectWrappedPay: vi.fn(),
    slippageBps: 100, protectionDetails: null, onQuoteAmount: vi.fn(),
    connectWallet: vi.fn(), onSelect: vi.fn(), onSwitch: vi.fn(), onBusy: vi.fn() };
  const screen = render(<LimitPanel {...panelProps} wallet={wallet} />);
  render(<TxToast />);
  const login = screen.getByRole('button', { name: 'Sign in with wallet' }) as HTMLButtonElement;
  await waitFor(() => expect(login.disabled).toBe(false));
  fireEvent.click(login);
  await screen.findByRole('button', { name: 'Create limit order' });
  expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
  if (targetSymbol === 'AAA') fireEvent.click(screen.getByRole('button', { name: 'Switch price token' }));
  fireEvent.input(screen.getByLabelText(targetSymbol === 'AAA' ? 'AAA sell target price' : 'BBB buy target price'), { target: { value: targetUsd } });
  fireEvent.click(screen.getByRole('button', { name: 'Switch price token' }));
  fireEvent.input(screen.getByLabelText('Pay'), { target: { value: '25' } });
  const create = screen.getByRole('button', { name: 'Create limit order' }) as HTMLButtonElement;
  await waitFor(() => expect(create.disabled).toBe(false)); fireEvent.click(create);
  const dialog = await screen.findByRole('dialog', { name: 'Confirm limit order' });
  const expectedMinimum = (screen.getByLabelText('Minimum received') as HTMLInputElement).value;
  expect(within(dialog).getByText(expectedMinimum + ' BBB')).toBeTruthy();
  expect(within(dialog).getByText('1%')).toBeTruthy();
  screen.rerender(<LimitPanel {...panelProps} slippageBps={200} wallet={wallet} />);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Approve token' }));
  const sign = await screen.findByRole('button', { name: 'Sign and submit order' });
  expect(dialog.contains(sign)).toBe(true);
  expect(within(dialog).getByText('Allowance sufficient', { exact: false })).toBeTruthy();
  expect(within(dialog).getByText(expectedMinimum + ' BBB')).toBeTruthy();
  expect(methods).not.toContain('eth_signTypedData_v4');
  if (finalState === 'FILLED') {
    // The first click is on the ordinary sign button. A matching quote arrives during preflight.
    let finishFunding: (() => void) | undefined;
    vi.mocked(readFunding).mockImplementationOnce(() => new Promise((resolve) => {
      finishFunding = () => resolve({ needsApproval: false, allowance: 25000000n });
    }));
    fireEvent.click(sign);
    await waitFor(() => expect(finishFunding).toBeDefined());
    screen.rerender(<LimitPanel {...panelProps} wallet={wallet} slippageBps={200}
      currentQuote={{ sourceId: 'external:swap-aggregator', requestKey: 'current', routeLabel: '', routeTokens: [], raw: {},
        inputAmount: '25000000', outputAmount: minAmountOut, previewRequest: { chainId: 56, tokenIn: tokenIn.address,
          tokenOut: tokenOut.address, quoteSide: 'EXACT_INPUT', slippageBps: 100, feeMode: 'FROM_INPUT' } }} />);
    finishFunding!();
    const continueSign = await within(dialog).findByRole('button', { name: 'May fill immediately · Sign and submit order' }) as HTMLButtonElement;
    await waitFor(() => expect(continueSign.disabled).toBe(false));
    expect(methods).not.toContain('eth_signTypedData_v4');
    fireEvent.click(continueSign);
  } else {
    fireEvent.click(sign);
  }
  if (finalState === 'FILLED') fireEvent.click(await screen.findByRole('button', { name: 'Check submitted order' }));
  const notifications = within(await screen.findByRole('region', { name: 'On-chain transaction notifications' }));
  const accepted = await notifications.findByText('Order accepted');
  expect(accepted.closest('article')?.querySelector('a')).toBeNull();
  expect(screen.getAllByText('Order accepted')).toHaveLength(1);
  expect(notifications.getByText('Approval Transaction').closest('article')?.textContent).toContain('Success');
  expect(methods.filter((m) => m === 'eth_signTypedData_v4')).toHaveLength(1);
  if (finalState === 'CANCELLED') {
    const bulk = await screen.findByRole('button', { name: 'Cancel all orders' });
    expect(bulk.closest('header')).toBeTruthy();
    fireEvent.click(bulk);
  } else {
    fireEvent.click(await screen.findByRole('button', { name: /^Order details/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel limit order' }));
  }
  expect(sendTxPayload).toHaveBeenCalledTimes(1);
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm cancellation' }));
  await screen.findByText('Cancellation pending');
  const submitted = notifications.getByText('Cancellation transaction submitted').closest('article')!;
  expect(submitted.querySelector('a')?.href).toContain(tx);
  expect(submitted.textContent).toContain('Submitted');
  expect(sendTxPayload).toHaveBeenCalledTimes(2);
  expect(within(screen.getByRole('tabpanel')).queryByText('Cancelled')).toBeNull();
  listed!.status = finalState;
  if (finalState === 'FILLED') listed!.settlement = { inputDebited: '25000000', outputReceived: '32000000000000000000' };
  fireEvent.click(screen.getByRole('tab', { name: finalState === 'FILLED' ? 'Completed' : 'Cancelled' }));
  await within(screen.getByRole('tabpanel')).findByText(finalState === 'CANCELLED' ? 'Cancelled' : 'Filled');
  expect(within(screen.getByRole('tabpanel')).getByText(finalState === 'FILLED' ? '100%' : '0%')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /^Order details/ }));
  const detail = within(await screen.findByRole('region', { name: 'Order details' }));
  expect(detail.getByText('Target price').nextElementSibling?.textContent).toBe('$' + targetUsd + ' / ' + targetSymbol);
  if (finalState === 'FILLED') {
    await detail.findByText('32 BBB');
    expect(detail.getByText('Net received').nextElementSibling?.textContent).toContain('32 BBB');
  }
  const switchedWallet = finalState === 'FILLED' ? { ...wallet, account: tokenIn.address } : { ...wallet, provider: { ...wallet.provider } };
  screen.rerender(<LimitPanel {...panelProps} wallet={switchedWallet} />);
  await screen.findByRole('button', { name: 'Sign in with wallet' });
  expect(screen.queryByRole('button', { name: /^Order details/ })).toBeNull();
  expect(http.mock.calls.filter(([url, init]) => url.endsWith('/auth/session') && init?.method === 'DELETE')).toHaveLength(1);
  screen.rerender(<LimitPanel {...panelProps} wallet={wallet} />);
  await screen.findByRole('button', { name: 'Sign in with wallet' });
  expect(methods.filter((m) => m === 'personal_sign')).toHaveLength(1);
});
