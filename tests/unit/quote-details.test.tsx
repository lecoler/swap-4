import { fireEvent, render, waitFor } from '@testing-library/preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import { QuoteDetails } from '../../src/ecosystems/evm/components/QuoteDetails';
import type { TokenRiskSummary } from '../../src/ecosystems/evm/domains/risk/token-risk-model';

const simulateTransferTaxMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/ecosystems/evm/domains/unified/chains/bsc/tax-simulator-client', () => ({
  simulateBscUnifiedTransferTax: simulateTransferTaxMock,
}));

const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  decimals: 18,
};

const wbnb: Token = {
  chainId: 56,
  address: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',
  symbol: 'WBNB',
  decimals: 18,
};

const bnb: Token = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'BNB',
  decimals: 18,
};

const worldCup: Token = {
  chainId: 56,
  address: '0x924fa68a0fc644485b8df8abfa0a41c2e7744444',
  symbol: 'World Cup',
  decimals: 18,
};

function goPlusRisk(buyTax?: string, sellTax?: string): TokenRiskSummary {
  return {
    severity: 'low',
    flags: [],
    trusted: false,
    items: [],
    sources: [{
      id: 'goplus',
      status: 'success',
      severity: 'low',
      flags: [],
      buyTax,
      sellTax,
      taxFormat: 'fraction',
      items: [],
    }],
  };
}

beforeEach(() => {
  simulateTransferTaxMock.mockReset();
});

describe('QuoteDetails', () => {
  it('does not render valuation or estimated price impact rows in the detail list', () => {
    const { container } = render(<QuoteDetails slippageBps={500} />);

    expect(container.textContent).not.toContain('预估价格影响');
    expect(container.textContent).not.toContain('支付估值');
    expect(container.textContent).not.toContain('接收估值');
  });

  it('renames route to swap path and keeps it at the bottom', () => {
    const { container } = render(
      <QuoteDetails
        preview={{
          previewQuoteId: 'pq_1',
          quoteSide: 'EXACT_INPUT',
          amountOutMin: '120000000000000000000',
        }}
        tokenOut={worldCup}
        slippageBps={500}
      />,
    );
    const text = container.textContent ?? '';

    expect(text).not.toContain('路由');
    expect(text).toContain('兑换路径');
    expect(text.indexOf('兑换路径')).toBeGreaterThan(text.indexOf('最小接收数量'));
  });

  it('shows only price and slippage before a quote is available', () => {
    const { container } = render(<QuoteDetails tokenIn={usdt} tokenOut={worldCup} slippageBps={500} />);
    const text = container.textContent ?? '';

    expect(text).toContain('价格');
    expect(text).toContain('滑点');
    expect(text).not.toContain('DEX 类型');
    expect(text).not.toContain('兑换路径');
    expect(text.indexOf('价格')).toBeLessThan(text.indexOf('滑点'));
  });

  it('marks slippage as automatic when auto mode is enabled', () => {
    const { container } = render(<QuoteDetails slippageBps={300} slippageAuto />);

    expect(container.textContent).toContain('3%（自动）');
  });

  it('expands quote-only rows after a quote is available', () => {
    const { container } = render(
      <QuoteDetails
        preview={{
          previewQuoteId: 'pq_1',
          quoteSide: 'EXACT_INPUT',
          amountOutMin: '120000000000000000000',
          route: { label: 'PancakeSwap', path: [usdt.address, worldCup.address] },
        }}
        tokenIn={usdt}
        tokenOut={worldCup}
        slippageBps={500}
      />,
    );
    const text = container.textContent ?? '';

    expect(container.querySelector('.quote-details-extra.expanded')).toBeTruthy();
    expect(text.indexOf('兑换路径')).toBeGreaterThan(text.indexOf('滑点'));
  });

  it('does not render the retired DEX type row', () => {
    const { container } = render(
      <QuoteDetails
        preview={{
          previewQuoteId: 'pq_1',
          quoteSide: 'EXACT_INPUT',
          route: { label: 'PancakeSwap V3', path: [usdt.address, worldCup.address] },
        }}
        tokenIn={usdt}
        tokenOut={worldCup}
        slippageBps={500}
      />,
    );

    expect(container.textContent).not.toContain('DEX 类型');
    expect(container.querySelector('.dex-type-value')).toBeNull();
  });

  it('keeps all RouteFi rows visible while the quote is loading', () => {
    const { container } = render(
      <QuoteDetails
        onchainState={[true, true]}
        tokenIn={usdt}
        tokenOut={worldCup}
        slippageBps={500}
      />,
    );
    const text = container.textContent ?? '';

    expect(container.querySelector('.quote-details-extra.expanded')).toBeTruthy();
    expect(text).toContain('价格');
    expect(text).toContain('滑点');
    expect(text).toContain('税率');
    expect(text).toContain('最小接收数量');
    expect(text).toContain('兑换路径');
    expect(text).toContain('买-');
    expect(text).toContain('卖-');
    expect(text).toContain('转-');
    expect(text).not.toContain('最大支付数量');
    expect(text).not.toContain('DEX 类型');
    expect(container.querySelectorAll('.loading-inline')).toHaveLength(4);
  });

  it('keeps the RouteFi exact-output limit row visible while loading', () => {
    const { container } = render(
      <QuoteDetails
        onchainState={[false, true]}
        tokenIn={usdt}
        tokenOut={worldCup}
        slippageBps={500}
      />,
    );

    expect(container.textContent).toContain('最大支付数量');
    expect(container.textContent).not.toContain('最小接收数量');
  });

  it('shows stable empty RouteFi rows after loading ends without a quote', () => {
    const { container } = render(
      <QuoteDetails
        onchainState={[true, false]}
        tokenIn={usdt}
        tokenOut={worldCup}
        slippageBps={500}
      />,
    );

    expect(container.textContent).toContain('税率买-卖-转-');
    expect(container.textContent).toContain('最小接收数量--');
    expect(container.textContent).toContain('兑换路径--');
    expect(container.querySelector('.loading-inline')).toBeNull();
  });

  it('aligns the RouteFi path loader at the value edge', () => {
    const { container } = render(
      <QuoteDetails
        onchainState={[true, true]}
        tokenIn={usdt}
        tokenOut={worldCup}
        slippageBps={500}
      />,
    );

    expect(container.querySelector('.route-path-viewport > .loading-inline')).toBeTruthy();
  });

  it('keeps available RouteFi values visible during a background quote refresh', () => {
    const { container } = render(
      <QuoteDetails
        onchainState={[true, true]}
        preview={{
          previewQuoteId: 'pq_cached',
          quoteSide: 'EXACT_INPUT',
          amountOutMin: '120000000000000000000',
          route: { path: [usdt.address, worldCup.address], protocols: ['PancakeSwap V2'] },
        }}
        quoteResult={{
          sourceId: 'routefi',
          requestKey: 'cached',
          inputAmount: '1000000000000000000',
          outputAmount: '2500000000000000000000',
          routeLabel: 'PancakeSwap V2',
          routeTokens: [usdt.address, worldCup.address],
          raw: {},
        }}
        prices={{ [worldCup.address.toLowerCase()]: 0.04 }}
        taxDetails={{
          status: 'success',
          buyTaxBps: 300,
          sellTaxBps: 500,
          transferTaxBps: 0,
          failedStage: 0,
          statusBits: 7,
        }}
        tokenIn={usdt}
        tokenOut={worldCup}
        slippageBps={500}
      />,
    );
    const text = container.textContent ?? '';

    expect(text).toContain('1 World Cup = $0.04');
    expect(text).toContain('买3%');
    expect(text).toContain('120 World Cup');
    expect(text).toContain('USDT');
    expect(text).toContain('World Cup');
    expect(container.querySelector('.loading-inline')).toBeNull();
  });

  it('embeds RouteFi DEX protocols into the swap path instead of a separate DEX row', () => {
    const { container } = render(
      <QuoteDetails
        preview={{
          previewQuoteId: 'pq_1',
          quoteSide: 'EXACT_INPUT',
          amountOutMin: '120000000000000000000',
          route: {
            label: 'PancakeSwap V2 -> Uniswap V4',
            protocols: ['PancakeSwap V2', 'Uniswap V4'],
            path: [usdt.address, wbnb.address, worldCup.address],
          },
        }}
        tokenIn={usdt}
        tokenOut={worldCup}
        tokens={[wbnb]}
        slippageBps={500}
      />,
    );

    const text = container.textContent ?? '';
    expect(text).not.toContain('DEX 类型');
    expect(text).toContain('兑换路径');
    expect(text).not.toContain('PancakeSwap');
    expect(text).not.toContain('Uniswap');
    expect(text).not.toContain('V2');
    expect(text).not.toContain('V4');
    expect(container.querySelectorAll('.route-hop-badge img')).toHaveLength(2);
  });

  it('embeds internal pool protocol into the swap path arrow', () => {
    const { container } = render(
      <QuoteDetails
        preview={{
          previewQuoteId: 'pq_1',
          quoteSide: 'EXACT_INPUT',
          route: {
            label: 'FourMeme',
            protocols: ['FourMeme'],
            path: [usdt.address, worldCup.address],
          },
        }}
        tokenIn={usdt}
        tokenOut={worldCup}
        slippageBps={500}
      />,
    );

    expect(container.textContent).not.toContain('DEX 类型');
    expect(container.textContent).not.toContain('FourMeme');
    expect(container.querySelector('.route-hop-badge img')?.getAttribute('src')).toBe('/assets/pools/fourmemev2.webp');
  });

  it('renders native wrap details as a plain 1:1 path without DEX badges', () => {
    const { container } = render(
      <QuoteDetails
        preview={{
          previewQuoteId: 'native-wrap-k1',
          quoteSide: 'EXACT_INPUT',
          expectedAmountOut: '1000000000000000000',
          amountOutMin: '1000000000000000000',
          route: { label: 'BNB -> WBNB', path: [bnb.address, wbnb.address] },
          source: 'native-wrap',
        }}
        quoteResult={{
          sourceId: 'native-wrap',
          requestKey: 'k1',
          inputAmount: '1000000000000000000',
          outputAmount: '1000000000000000000',
          routeLabel: 'Wrap BNB',
          routeTokens: [bnb.address, wbnb.address],
          raw: { direction: 'wrap' },
        }}
        tokenIn={bnb}
        tokenOut={wbnb}
        slippageBps={500}
      />,
    );
    const text = container.textContent ?? '';

    expect(text).toContain('1 WBNB = 1 BNB');
    expect(text).not.toContain('滑点');
    expect(text).toContain('兑换路径');
    expect(text).toContain('BNB -> WBNB');
    expect(text).not.toContain('DEX 类型');
    expect(container.querySelector('.route-hop-badge')).toBeNull();
    expect(container.querySelectorAll('.route-path-segment')).toHaveLength(2);
    expect(container.querySelectorAll('.route-token-node')).toHaveLength(2);
  });

  it('shows RouteFi route details action only for RouteFi quotes with legs', () => {
    const onOpenRouteDetails = vi.fn();
    const { getByRole } = render(
      <QuoteDetails
        preview={{
          previewQuoteId: 'pq_1',
          quoteSide: 'EXACT_INPUT',
          route: {
            protocols: ['PancakeSwap V2'],
            path: [usdt.address, worldCup.address],
            legs: [{ protocolType: 0 }],
          },
        }}
        quoteResult={{
          sourceId: 'routefi',
          requestKey: 'k1',
          routeLabel: 'PancakeSwap V2',
          routeTokens: [usdt.address, worldCup.address],
          raw: {},
        }}
        tokenIn={usdt}
        tokenOut={worldCup}
        slippageBps={500}
        onOpenRouteDetails={onOpenRouteDetails}
      />,
    );

    const routeDetailsButton = getByRole('button', { name: '详情' });
    expect(routeDetailsButton.textContent).toBe('');
    expect(routeDetailsButton.querySelector('svg')).toBeTruthy();
    fireEvent.click(routeDetailsButton);
    expect(onOpenRouteDetails).toHaveBeenCalledTimes(1);
  });

  it('does not show RouteFi route details action for internal quotes', () => {
    const { queryByRole } = render(
      <QuoteDetails
        preview={{
          previewQuoteId: 'pq_1',
          quoteSide: 'EXACT_INPUT',
          route: {
            protocols: ['FourMeme'],
            path: [usdt.address, worldCup.address],
            legs: [{ protocolType: 0 }],
          },
        }}
        quoteResult={{
          sourceId: 'fourmeme',
          requestKey: 'k1',
          routeLabel: 'FourMeme',
          routeTokens: [usdt.address, worldCup.address],
          raw: {},
        }}
        tokenIn={usdt}
        tokenOut={worldCup}
        slippageBps={500}
        onOpenRouteDetails={vi.fn()}
      />,
    );

    expect(queryByRole('button', { name: '详情' })).toBeNull();
  });

  it('shows only minimum receive amount for exact-input quotes', () => {
    const { container } = render(
      <QuoteDetails
        preview={{
          previewQuoteId: 'pq_1',
          quoteSide: 'EXACT_INPUT',
          amountOutMin: '120000000000000000000',
        }}
        tokenOut={worldCup}
        slippageBps={500}
      />,
    );

    expect(container.textContent).toContain('最小接收数量');
    expect(container.textContent).toContain('120 World Cup');
    expect(container.textContent).not.toContain('最大支付数量');
    expect(container.textContent).not.toContain('最少收到');
    expect(container.textContent).not.toContain('最多支付');
  });

  it('shows only maximum pay amount for exact-output quotes', () => {
    const { container } = render(
      <QuoteDetails
        preview={{
          previewQuoteId: 'pq_1',
          quoteSide: 'EXACT_OUTPUT',
          maxAmountIn: '5000000000000000000',
        }}
        tokenIn={usdt}
        slippageBps={500}
      />,
    );

    expect(container.textContent).toContain('最大支付数量');
    expect(container.textContent).toContain('5 USDT');
    expect(container.textContent).not.toContain('最小接收数量');
    expect(container.textContent).not.toContain('最少收到');
    expect(container.textContent).not.toContain('最多支付');
  });

  it('shows the receive token USD price first and switches to the pay token price', () => {
    const { container, getByRole } = render(
      <QuoteDetails
        tokenIn={usdt}
        tokenOut={worldCup}
        prices={{
          [usdt.address.toLowerCase()]: 1,
          [worldCup.address.toLowerCase()]: 0.04001,
        }}
        slippageBps={500}
      />,
    );

    expect(container.textContent).toContain('1 World Cup = $0.04001');
    expect((container.textContent ?? '').indexOf('价格')).toBeLessThan((container.textContent ?? '').indexOf('滑点'));

    fireEvent.click(getByRole('button', { name: '切换价格代币' }));

    expect(container.textContent).toContain('1 USDT = $1');
  });

  it('formats tiny USD token prices with subscript zero notation', () => {
    const { container } = render(
      <QuoteDetails
        tokenIn={usdt}
        tokenOut={worldCup}
        prices={{
          [worldCup.address.toLowerCase()]: 0.000000000417714236333214,
        }}
        slippageBps={500}
      />,
    );

    expect(container.textContent).toContain('1 World Cup = $0.0₉417714');
  });

  it('falls back to the quote rate when USD price is unavailable', () => {
    const { container } = render(
      <QuoteDetails
        quoteResult={{
          sourceId: 'fourmeme',
          requestKey: 'k1',
          inputAmount: '1000000000000000000',
          outputAmount: '2500000000000000000000',
          routeLabel: 'FourMeme',
          routeTokens: [usdt.address, worldCup.address],
          raw: {},
        }}
        tokenIn={{ ...usdt, symbol: 'BNB' }}
        tokenOut={{ ...worldCup, symbol: 'Weston' }}
        prices={{
          [worldCup.address.toLowerCase()]: Number.NaN,
        }}
        slippageBps={500}
      />,
    );

    expect(container.textContent).toContain('1 Weston = 0.0004 BNB');
  });

  it('normalizes ratio progress values before rendering the progress bar', () => {
    const { container } = render(
      <QuoteDetails
        preview={{ previewQuoteId: 'pq_1', quoteSide: 'EXACT_INPUT' }}
        tokenIn={usdt}
        tokenOut={worldCup}
        internalDetails={{ kind: 'flap', progressRate: 0.42 }}
        slippageBps={500}
      />,
    );

    expect(container.textContent).toContain('42%');
    expect(container.querySelector('.internal-progress-track span')?.getAttribute('style')).toContain('width: 42%');
  });

  it('shows seed internal details without showing quote limit rows', () => {
    const { container } = render(
      <QuoteDetails
        tokenIn={usdt}
        tokenOut={worldCup}
        quoteResult={{
          sourceId: 'fourmeme',
          requestKey: 'seed',
          routeLabel: 'FourMeme',
          routeTokens: [usdt.address, worldCup.address],
          dexType: 'FourMeme',
          raw: {},
        }}
        internalDetails={{ kind: 'fourmeme', progressRate: 38, availableAmount: '1000000000000000000', availableSymbol: 'World Cup' }}
        slippageBps={500}
      />,
    );
    const text = container.textContent ?? '';

    expect(container.querySelector('.quote-details-extra.expanded')).toBeTruthy();
    expect(text).not.toContain('DEX 类型');
    expect(text).toContain('进度');
    expect(text).toContain('38%');
    expect(text).not.toContain('最小接收数量');
    expect(text).not.toContain('最大支付数量');
  });

  it('does not expose the internal aggregator fee in trade details', () => {
    const { container } = render(
      <QuoteDetails
        tokenIn={usdt}
        tokenOut={worldCup}
        tokens={[usdt, worldCup]}
        internalDetails={{
          kind: 'cheese',
          aggregatorFeeAmount: '1000000000000000000',
          aggregatorFeeTokenAddress: usdt.address,
        }}
        slippageBps={100}
      />,
    );

    expect(container.textContent).not.toContain('聚合交易费');
    expect(container.textContent).not.toContain('1 USDT');
  });

  it('shows Handler tax simulation as a reference detail row', () => {
    const { container } = render(
      <QuoteDetails
        preview={{
          previewQuoteId: 'pq_1',
          quoteSide: 'EXACT_INPUT',
          amountOutMin: '120000000000000000000',
          route: { label: 'RouteFi Onchain', path: [bnb.address, worldCup.address], protocols: ['RouteFi Onchain'] },
        }}
        tokenIn={bnb}
        tokenOut={worldCup}
        taxDetails={{
          status: 'success',
          buyTaxBps: 500,
          sellTaxBps: 200,
          transferTaxBps: 0,
          failedStage: 0,
          statusBits: 7,
        }}
        slippageBps={500}
      />,
    );
    const text = container.textContent ?? '';

    expect(text).toContain('税率');
    expect(text).not.toContain('税费检测（参考）');
    expect(text).toContain('买5%');
    expect(text).toContain('卖2%');
    expect(text).toContain('转0%');
    expect(container.querySelector('.tax-rate-help')?.getAttribute('aria-label')).toBe('税率说明');
    expect(container.querySelectorAll('.tax-pill')).toHaveLength(3);
  });

  it('renders internal tax rate with the same tax pill style without the simulation row', () => {
    const { container } = render(
      <QuoteDetails
        preview={{ previewQuoteId: 'pq_1', quoteSide: 'EXACT_INPUT' }}
        tokenIn={usdt}
        tokenOut={worldCup}
        internalDetails={{ kind: 'flap', taxRateText: '2' }}
        slippageBps={500}
      />,
    );
    const text = container.textContent ?? '';

    expect(text).toContain('税率');
    expect(text).not.toContain('税费检测（参考）');
    expect(text).toContain('买2%');
    expect(text).toContain('卖2%');
    expect(text).not.toContain('转0%');
    expect(container.querySelector('.tax-rate-help')).toBeNull();
    expect(container.querySelectorAll('.tax-pill')).toHaveLength(2);
  });

  it('shows the Unified total tax and expands the independent tax evidence rows', async () => {
    const { container, getByRole } = render(
      <QuoteDetails
        chainId={56}
        preview={{
          previewQuoteId: 'pq_unified_v7',
          quoteSide: 'EXACT_INPUT',
          source: 'unified-single-plan-v7',
        }}
        onchainState={[true, false, { slippageBps: 475, available: true }]}
        tokenIn={bnb}
        tokenOut={worldCup}
        taxDetails={{
          status: 'success',
          buyTaxBps: 375,
          sellTaxBps: null,
          transferTaxBps: null,
          failedStage: 0,
          statusBits: 1,
        }}
        slippageBps={475}
        slippageAuto
      />,
    );

    expect(container.textContent).toContain('总税率3.75%');
    expect(container.querySelector('[data-tax-source="unified-simulator"]')).toBeTruthy();
    expect(getByRole('button', { name: '展开税率明细' }).getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector('.unified-tax-breakdown')?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelectorAll('.tax-pill')).toHaveLength(1);

    fireEvent.click(getByRole('button', { name: '展开税率明细' }));

    expect(getByRole('button', { name: '收起税率明细' }).getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('.unified-tax-breakdown')?.getAttribute('aria-hidden')).toBe('false');
    expect(container.textContent).toContain('BNB → World Cup3.75%');
    expect(container.textContent).toContain('代币交易附加税--');
    expect(container.textContent).not.toContain('转不适用');
    expect(container.textContent).not.toContain('World Cup转');
    expect(container.querySelectorAll('.unified-token-tax-row')).toHaveLength(0);
    expect(container.querySelectorAll('.tax-pill')).toHaveLength(1);

    const pathTaxHelp = getByRole('button', { name: 'BNB → World Cup 基础交易税说明' });
    fireEvent.focus(pathTaxHelp);
    await waitFor(() => {
      expect(document.body.textContent).toContain('BNB → World Cup 此路径的基础交易税。');
      expect(document.body.textContent).toContain('由模拟交易获得，仅作参考。');
    });
    fireEvent.blur(pathTaxHelp);

    fireEvent.focus(getByRole('button', { name: '总税率说明' }));
    await waitFor(() => {
      expect(document.body.textContent).toContain('BNB → World Cup 此路径交易所需税率');
    });
  });

  it('loads at most two wallet-recipient transfer taxes after the first expansion', async () => {
    simulateTransferTaxMock
      .mockResolvedValueOnce({ transferTaxBps: 25 })
      .mockResolvedValueOnce(undefined);
    const account = '0x5555555555555555555555555555555555555555' as const;
    const raw = {
      kind: 'unified-single-plan-v7',
      profileRevision: 'bsc-v7-r3',
      abiAdapterRevision: 'v7-r1',
      mode: 'standard',
      quoteFacade: '0x6666666666666666666666666666666666666666',
      executor: '0x7777777777777777777777777777777777777777',
      config: { chainId: 56 },
    } as never;
    const { container, getByRole } = render(
      <QuoteDetails
        chainId={56}
        preview={{ previewQuoteId: 'pq_transfer_tax', quoteSide: 'EXACT_INPUT', source: 'unified-single-plan-v7' }}
        quoteResult={{
          sourceId: 'routefi',
          requestKey: 'unified-transfer-tax',
          inputAmount: '100',
          outputAmount: '90',
          routeLabel: 'Unified V7',
          routeTokens: [usdt.address, worldCup.address],
          raw,
        }}
        tokenIn={usdt}
        tokenOut={worldCup}
        onchainState={[
          true,
          false,
          undefined,
          undefined,
          account,
          goPlusRisk('0', '0.03'),
          goPlusRisk('0.01'),
        ]}
        slippageBps={800}
        slippageAuto
      />,
    );

    expect(simulateTransferTaxMock).not.toHaveBeenCalled();
    fireEvent.click(getByRole('button', { name: '展开税率明细' }));

    await waitFor(() => expect(simulateTransferTaxMock).toHaveBeenCalledTimes(2));
    await waitFor(() => {
      expect(container.textContent).toContain('USDT买0%卖3%转0.25%');
      expect(container.textContent).toContain('World Cup买1%转-');
    });
    expect(simulateTransferTaxMock.mock.calls[0]?.[0]).toMatchObject({ recipient: account, account });

    fireEvent.click(getByRole('button', { name: '收起税率明细' }));
    fireEvent.click(getByRole('button', { name: '展开税率明细' }));
    expect(simulateTransferTaxMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['standard', 'exactIn', 'EXACT_INPUT'],
    ['standard', 'exactOut', 'EXACT_OUTPUT'],
    ['parent-child', 'exactIn', 'EXACT_INPUT'],
    ['parent-child', 'exactOut', 'EXACT_OUTPUT'],
  ] as const)('keeps the Unified breakdown available for %s %s', (mode, rawQuoteSide, previewQuoteSide) => {
    const raw = {
      kind: 'unified-single-plan-v7',
      profileRevision: 'bsc-v7-r3',
      abiAdapterRevision: 'v7-r1',
      mode,
      quoteSide: rawQuoteSide,
      quoteFacade: '0x6666666666666666666666666666666666666666',
      executor: '0x7777777777777777777777777777777777777777',
    } as never;
    const { container, getByRole } = render(
      <QuoteDetails
        chainId={56}
        preview={{ previewQuoteId: `pq_${mode}_${rawQuoteSide}`, quoteSide: previewQuoteSide, source: 'unified-single-plan-v7' }}
        quoteResult={{
          sourceId: 'routefi',
          requestKey: `unified-${mode}-${rawQuoteSide}`,
          inputAmount: '100',
          outputAmount: '90',
          routeLabel: 'Unified V7',
          routeTokens: [usdt.address, worldCup.address],
          raw,
        }}
        tokenIn={usdt}
        tokenOut={worldCup}
        onchainState={[true, false, { slippageBps: 500, available: true }]}
        slippageBps={500}
        slippageAuto
      />,
    );

    expect(container.textContent).toContain('总税率4%');
    expect(getByRole('button', { name: '展开税率明细' })).toBeTruthy();
    expect(container.querySelectorAll('.unified-token-tax-row')).toHaveLength(0);
  });

  it.each([
    [56, 'internal'],
    [8453, 'standard'],
  ] as const)('does not mount the BSC Unified breakdown outside its eligible boundary (%s, %s)', (chainId, mode) => {
    const { container } = render(
      <QuoteDetails
        chainId={chainId}
        preview={{ previewQuoteId: 'pq_excluded', quoteSide: 'EXACT_INPUT', source: 'unified-single-plan-v7' }}
        quoteResult={{
          sourceId: 'routefi',
          requestKey: 'unified-excluded',
          inputAmount: '100',
          outputAmount: '90',
          routeLabel: 'Unified V7',
          routeTokens: [usdt.address, worldCup.address],
          raw: {
            kind: 'unified-single-plan-v7',
            profileRevision: 'bsc-v7-r3',
            abiAdapterRevision: 'v7-r1',
            mode,
            quoteSide: 'exactIn',
            quoteFacade: '0x6666666666666666666666666666666666666666',
            executor: '0x7777777777777777777777777777777777777777',
          } as never,
        }}
        tokenIn={usdt}
        tokenOut={worldCup}
        onchainState={[true, false, { slippageBps: 500, available: true }]}
        slippageBps={500}
        slippageAuto
      />,
    );

    expect(container.textContent).not.toContain('总税率');
    expect(container.querySelector('.unified-tax-breakdown')).toBeNull();
    expect(simulateTransferTaxMock).not.toHaveBeenCalled();
  });

  it('shows account-simulated additional token tax directly below the tax row', async () => {
    const { container, getByRole } = render(
      <QuoteDetails
        onchainState={[
          true,
          false,
          { slippageBps: 600, available: true },
          {
            status: 'ready',
            snapshot: {
              accountAutoSlippageBps: 1_201,
              marketBufferBps: 100,
            } as never,
          },
        ]}
        tokenIn={usdt}
        tokenOut={worldCup}
        taxDetails={{
          status: 'success',
          buyTaxBps: 500,
          sellTaxBps: 200,
          transferTaxBps: 0,
          failedStage: 0,
          statusBits: 7,
        }}
        slippageBps={1_201}
        slippageAuto
      />,
    );
    const text = container.textContent ?? '';

    expect(text).toContain('代币交易附加税6.01%');
    expect(text.indexOf('代币交易附加税')).toBeGreaterThan(text.indexOf('税率'));
    const trigger = getByRole('button', { name: '代币交易附加税说明' });
    fireEvent.focus(trigger);
    await waitFor(() => {
      expect(document.body.textContent).toContain(
        '由此代币项目方收取，可能是根据盈利/持仓时间/交易金额/交易场景额外收取，实际税率可能动态变化，具体以代币项目方说明为准。',
      );
    });
  });

  it('shows account-simulated additional token tax while manual slippage is selected', () => {
    const { container } = render(
      <QuoteDetails
        chainId={56}
        preview={{
          previewQuoteId: 'pq_unified_manual_account_tax',
          quoteSide: 'EXACT_INPUT',
          source: 'unified-single-plan-v7',
        }}
        onchainState={[
          true,
          false,
          { slippageBps: 600, available: true },
          {
            status: 'ready',
            snapshot: {
              accountAutoSlippageBps: 1_201,
              marketBufferBps: 100,
            } as never,
          },
        ]}
        tokenIn={usdt}
        tokenOut={worldCup}
        slippageBps={300}
        slippageAuto={false}
      />,
    );

    expect(container.textContent).toContain('代币交易附加税6.01%');
    expect(container.textContent).toContain('总税率11.01%');
    expect(container.querySelector('[data-tax-source="manual"]')).toBeTruthy();
    expect(container.textContent).toContain('3%');
  });

  it('keeps Unified path and total tax visible while manual slippage is selected', () => {
    const { container, getByRole } = render(
      <QuoteDetails
        chainId={56}
        preview={{
          previewQuoteId: 'pq_unified_manual_tax',
          quoteSide: 'EXACT_INPUT',
          source: 'unified-single-plan-v7',
        }}
        onchainState={[true, false, { slippageBps: 475, available: true }]}
        tokenIn={bnb}
        tokenOut={worldCup}
        taxDetails={{
          status: 'success',
          buyTaxBps: 375,
          sellTaxBps: null,
          transferTaxBps: null,
          failedStage: 0,
          statusBits: 1,
        }}
        slippageBps={300}
        slippageAuto={false}
      />,
    );

    expect(container.textContent).toContain('总税率3.75%');
    expect(container.querySelector('[data-tax-source="manual"]')?.classList.contains('unified-tax-source-manual'))
      .toBe(true);
    fireEvent.click(getByRole('button', { name: '展开税率明细' }));
    expect(container.textContent).toContain('BNB → World Cup3.75%');
  });

  it('keeps the additional token tax row stable during a background resimulation', async () => {
    const readyResolution = {
      status: 'ready' as const,
      snapshot: {
        accountAutoSlippageBps: 1_201,
        marketBufferBps: 100,
      } as never,
    };
    const rendered = render(
      <QuoteDetails
        onchainState={[true, false, { slippageBps: 600, available: true }, readyResolution]}
        tokenIn={usdt}
        tokenOut={worldCup}
        slippageBps={1_201}
        slippageAuto
      />,
    );
    expect(rendered.container.textContent).toContain('代币交易附加税6.01%');

    rendered.rerender(
      <QuoteDetails
        onchainState={[
          true,
          true,
          { slippageBps: 600, available: true },
          { status: 'pending', identity: 'refreshing' },
        ]}
        tokenIn={usdt}
        tokenOut={worldCup}
        slippageBps={1_201}
        slippageAuto
      />,
    );

    await waitFor(() => {
      expect(rendered.container.textContent).toContain('代币交易附加税6.01%');
    });
    expect(rendered.container.querySelectorAll('.additional-token-tax-value')).toHaveLength(1);
  });

  it('keeps the additional tax row idle instead of loading while ERC-20 allowance is insufficient', () => {
    const { container } = render(
      <QuoteDetails
        chainId={56}
        onchainState={[
          true,
          false,
          { slippageBps: 600, available: true },
          { status: 'waiting-allowance', identity: 'unapproved' },
        ]}
        tokenIn={usdt}
        tokenOut={worldCup}
        slippageBps={600}
        slippageAuto
      />,
    );

    const value = container.querySelector('.additional-token-tax-value');
    expect(value?.textContent).toBe('--');
    expect(value?.querySelector('[role="status"]')).toBeNull();
  });

  it('shows the effective automatic slippage without internal simulation diagnostics', () => {
    const { container } = render(
      <QuoteDetails
        tokenIn={usdt}
        tokenOut={worldCup}
        slippageBps={1201}
        slippageAuto
        onchainState={[true, false]}
      />,
    );
    const text = container.textContent ?? '';
    expect(text).not.toContain('自动滑点来源');
    expect(text).not.toContain('账户动态扣除');
    expect(text).not.toContain('代币交易附加税');
    expect(text).toContain('12.01%（自动）');
  });

  it('labels the compensated Exact Output input as fixed instead of maximum', () => {
    const { container } = render(
      <QuoteDetails
        preview={{
          previewQuoteId: 'pq_taxed_exact_out',
          quoteSide: 'EXACT_OUTPUT',
          requestedAmountOut: '300000000000000000000',
          requiredAmountIn: '1100000000000000000',
        }}
        tokenIn={bnb}
        tokenOut={usdt}
        slippageBps={380}
      />,
    );

    expect(container.textContent).toContain('固定支付数量1.1 BNB');
    expect(container.textContent).not.toContain('最大支付数量');
  });

  it('renders asymmetric internal buy and sell tax rates from contracts', () => {
    const { container } = render(
      <QuoteDetails
        preview={{ previewQuoteId: 'pq_1', quoteSide: 'EXACT_INPUT' }}
        tokenIn={usdt}
        tokenOut={worldCup}
        internalDetails={{
          kind: 'fourmeme',
          taxRateText: '3',
          buyTaxBps: 300,
          sellTaxBps: 500,
          transferTaxBps: 0,
        }}
        slippageBps={500}
      />,
    );
    const text = container.textContent ?? '';

    expect(text).toContain('买3%');
    expect(text).toContain('卖5%');
    expect(text).not.toContain('转0%');
  });

  it('does not render a tax row for a confirmed zero-tax internal trade', () => {
    const { container } = render(
      <QuoteDetails
        preview={{ previewQuoteId: 'pq_zero_tax', quoteSide: 'EXACT_INPUT' }}
        tokenIn={usdt}
        tokenOut={worldCup}
        internalDetails={{
          kind: 'fourmeme',
          autoSlippageTaxRateText: '0',
          buyTaxBps: 0,
          sellTaxBps: 0,
          transferTaxBps: 0,
        }}
        slippageBps={100}
        slippageAuto
      />,
    );

    expect(container.textContent).toContain('1%（自动）');
    expect(container.textContent).not.toContain('税率');
    expect(container.querySelectorAll('.tax-pill')).toHaveLength(0);
  });

  it('renders a price refresh progress ring with the polling interval', () => {
    const { container } = render(
      <QuoteDetails
        tokenIn={usdt}
        tokenOut={worldCup}
        priceRefreshIntervalMs={15000}
        priceRefreshKey={1}
        slippageBps={500}
      />,
    );

    expect(container.querySelector('.price-refresh-progress')).toBeTruthy();
    expect(container.querySelector('.price-refresh-progress-bar')?.getAttribute('style')).toContain('15000ms');
  });
});
