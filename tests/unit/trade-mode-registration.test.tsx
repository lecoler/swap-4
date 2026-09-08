import { act, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createQuoteSourceRegistry } from '../../src/ecosystems/evm/domains/quotes/quote-source-registry';
import type { QuoteRequestContext, QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import { registerTradeMode } from '../../src/ecosystems/evm/features/swap/modes/register-trade-mode';
import { ModeTradeButton } from '../../src/ecosystems/evm/features/swap/modes/ModeTradeButton';
import type { TradeMode } from '../../src/ecosystems/evm/features/swap/modes/types';
import { SwapSubmitAction, type SwapSubmitActionProps } from '../../src/ecosystems/evm/features/swap/components/submit/SwapSubmitAction';
import { getSwapQuoteRegistry } from '../../src/ecosystems/evm/features/swap/modes/quote-registry';
import { buildFinalQuoteForSource } from '../../src/ecosystems/evm/features/swap/page/swap-final-quote-runtime';
import { quoteAllowanceSpender } from '../../src/ecosystems/evm/features/swap/page/swap-allowance-readiness';
import { SwapTradeDetailsView } from '../../src/shared/components/swap/SwapTradeDetailsView';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';

const tokenIn: Token = { chainId: 1, address: '0x0000000000000000000000000000000000000000', decimals: 18, symbol: 'ETH' };
const tokenOut: Token = { ...tokenIn, address: '0x1111111111111111111111111111111111111111', symbol: 'OUT' };
const spender = '0x2222222222222222222222222222222222222222' as const;
const context: QuoteRequestContext = { chainId: 1, inputToken: tokenIn, outputToken: tokenOut,
  account: spender, payAmount: '1', receiveAmount: '', quoteSide: 'exactIn', slippageBps: 100,
  feeMode: 'FROM_INPUT', feeConfigVersion: '1' };
const result: QuoteResult = { sourceId: 'external:fixture', requestKey: 'fixture', inputAmount: '1', outputAmount: '2',
  routeLabel: 'Fixture', routeTokens: [tokenIn.address, tokenOut.address], raw: { opaque: true },
  presentation: { market: 'ordinary', executionKind: 'onchain', revision: '1', approvalSpender: spender } };
const props: SwapSubmitActionProps = { input: { quote: { status: 'ready' }, submitAttemptPhase: 'idle',
  tokenIn, tokenOut, payAmount: '1', payBalance: '10', walletConnected: true },
  onSubmit: vi.fn(), approval: { kind: 'not-applicable' }, allowanceFlowEnabled: false,
  gasSavingEnabled: false, tokenSymbol: 'ETH', onResetApproval: vi.fn(), onApprove: vi.fn() };

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('external trade mode contract', () => {
  it('uses the existing registry, common validation, view and execution adapter without a built-in engine identity', async () => {
    const submit = vi.fn(async () => undefined);
    const finalQuote = { finalQuoteId: 'fixture', needApprove: false, swapTx: { to: spender, data: '0x' as const } };
    const buildFinalQuote = vi.fn(async () => finalQuote);
    const loader = vi.fn(async (): Promise<TradeMode> => ({ TradeButton: SwapSubmitAction, submit }));
    const source = registerTradeMode({ id: 'external:fixture', name: 'Fixture', priority: 1,
      supports: () => true, quote: vi.fn(async () => result), execution: { buildFinalQuote } }, loader);
    const registry = createQuoteSourceRegistry([() => source]);
    vi.spyOn(getSwapQuoteRegistry(), 'get').mockImplementation(registry.get);
    expect(await registry.select(context)).toBe(source);
    const quote = await source.quote(context, { requestKey: 'fixture' });
    expect(quoteAllowanceSpender(quote)).toBe(spender);
    await expect(buildFinalQuoteForSource({ chainId: 1, quote, inputToken: tokenIn, outputToken: tokenOut,
      account: spender, approvalMode: 'exact' }, registry)).resolves.toBe(finalQuote);
    const view = render(<><ModeTradeButton {...props} sourceId={source.id} />
      <SwapTradeDetailsView priceText="Fixture price" slippageText="1%" expanded
        route={{ label: 'Route', content: quote.routeLabel }} /></>);
    await waitFor(() => expect(screen.getByRole('button', { name: '交易' }).hasAttribute('disabled')).toBe(false));
    expect(screen.getByText('Fixture price')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '交易' }));
    expect(props.onSubmit).toHaveBeenCalledOnce();
    view.rerender(<ModeTradeButton {...props} input={{ ...props.input, payAmount: '20' }} sourceId={source.id} />);
    await waitFor(() => expect(screen.getByRole('button', { name: '余额不足' }).hasAttribute('disabled')).toBe(true));
    expect(loader).toHaveBeenCalledOnce();
    expect(buildFinalQuote).toHaveBeenCalledOnce();
  });

  it('ignores a late button module from the previous mode', async () => {
    let resolveOld!: (value: TradeMode) => void;
    const pending = new Promise<TradeMode>((resolve) => { resolveOld = resolve; });
    const mode = (text: string): TradeMode => ({ TradeButton: () => <button>{text}</button>, submit: vi.fn() });
    const old = registerTradeMode({ id: 'external:old', name: 'Old', priority: 1, supports: () => true, quote: vi.fn() }, () => pending);
    const next = registerTradeMode({ id: 'external:next', name: 'Next', priority: 1, supports: () => true, quote: vi.fn() }, async () => mode('Next mode'));
    const registry = createQuoteSourceRegistry([() => old, () => next]);
    vi.spyOn(getSwapQuoteRegistry(), 'get').mockImplementation(registry.get);
    const view = render(<ModeTradeButton {...props} sourceId={old.id} />);
    await waitFor(() => expect(getSwapQuoteRegistry().get).toHaveBeenCalledWith(old.id));
    view.rerender(<ModeTradeButton {...props} sourceId={next.id} />);
    await screen.findByRole('button', { name: 'Next mode' });
    resolveOld(mode('Old mode'));
    await pending;
    await Promise.resolve();
    expect(screen.queryByRole('button', { name: 'Old mode' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Next mode' })).toBeTruthy();
  });

  it('keeps the same mode button mounted through amount and quote refreshes', async () => {
    const TradeButton = (input: SwapSubmitActionProps) => <SwapSubmitAction {...input} />;
    const loader = vi.fn(async (): Promise<TradeMode> => ({ TradeButton, submit: vi.fn() }));
    const source = registerTradeMode({ id: 'external:fixture', name: 'Fixture', priority: 1,
      supports: () => true, quote: vi.fn() }, loader);
    const registry = createQuoteSourceRegistry([() => source]);
    vi.spyOn(getSwapQuoteRegistry(), 'get').mockImplementation(registry.get);
    const view = render(<ModeTradeButton {...props} sourceId={source.id} modeKey="ordinary" />);
    const button = await screen.findByRole('button', { name: '交易' });
    for (const amount of ['2', '3', '4']) {
      const input = { ...props.input, payAmount: amount, quote: { status: 'ready' as const, pending: true } };
      view.rerender(<ModeTradeButton {...props} input={input} modeKey="ordinary" />);
      expect(screen.getByRole('button', { name: '交易' })).toBe(button);
      expect(button.hasAttribute('disabled')).toBe(false);
      view.rerender(<ModeTradeButton {...props} input={input} sourceId={source.id} modeKey="ordinary" />);
      expect(screen.getByRole('button', { name: '交易' })).toBe(button);
    }
    expect(loader).toHaveBeenCalledOnce();
    expect(getSwapQuoteRegistry().get).toHaveBeenCalledOnce();
    view.rerender(<ModeTradeButton {...props} input={{ ...props.input, payAmount: '20' }} modeKey="ordinary" />);
    expect(screen.getByRole('button', { name: '余额不足' }).hasAttribute('disabled')).toBe(true);
  });

  it('retries a transient module failure and binds the recovered button without changing pair', async () => {
    vi.useFakeTimers();
    const onSubmit = vi.fn();
    const loader = vi.fn()
      .mockRejectedValueOnce(new Error('module unavailable'))
      .mockResolvedValue({ TradeButton: SwapSubmitAction, submit: vi.fn() });
    const source = registerTradeMode({ id: 'external:fixture', name: 'Fixture', priority: 1,
      supports: () => true, quote: vi.fn() }, loader);
    const registry = createQuoteSourceRegistry([() => source]);
    vi.spyOn(getSwapQuoteRegistry(), 'get').mockImplementation(registry.get);
    const view = render(<ModeTradeButton {...props} onSubmit={onSubmit} sourceId={source.id} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(screen.getByRole('alert').textContent).toContain('交易模块加载失败');
    // 与周期报价预热一致：模块已在后台成功，按钮也必须重新绑定。
    await source.loadMode?.();
    await act(async () => { await vi.advanceTimersByTimeAsync(1100); });
    expect(screen.getByRole('button', { name: '交易' }).hasAttribute('disabled')).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(loader).toHaveBeenCalledTimes(2);
    expect(onSubmit).not.toHaveBeenCalled();
    view.unmount();
  });

  it.each(['click', 'online'])('bounds automatic retries and can recover through %s', async (action) => {
    vi.useFakeTimers();
    const loader = vi.fn().mockRejectedValue(new Error('module unavailable'));
    const source = registerTradeMode({ id: 'external:fixture', name: 'Fixture', priority: 1,
      supports: () => true, quote: vi.fn() }, loader);
    const registry = createQuoteSourceRegistry([() => source]);
    vi.spyOn(getSwapQuoteRegistry(), 'get').mockImplementation(registry.get);
    const view = render(<ModeTradeButton {...props} sourceId={source.id} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(30000); });
    expect(loader).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: '重试' }).hasAttribute('disabled')).toBe(false);
    loader.mockResolvedValue({ TradeButton: SwapSubmitAction, submit: vi.fn() });
    if (action === 'click') fireEvent.click(screen.getByRole('button', { name: '重试' }));
    else act(() => { window.dispatchEvent(new Event('online')); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(screen.getByRole('button', { name: '交易' }).hasAttribute('disabled')).toBe(false);
    expect(loader).toHaveBeenCalledTimes(3);
    view.unmount();
    await vi.advanceTimersByTimeAsync(30000);
    expect(loader).toHaveBeenCalledTimes(3);
  });

  it.each(['pair', 'chain', 'mode'])('does not keep a mode source when its %s context changes without a quote', async (change) => {
    const TradeButton = (input: SwapSubmitActionProps) => <SwapSubmitAction {...input} input={{ ...input.input, submitText: 'Fixture trade' }} />;
    const source = registerTradeMode({ id: 'external:fixture', name: 'Fixture', priority: 1,
      supports: () => true, quote: vi.fn() }, async () => ({ TradeButton, submit: vi.fn() }));
    const registry = createQuoteSourceRegistry([() => source]);
    vi.spyOn(getSwapQuoteRegistry(), 'get').mockImplementation(registry.get);
    const view = render(<ModeTradeButton {...props} sourceId={source.id} modeKey="ordinary" />);
    await screen.findByRole('button', { name: 'Fixture trade' });
    const input = { ...props.input,
      tokenIn: change === 'chain' ? { ...tokenIn, chainId: 56 } : tokenIn,
      tokenOut: change === 'pair' ? { ...tokenOut, address: spender } : tokenOut,
    };
    view.rerender(<ModeTradeButton {...props} input={input} modeKey={change === 'mode' ? 'wrap' : 'ordinary'} />);
    expect(screen.queryByRole('button', { name: 'Fixture trade' })).toBeNull();
    expect(screen.getByRole('button', { name: '交易' })).toBeTruthy();
  });
});
