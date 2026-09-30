import type { InternalQuoteDetails } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import { mapBscMarketDetails } from '../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-market-details';
import { resolveMarketTaxes } from '../../src/ecosystems/evm/domains/trading/market-tax';
import type { ComponentProps } from 'preact';
import { isUnifiedV7RawQuote } from '../../src/ecosystems/evm/domains/unified/core/types';
import { isRouteFiOnchainRawQuote } from '../../src/ecosystems/evm/domains/routefi/onchain/quote-shape';
import { describeUnifiedTrade } from '../../src/ecosystems/evm/domains/unified/core/trade-presentation';
import { describeRouteFiTrade } from '../../src/ecosystems/evm/domains/routefi/onchain/trade-presentation';
import { fireEvent, render, waitFor } from '@testing-library/preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import type { AdvancedRouteDetails } from '../../src/ecosystems/evm/domains/trading/advanced-route-details';
import { QuoteDetails as EvmQuoteDetails } from '../../src/ecosystems/evm/components/QuoteDetails';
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

const advancedDetails: AdvancedRouteDetails = { routeHash: `0x${'a'.repeat(64)}`, poolHopCount: 1, legs: [{
  index: 0, protocolType: 0, protocolLabel: 'PancakeSwap V2', adapter: wbnb.address,
  tokenIn: usdt.address, tokenOut: worldCup.address, poolHops: 1, decodeStatus: 'none',
}] };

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

function QuoteDetails(props: ComponentProps<typeof EvmQuoteDetails> & { internalDetails?: InternalQuoteDetails }) {
  const quote = props.quoteResult;
  let presentation = (isUnifiedV7RawQuote(quote?.raw)
    ? describeUnifiedTrade(quote.raw) : isRouteFiOnchainRawQuote(quote?.raw) ? describeRouteFiTrade(quote.raw) : quote?.sourceId === 'routefi' ? { market: 'ordinary' as const, revision: 'fixture' } : quote?.presentation);
  if (presentation && quote?.presentation?.taxPolicy) presentation = { ...presentation, taxPolicy: quote.presentation.taxPolicy };
  const { internalDetails, ...standard } = props;
  const snapshot = internalDetails && props.tokenIn && props.tokenOut
    ? mapBscMarketDetails(internalDetails, { tokenIn: props.tokenIn, tokenOut: props.tokenOut, revision: 'fixture' }) : undefined;
  if (snapshot && presentation) presentation = { ...presentation, taxPolicy: snapshot.taxPolicy };
  return <EvmQuoteDetails {...standard} marketDetails={snapshot?.details[0] ?? props.marketDetails}
    taxes={snapshot ? resolveMarketTaxes({ policy: snapshot.taxPolicy, tokenIn: props.tokenIn, tokenOut: props.tokenOut,
      tokenInRisk: props.tradeState?.tokenInRisk, tokenOutRisk: props.tradeState?.tokenOutRisk }) : props.taxes}
    quoteResult={quote ? { ...quote, presentation } : undefined} />;
}

describe('QuoteDetails', () => {
  it.each([0, 0.01, 1])('renders standard progress %s with explicit token precision and real zero amounts', (progressRate) => {
    const input = { ...usdt, chainId: 4663, decimals: 6 };
    const output = { ...worldCup, chainId: 4663 };
    const view = render(<EvmQuoteDetails chainId={4663} tokenIn={input} tokenOut={output} slippageBps={100}
      marketDetails={{ tokenAddress: output.address, progressRate, availableAmount: '1000000000000000000',
        availableTokenAddress: output.address, raisedAmount: '0', saleRaisedAmount: '1234567', raisedTokenAddress: input.address }} />);
    expect(view.container.querySelector('.internal-progress-track span')?.getAttribute('style')).toContain(`width: ${progressRate * 100}%`);
    expect(view.container.textContent).toContain('1 World Cup');
    expect(view.container.textContent).toContain('0 USDT / 1.234567 USDT');
    view.rerender(<EvmQuoteDetails chainId={4663} tokenIn={input} tokenOut={output} slippageBps={100}
      marketDetails={{ tokenAddress: output.address, raisedAmount: '1000000', raisedTokenAddress: '0x3333333333333333333333333333333333333333' }} />);
    expect(view.container.textContent).not.toContain('已募集');
    expect(view.container.querySelector('.internal-progress-track')).toBeNull();
  });

  it('keeps ordinary V4 tax capabilities when launch details appear or disappear', () => {
    const input = { ...usdt, chainId: 4663 }; const output = { ...worldCup, chainId: 4663 };
    const taxes = resolveMarketTaxes({ tokenIn: input, tokenOut: output, policy: {
      id: 'v4-policy', showPathTax: true, probeTransferTax: true, tokens: {
        [input.address]: { source: 'official', sellTaxBps: 0 },
        [output.address]: { source: 'official', buyTaxBps: 200, sellTaxBps: 300, transferTaxBps: 100 },
      },
    } });
    const common = { chainId: 4663, tokenIn: input, tokenOut: output, slippageBps: 300, taxes,
      preview: { previewQuoteId: 'v4', quoteSide: 'EXACT_INPUT' as const, amountOutMin: '1000000000000000000' } };
    const view = render(<EvmQuoteDetails {...common} />);
    expect(view.container.textContent).toContain('World Cup买2%卖3%转1%');
    const taxText = view.container.querySelector('.trade-tax-breakdown')?.textContent;
    view.rerender(<EvmQuoteDetails {...common} marketDetails={{ tokenAddress: output.address, progressRate: 0.5 }} />);
    expect(view.container.querySelector('.trade-tax-breakdown')?.textContent).toBe(taxText);
    expect(view.container.querySelector('.trade-path-tax-help')).toBeTruthy();
    expect(view.container.textContent).toContain('最小接收数量1 World Cup');
  });
  it('uses the existing EO protection display without adding a mode-specific input-cost row', () => {
    const { container } = render(<QuoteDetails tokenIn={usdt} tokenOut={worldCup}
      preview={{ previewQuoteId: 'eo-cost', source: 'swap-aggregator', quoteSide: 'EXACT_OUTPUT', maxAmountIn: '1100000000000000000' }}
      slippageBps={350} slippageAuto tradeState={{ exactInput: false, loading: false, accountOutput: {
        status: 'ready', snapshot: { identity: 'eo-cost', inputCostBps: 250, marketBufferBps: 100, accountAutoSlippageBps: 350 },
      } }} />);
    expect(container.textContent).not.toContain('额外输入成本');
    expect(container.textContent).toContain('最大支付数量1.1 USDT');
    expect(container.textContent).toContain('3.5%（自动）');
    expect(container.textContent).not.toContain('买2.5%');
  });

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
        tradeState={{ exactInput: true, loading: true }}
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
    expect(text).toContain('总税率--');
    expect(container.querySelector('.trade-tax-toggle')?.getAttribute('aria-expanded')).toBe('false');
    expect(text).not.toContain('最大支付数量');
    expect(text).not.toContain('DEX 类型');
    expect(container.querySelectorAll('.loading-inline')).toHaveLength(3);
  });

  it('keeps the RouteFi exact-output limit row visible while loading', () => {
    const { container } = render(
      <QuoteDetails
        tradeState={{ exactInput: false, loading: true }}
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
        tradeState={{ exactInput: true, loading: false }}
        tokenIn={usdt}
        tokenOut={worldCup}
        slippageBps={500}
      />,
    );

    expect(container.textContent).toContain('总税率--');
    expect(container.textContent).toContain('最小接收数量--');
    expect(container.textContent).toContain('兑换路径--');
    expect(container.querySelector('.loading-inline')).toBeNull();
  });

  it('aligns the RouteFi path loader at the value edge', () => {
    const { container } = render(
      <QuoteDetails
        tradeState={{ exactInput: true, loading: true }}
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
        tradeState={{ exactInput: true, loading: true }}
        preview={{
          previewQuoteId: 'pq_cached',
          quoteSide: 'EXACT_INPUT',
          amountOutMin: '120000000000000000000',
          route: { path: [usdt.address, worldCup.address], protocols: ['PancakeSwap V2'] },
        }}
        quoteResult={{ presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' },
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
    expect(text).toContain('总税率3%');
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

  it('shows the ordinary route details action from standard details without raw legs', () => {
    const onOpenRouteDetails = vi.fn();
    const { getByRole } = render(
      <QuoteDetails
        preview={{
          previewQuoteId: 'pq_1',
          quoteSide: 'EXACT_INPUT',
          route: {
            protocols: ['PancakeSwap V2'],
            path: [usdt.address, worldCup.address],
            advancedDetails,
          },
        }}
        quoteResult={{ presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' },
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
            advancedDetails,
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
    expect(text).toContain('总税率5%');
    expect(container.querySelector('.trade-tax-toggle')).toBeTruthy();
    expect(container.querySelector('.trade-total-tax-help')?.getAttribute('aria-label')).toBe('总税率说明');
    expect(container.querySelectorAll('.tax-pill')).toHaveLength(1);
  });

  it('renders the official current-direction tax inside the shared internal panel', () => {
    const { container } = render(
      <QuoteDetails
        preview={{ previewQuoteId: 'pq_1', quoteSide: 'EXACT_INPUT' }}
        tokenIn={usdt}
        tokenOut={worldCup}
        internalDetails={{ kind: 'flap', taxRateText: '2', availableTokenAddress: worldCup.address }}
        slippageBps={500}
      />,
    );
    const text = container.textContent ?? '';

    expect(text).toContain('税率');
    expect(text).not.toContain('税费检测（参考）');
    expect(text).toContain('买2%');
    expect(text).not.toContain('卖2%');
    expect(text).toContain('总税率2%');
    expect(container.querySelector('.trade-path-tax-help')).toBeNull();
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
        tradeState={{ exactInput: true, loading: false, baseTax: { evidence: { bps: 375, source: 'path-simulation' }, slippageBps: 475, available: true } }}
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
    expect(container.querySelector('[data-tax-source="path-simulation"]')).toBeTruthy();
    expect(getByRole('button', { name: '展开税率明细' }).getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector('.trade-tax-breakdown')?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelectorAll('.tax-pill')).toHaveLength(1);

    fireEvent.click(getByRole('button', { name: '展开税率明细' }));

    expect(getByRole('button', { name: '收起税率明细' }).getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('.trade-tax-breakdown')?.getAttribute('aria-hidden')).toBe('false');
    expect(container.textContent).toContain('BNB → World Cup3.75%');
    expect(container.textContent).toContain('代币交易附加税--');
    expect(container.textContent).not.toContain('转不适用');
    expect(container.textContent).not.toContain('World Cup转');
    expect(container.querySelectorAll('.trade-token-tax-row')).toHaveLength(0);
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
        quoteResult={{ presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' },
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
        tradeState={{ exactInput: true, loading: false, baseTax: undefined, accountOutput: undefined, account: account, tokenInRisk: goPlusRisk('0', '0.03'), tokenOutRisk: goPlusRisk('0.01') }}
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

  describe('tax breakdown interaction during quote refresh', () => {
    function detailProps(chainId = 56): ComponentProps<typeof EvmQuoteDetails> {
      return {
        chainId,
        tokenIn: { ...usdt, chainId },
        tokenOut: { ...worldCup, chainId },
        slippageBps: 500,
        tradeState: {
          exactInput: true,
          loading: false,
          account: '0x5555555555555555555555555555555555555555',
        },
        quoteResult: {
          sourceId: chainId === 56 ? 'unified-v7' : 'routefi',
          requestKey: 'current-pair',
          inputAmount: '100',
          outputAmount: '90',
          routeLabel: 'current route',
          routeTokens: [usdt.address, worldCup.address],
          raw: {},
          presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' },
        },
      };
    }

    it.each([0, 250])('retains the full breakdown at %s bps across amount, route and transient quote refreshes', async (bps) => {
      const props = detailProps();
      props.tokenIn = bnb;
      props.tokenOut = usdt;
      props.tradeState = { ...props.tradeState!, baseTax: { available: true, slippageBps: bps + 100,
        evidence: { bps, source: 'path-simulation' } }, accountOutput: { status: 'ready', snapshot: {
        identity: 'ready', dynamicDeductionBps: bps, marketBufferBps: 100, accountAutoSlippageBps: bps + 100,
      } } };
      const probe = vi.fn().mockResolvedValue(bps);
      props.quoteResult!.presentation!.probeTransferTax = probe;
      const rendered = render(<EvmQuoteDetails {...props} />);
      fireEvent.click(rendered.getByRole('button', { name: '展开税率明细' }));
      await waitFor(() => expect(rendered.container.querySelector('.trade-token-tax-row')?.textContent).toContain(`转${bps / 100}%`));
      const original = rendered.container.querySelector('.trade-tax-breakdown')!.textContent;
      const refreshedQuote = { ...props.quoteResult!, inputAmount: '200', outputAmount: '179', routeTokens: [bnb.address, wbnb.address, usdt.address] };
      rendered.rerender(<EvmQuoteDetails {...props} quoteResult={refreshedQuote}
        tradeState={{ ...props.tradeState!, loading: true, accountOutput: { status: 'pending', identity: 'refresh' } }} />);
      expect(rendered.container.querySelector('.trade-tax-breakdown')!.textContent).toBe(original);
      expect(probe).toHaveBeenCalledTimes(1);
      rendered.rerender(<EvmQuoteDetails {...props} quoteResult={undefined}
        tradeState={{ ...props.tradeState!, loading: true, accountOutput: { status: 'pending', identity: 'refresh' } }} />);
      expect(rendered.container.querySelector('.trade-tax-breakdown')!.textContent).toBe(original);
      expect(rendered.container.querySelector('.trade-tax-breakdown .loading-inline')).toBeNull();
      expect(rendered.getByRole('button', { name: '收起税率明细' })).toBeTruthy();
      rendered.rerender(<EvmQuoteDetails {...props} quoteResult={refreshedQuote}
        tradeState={{ exactInput: true, loading: true, account: '0x6666666666666666666666666666666666666666' }} />);
      expect(rendered.container.querySelector('.trade-tax-total-value')?.textContent).toBe('--');
    });

    it('keeps buy, sell and transfer pills with their tokens after reversing without borrowing the forward total', async () => {
      const props = detailProps();
      props.tradeState = { ...props.tradeState!, tokenInRisk: goPlusRisk('0', '0.01'),
        tokenOutRisk: goPlusRisk('0.03', '0.05'),
        baseTax: { available: true, slippageBps: 800, evidence: { bps: 700, source: 'path-simulation' } } };
      const probe = vi.fn().mockResolvedValueOnce(0).mockResolvedValueOnce(250);
      props.quoteResult!.presentation!.probeTransferTax = probe;
      const view = render(<EvmQuoteDetails {...props} />);
      fireEvent.click(view.getByRole('button', { name: '展开税率明细' }));
      await waitFor(() => expect(view.container.textContent).toContain('World Cup买3%卖5%转2.5%'));
      view.rerender(<EvmQuoteDetails {...props} tokenIn={worldCup} tokenOut={usdt}
        tradeState={{ exactInput: true, loading: true, account: props.tradeState.account }} />);
      const rows = [...view.container.querySelectorAll('.trade-token-tax-row')].map((row) => row.textContent);
      expect(rows).toEqual(['World Cup买3%卖5%转2.5%', 'USDT买0%卖1%转0%']);
      expect(view.container.querySelector('.trade-tax-total-value')?.textContent).toBe('--');
      expect(view.container.querySelector('.additional-token-tax-value')?.textContent).toBe('--');
      fireEvent.click(view.getByRole('button', { name: '展开税率明细' }));
      expect(view.container.querySelector('.trade-tax-breakdown .loading-inline')).toBeNull();
      expect(probe).toHaveBeenCalledTimes(2);
    });

    it.each([56, 1])('keeps the user toggle while quotes, routes and taxes refresh on chain %s', (chainId) => {
      const props = detailProps(chainId);
      const rendered = render(<EvmQuoteDetails {...props} />);
      fireEvent.click(rendered.getByRole('button', { name: '展开税率明细' }));

      const refreshed = {
        ...props,
        tradeState: { ...props.tradeState!, loading: true },
        quoteResult: { ...props.quoteResult!, outputAmount: '89', routeTokens: [usdt.address, wbnb.address, worldCup.address] },
      };
      rendered.rerender(<EvmQuoteDetails {...refreshed} />);
      expect(rendered.getByRole('button', { name: '收起税率明细' }).getAttribute('aria-expanded')).toBe('true');

      // 短暂缺少报价，以及切换主动输入侧，都不能覆盖用户的展开选择。
      rendered.rerender(<EvmQuoteDetails {...props} tradeState={{ ...props.tradeState!, loading: true, exactInput: false }} quoteResult={undefined} />);
      expect(rendered.container.querySelector('.trade-tax-breakdown')?.getAttribute('aria-hidden')).toBe('false');
      rendered.rerender(<EvmQuoteDetails {...refreshed} tradeState={{ ...props.tradeState!, loading: false }} />);
      fireEvent.click(rendered.getByRole('button', { name: '收起税率明细' }));
      rendered.rerender(<EvmQuoteDetails {...props} />);
      expect(rendered.getByRole('button', { name: '展开税率明细' }).getAttribute('aria-expanded')).toBe('false');
    });

    it.each(['chain', 'pair', 'account'] as const)('closes for a new %s and does not restore the previous pair toggle', (change) => {
      const props = detailProps();
      const rendered = render(<EvmQuoteDetails {...props} />);
      fireEvent.click(rendered.getByRole('button', { name: '展开税率明细' }));
      const changed = change === 'chain' ? { ...props, chainId: 1 }
        : change === 'pair' ? { ...props, tokenIn: props.tokenOut, tokenOut: props.tokenIn }
          : { ...props, tradeState: { ...props.tradeState!, account: '0x6666666666666666666666666666666666666666' as const } };
      rendered.rerender(<EvmQuoteDetails {...changed} />);
      expect(rendered.getByRole('button', { name: '展开税率明细' }).getAttribute('aria-expanded')).toBe('false');
      rendered.rerender(<EvmQuoteDetails {...props} />);
      expect(rendered.getByRole('button', { name: '展开税率明细' }).getAttribute('aria-expanded')).toBe('false');
    });

    it('keeps the in-flight transfer-tax probe across quote amount and route refreshes', async () => {
      const props = detailProps();
      let finishOld!: (bps: number) => void;
      const oldProbe = new Promise<number>((resolve) => { finishOld = resolve; });
      const probe = vi.fn().mockReturnValueOnce(oldProbe).mockReturnValueOnce(oldProbe).mockResolvedValue(25);
      props.quoteResult!.presentation!.probeTransferTax = probe;
      const rendered = render(<EvmQuoteDetails {...props} />);
      fireEvent.click(rendered.getByRole('button', { name: '展开税率明细' }));
      await waitFor(() => expect(probe).toHaveBeenCalledTimes(2));
      rendered.rerender(<EvmQuoteDetails {...props} quoteResult={{ ...props.quoteResult!, outputAmount: '89' }} />);
      expect(probe).toHaveBeenCalledTimes(2);
      finishOld(25);
      await oldProbe;
      await waitFor(() => expect(rendered.container.textContent).toContain('转0.25%'));
      expect(rendered.container.textContent).not.toContain('转9%');
      expect(rendered.getByRole('button', { name: '收起税率明细' }).getAttribute('aria-expanded')).toBe('true');
    });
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
        quoteResult={{ presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' },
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
        tradeState={{ exactInput: true, loading: false, baseTax: { evidence: { bps: 400, source: 'path-simulation' }, slippageBps: 500, available: true } }}
        slippageBps={500}
        slippageAuto
      />,
    );

    expect(container.textContent).toContain('总税率4%');
    expect(getByRole('button', { name: '展开税率明细' })).toBeTruthy();
    expect(container.querySelectorAll('.trade-token-tax-row')).toHaveLength(0);
  });

  it.each([
    [56, 'internal'],
    [8453, 'standard'],
  ] as const)('shares the total-tax panel and hides the path-tax row for internal markets (%s, %s)', (chainId, mode) => {
    const { container } = render(
      <QuoteDetails
        chainId={chainId}
        preview={{ previewQuoteId: 'pq_excluded', quoteSide: 'EXACT_INPUT', source: 'unified-single-plan-v7' }}
        quoteResult={{ presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture',
          taxPolicy: { id: 'configured', showPathTax: mode !== 'internal', probeTransferTax: false, tokens: {} } },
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
        tradeState={{ exactInput: true, loading: false, baseTax: { evidence: { bps: 400, source: 'path-simulation' }, slippageBps: 500, available: true } }}
        slippageBps={500}
        slippageAuto
      />,
    );

    expect(container.querySelector('.trade-tax-breakdown')).toBeTruthy();
    expect(Boolean(container.querySelector('.trade-path-tax-help'))).toBe(mode !== 'internal');
    expect(simulateTransferTaxMock).not.toHaveBeenCalled();
  });

  it('shows account-simulated additional token tax directly below the tax row', async () => {
    const { container, getByRole } = render(
      <QuoteDetails
        tradeState={{ exactInput: true, loading: false, baseTax: { evidence: { bps: 500, source: 'path-simulation' }, slippageBps: 600, available: true }, accountOutput: {
            status: 'ready',
            snapshot: { dynamicDeductionBps: 1101,
              accountAutoSlippageBps: 1_201,
              marketBufferBps: 100,
            } as never,
          } }}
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
    fireEvent.click(getByRole('button', { name: '展开税率明细' }));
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
        tradeState={{ exactInput: true, loading: false, baseTax: { evidence: { bps: 500, source: 'path-simulation' }, slippageBps: 600, available: true }, accountOutput: {
            status: 'ready',
            snapshot: { dynamicDeductionBps: 1101,
              accountAutoSlippageBps: 1_201,
              marketBufferBps: 100,
            } as never,
          } }}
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
        tradeState={{ exactInput: true, loading: false, baseTax: { evidence: { bps: 375, source: 'path-simulation' }, slippageBps: 475, available: true } }}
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
    expect(container.querySelector('[data-tax-source="manual"]')?.classList.contains('trade-tax-source-manual'))
      .toBe(true);
    fireEvent.click(getByRole('button', { name: '展开税率明细' }));
    expect(container.textContent).toContain('BNB → World Cup3.75%');
  });

  it('keeps the additional token tax row stable during a background resimulation', async () => {
    const readyResolution = {
      status: 'ready' as const,
      snapshot: { dynamicDeductionBps: 1101,
        accountAutoSlippageBps: 1_201,
        marketBufferBps: 100,
      } as never,
    };
    const rendered = render(
      <QuoteDetails
        tradeState={{ exactInput: true, loading: false, baseTax: { evidence: { bps: 500, source: 'path-simulation' }, slippageBps: 600, available: true }, accountOutput: readyResolution }}
        tokenIn={usdt}
        tokenOut={worldCup}
        slippageBps={1_201}
        slippageAuto
      />,
    );
    expect(rendered.container.textContent).toContain('代币交易附加税6.01%');

    rendered.rerender(
      <QuoteDetails
        tradeState={{ exactInput: true, loading: true, baseTax: { evidence: { bps: 500, source: 'path-simulation' }, slippageBps: 600, available: true }, accountOutput: { status: 'pending', identity: 'refreshing' } }}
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
        tradeState={{ exactInput: true, loading: false, baseTax: { evidence: { bps: 500, source: 'path-simulation' }, slippageBps: 600, available: true }, accountOutput: { status: 'waiting-allowance', identity: 'unapproved' } }}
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
        tradeState={{ exactInput: true, loading: false }}
      />,
    );
    const text = container.textContent ?? '';
    expect(text).not.toContain('自动滑点来源');
    expect(text).not.toContain('账户动态扣除');
    expect(container.querySelector('.trade-tax-breakdown')?.getAttribute('aria-hidden')).toBe('true');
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
          availableTokenAddress: worldCup.address,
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

  it('discards third-party pills when classification changes to an internal market within the same render context', () => {
    const common = {
      chainId: 56, tokenIn: bnb, tokenOut: worldCup, slippageBps: 500,
      tradeState: { exactInput: true, loading: false, contextKey: 'classifying-current-selection',
        tokenOutRisk: goPlusRisk('0', '0') },
    };
    const quote = { sourceId: 'unified-v7' as const, requestKey: 'quote', inputAmount: '1', outputAmount: '1',
      routeLabel: 'fixture', routeTokens: [bnb.address, worldCup.address], raw: {} };
    const view = render(<QuoteDetails {...common} quoteResult={{ ...quote,
      presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'same-deployment' } }} />);
    expect(view.container.textContent).toContain('卖0%');

    view.rerender(<QuoteDetails {...common} quoteResult={{ ...quote,
      presentation: { market: 'internal', executionKind: 'onchain', revision: 'same-deployment' } }}
      internalDetails={{ kind: 'openfour', availableTokenAddress: worldCup.address, buyTaxBps: 400 }} />);
    expect(view.container.textContent).toContain('World Cup买4%');
    expect(view.container.textContent).not.toContain('卖0%');
    expect(view.container.querySelector('.trade-path-tax-help')).toBeNull();

    view.rerender(<QuoteDetails {...common} />);
    expect(view.container.textContent).toContain('World Cup买4%');
    expect(view.container.textContent).not.toContain('卖0%');
    expect(view.container.querySelector('.trade-path-tax-help')).toBeNull();

    view.rerender(<QuoteDetails {...common} tokenIn={worldCup} tokenOut={bnb}
      tradeState={{ ...common.tradeState, contextKey: 'reverse-selection' }} quoteResult={{ ...quote,
        presentation: { market: 'internal', executionKind: 'onchain', revision: 'same-deployment' } }}
      internalDetails={{ kind: 'openfour', availableTokenAddress: worldCup.address, sellTaxBps: 600 }} />);
    expect(view.container.textContent).toContain('World Cup买4%卖6%');
    expect(view.container.textContent).toContain('总税率6%');
  });

  it('renders confirmed zero official tax inside the internal total-tax panel', () => {
    const { container } = render(
      <QuoteDetails
        preview={{ previewQuoteId: 'pq_zero_tax', quoteSide: 'EXACT_INPUT' }}
        tokenIn={usdt}
        tokenOut={worldCup}
        internalDetails={{
          kind: 'fourmeme',
          autoSlippageTaxBps: 0,
          availableTokenAddress: worldCup.address,
          buyTaxBps: 0,
          sellTaxBps: 0,
          transferTaxBps: 0,
        }}
        slippageBps={100}
        slippageAuto
      />,
    );

    expect(container.textContent).toContain('1%（自动）');
    expect(container.textContent).toContain('总税率0%');
    expect(container.textContent).toContain('World Cup买0%卖0%');
    expect(container.querySelector('.trade-path-tax-help')).toBeNull();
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
