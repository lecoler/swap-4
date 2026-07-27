import { describe, expect, it } from 'vitest';
import { SOL_NATIVE_TOKEN_ID, USDT_MINT, WSOL_MINT } from '../../src/ecosystems/solana/domains/config';
import { buildSolanaQuoteUrl, fetchSolanaQuote } from '../../src/ecosystems/solana/domains/quote';
import type { SolanaToken } from '../../src/ecosystems/solana/domains/types';

const sol: SolanaToken = { id: SOL_NATIVE_TOKEN_ID, mint: SOL_NATIVE_TOKEN_ID, symbol: 'SOL', name: 'Solana', decimals: 9 };
const usdt: SolanaToken = { id: USDT_MINT, mint: USDT_MINT, symbol: 'USDT', name: 'Tether USD', decimals: 6 };
const nvidiaXStock: SolanaToken = {
  id: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh',
  mint: 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh',
  symbol: 'NVDAx',
  name: 'NVIDIA xStock',
  decimals: 8,
};

describe('solana quote runtime', () => {
  it('includes platform fees for non-Token2022 quotes', () => {
    const url = new URL(buildSolanaQuoteUrl({
      inputMint: SOL_NATIVE_TOKEN_ID,
      outputMint: USDT_MINT,
      rawAmount: '1000',
      slippageBps: 50,
      inputToken: sol,
      outputToken: usdt,
    }));

    expect(url.searchParams.get('inputMint')).toBe(WSOL_MINT);
    expect(url.searchParams.get('platformFeeBps')).toBe('100');
    expect(url.searchParams.get('slippageBps')).toBe('50');
  });

  it('omits platform fees and manual slippage for Token2022 dynamic slippage quotes', () => {
    const url = new URL(buildSolanaQuoteUrl({
      inputMint: USDT_MINT,
      outputMint: SOL_NATIVE_TOKEN_ID,
      rawAmount: '1000',
      slippageBps: 50,
      dynamicSlippage: true,
      hasToken2022: true,
      inputToken: usdt,
      outputToken: sol,
    }));

    expect(url.searchParams.get('outputMint')).toBe(WSOL_MINT);
    expect(url.searchParams.has('platformFeeBps')).toBe(false);
    expect(url.searchParams.has('slippageBps')).toBe(false);
    expect(url.searchParams.get('dynamicSlippage')).toBe('true');
  });

  it('maps quote responses into UI-preserving trade data', async () => {
    const fetcher = async () => new Response(JSON.stringify({
      inputMint: WSOL_MINT,
      outputMint: USDT_MINT,
      inAmount: '1000000000',
      outAmount: '150000000',
      otherAmountThreshold: '149000000',
      priceImpactPct: '0.1',
      swapUsdValue: '150',
      routePlan: [{ percent: 100 }],
    }));

    const trade = await fetchSolanaQuote({
      inputMint: SOL_NATIVE_TOKEN_ID,
      outputMint: USDT_MINT,
      rawAmount: '1000000000',
      inputToken: sol,
      outputToken: usdt,
    }, { fetcher });

    expect(trade.inputToken).toBe(sol);
    expect(trade.outputToken).toBe(usdt);
    expect(trade.outputAmount).toBe('150000000');
    expect(trade.minimumAmount).toBe('149000000');
    expect(trade.routePlan).toEqual([{ percent: 100 }]);
  });

  it('detects Token2022 mints before quoting and removes unsupported platform fees', async () => {
    let quoteUrl = '';
    const quoteFetcher = async (input: string | URL | Request) => {
      quoteUrl = String(input);
      return new Response(JSON.stringify({
        inputMint: WSOL_MINT,
        outputMint: nvidiaXStock.mint,
        inAmount: '100000000',
        outAmount: '3750000',
      }));
    };
    const tokenProgramFetcher = async () => new Response(JSON.stringify({
      jsonrpc: '2.0',
      result: {
        value: {
          owner: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
        },
      },
    }));

    const trade = await fetchSolanaQuote({
      inputMint: SOL_NATIVE_TOKEN_ID,
      outputMint: nvidiaXStock.mint,
      rawAmount: '100000000',
      inputToken: sol,
      outputToken: nvidiaXStock,
    }, { fetcher: quoteFetcher, tokenProgramFetcher });

    expect(new URL(quoteUrl).searchParams.has('platformFeeBps')).toBe(false);
    expect(trade.hasToken2022).toBe(true);
  });

  it('throws normalized quote errors', async () => {
    const fetcher = async () => new Response(JSON.stringify({ error: 'bad quote' }), { status: 400 });
    await expect(fetchSolanaQuote({
      inputMint: SOL_NATIVE_TOKEN_ID,
      outputMint: USDT_MINT,
      rawAmount: '1',
      inputToken: sol,
      outputToken: usdt,
    }, { fetcher })).rejects.toThrow('bad quote');
  });
});
