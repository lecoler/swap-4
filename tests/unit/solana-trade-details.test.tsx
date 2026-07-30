import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { SolanaRouteDetailsDialog } from '../../src/ecosystems/solana/components/SolanaRouteDetailsDialog';
import { SolanaSettingsDialog } from '../../src/ecosystems/solana/components/SolanaSettingsDialog';
import { SolanaTradeDetails } from '../../src/ecosystems/solana/components/SolanaTradeDetails';
import { SOL_NATIVE_TOKEN_ID, USDC_MINT, USDT_MINT, WSOL_MINT } from '../../src/ecosystems/solana/domains/config';
import type { SolanaToken, SolanaTrade } from '../../src/ecosystems/solana/domains/types';

const sol: SolanaToken = { id: WSOL_MINT, mint: WSOL_MINT, symbol: 'SOL', name: 'Wrapped SOL', decimals: 9 };
const usdc: SolanaToken = { id: USDC_MINT, mint: USDC_MINT, symbol: 'USDC', name: 'USD Coin', decimals: 6 };
const usdt: SolanaToken = { id: USDT_MINT, mint: USDT_MINT, symbol: 'USDT', name: 'Tether USD', decimals: 6 };

const trade: SolanaTrade = {
  inputToken: sol,
  outputToken: usdt,
  inputAmount: '1000000000',
  outputAmount: '149900000',
  minimumAmount: '149000000',
  priceImpactPct: '0.0011565659176566836259463105',
  swapUsdValue: '150',
  routePlan: [
    {
      percent: 100,
      swapInfo: {
        label: 'Orca',
        ammKey: '11111111111111111111111111111111',
        inputMint: WSOL_MINT,
        outputMint: USDC_MINT,
        inAmount: '1000000000',
        outAmount: '150000000',
        feeAmount: '2500',
        feeMint: USDC_MINT,
      },
    },
    {
      percent: 100,
      swapInfo: {
        label: 'Raydium',
        ammKey: '22222222222222222222222222222222',
        inputMint: USDC_MINT,
        outputMint: USDT_MINT,
        inAmount: '150000000',
        outAmount: '149900000',
      },
    },
  ],
};

describe('Solana trade details UI', () => {
  it('formats long price impact and renders a compact route path', () => {
    render(
      <SolanaTradeDetails
        trade={trade}
        tokenIn={sol}
        tokenOut={usdt}
        tokens={[sol, usdc, usdt]}
        slippageBps={500}
        onOpenRouteDetails={vi.fn()}
      />,
    );

    expect(screen.getByText('0.0012%')).toBeTruthy();
    expect(screen.getByText('SOL')).toBeTruthy();
    expect(screen.getByText('USDC')).toBeTruthy();
    expect(screen.getByText('USDT')).toBeTruthy();
    expect(screen.queryByAltText('USDC')).toBeNull();
    expect(screen.getByText('Orca')).toBeTruthy();
    expect(screen.getByText('Raydium')).toBeTruthy();
    expect(document.querySelector('.solana-route-path')?.classList.contains('route-path-with-hops')).toBe(true);
    expect(document.querySelectorAll('.quote-details .route-hop-arrow-svg')).toHaveLength(2);
    expect(document.querySelector('.solana-route-path')?.textContent?.startsWith('SOL')).toBe(true);
  });

  it('shows a 1:1 price and direct route for native SOL wrapping', () => {
    const nativeSol: SolanaToken = {
      id: 'native-sol',
      mint: SOL_NATIVE_TOKEN_ID,
      symbol: 'SOL',
      name: 'Solana',
      decimals: 9,
      isNative: true,
    };
    const wrappedSol: SolanaToken = { ...sol, symbol: 'WSOL' };

    render(
      <SolanaTradeDetails
        tokenIn={nativeSol}
        tokenOut={wrappedSol}
        tokens={[nativeSol, wrappedSol]}
        slippageBps={500}
      />,
    );

    expect(screen.getByText('1 WSOL = 1 SOL')).toBeTruthy();
    expect(screen.getByText('兑换路径').parentElement?.textContent).toContain('SOLWSOL');
    expect(screen.queryByText('滑点上限')).toBeNull();
  });

  it('does not show a transfer fee row for Token-2022 swaps', () => {
    const token2022Usdt: SolanaToken = { ...usdt, isToken2022: true };

    render(
      <SolanaTradeDetails
        trade={{ ...trade, outputToken: token2022Usdt }}
        tokenIn={sol}
        tokenOut={token2022Usdt}
        tokens={[sol, usdc, token2022Usdt]}
        slippageBps={500}
      />,
    );

    expect(screen.queryByText('转账费')).toBeNull();
  });

  it('shows Solana route amounts, fees, share, and copyable AMM keys when available', () => {
    render(
      <SolanaRouteDetailsDialog
        open
        routePlan={trade.routePlan}
        tokens={[sol, usdc, usdt]}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText('Orca -> Raydium')).toBeTruthy();
    expect(screen.queryByAltText('SOL')).toBeNull();
    expect(screen.getByText('SOL')).toBeTruthy();
    expect(screen.getAllByText('USDC')).toHaveLength(2);
    expect(screen.getByText('USDT')).toBeTruthy();
    expect(document.querySelectorAll('.solana-route-flow .solana-route-arrow-icon')).toHaveLength(2);
    expect(screen.getByText('1 SOL')).toBeTruthy();
    expect(screen.getAllByText('150 USDC')).toHaveLength(2);
    expect(screen.getByText('0.0025 USDC')).toBeTruthy();
    expect(screen.getAllByText('路线占比')).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: '复制AMM' })).toHaveLength(2);
  });

  it('explains Solana priority fee from the settings dialog', async () => {
    render(
      <SolanaSettingsDialog
        open
        themeMode="light"
        slippageBps={500}
        autoSlippageEnabled={false}
        priorityLevel="medium"
        onClose={vi.fn()}
        onThemeChange={vi.fn()}
        onSlippage={vi.fn()}
        onAutoSlippageChange={vi.fn()}
        onPriorityLevel={vi.fn()}
      />,
    );

    const helpButton = screen.getByRole('button', { name: '优先费说明' });
    fireEvent.mouseEnter(helpButton);

    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip.textContent).toContain('Solana 验证节点');
    expect(tooltip.textContent).toContain('网络拥堵');
    expect(screen.queryByRole('button', { name: '最低' })).toBeNull();
    expect(screen.getByRole('button', { name: '极高' })).toBeTruthy();
  });
});
