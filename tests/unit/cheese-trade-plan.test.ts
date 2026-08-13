import { decodeFunctionData } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { getCheeseContracts } from '../../src/ecosystems/evm/domains/quotes/internal/cheese-contracts';
import type { CheeseRawQuote, CheeseRuntime } from '../../src/ecosystems/evm/domains/quotes/internal/cheese-quote-model';
import { cheeseTradeAbi } from '../../src/ecosystems/evm/domains/quotes/internal/cheese-trade-abi';
import { buildInternalFinalQuote } from '../../src/ecosystems/evm/domains/quotes/internal/internal-trade-plan';
import type { QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import { ERC20_ABI } from '../../src/ecosystems/evm/domains/routefi/onchain/abi';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import { clearSwapAllowanceSnapshots } from '../../src/ecosystems/evm/domains/wallet/swap-allowance-snapshot';

const readAllowanceMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/ecosystems/evm/domains/wallet/allowance', () => ({
  readErc20Allowance: readAllowanceMock,
}));

const account = '0x1111111111111111111111111111111111111111' as const;
const fundManager = '0x2222222222222222222222222222222222222222' as const;
const cheeseToken: Token = {
  chainId: 56,
  address: '0x6977804f1b60068fd2f575bfd647a90739c36666',
  symbol: 'CHEESE',
  decimals: 18,
};
const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 };
const usdc: Token = {
  chainId: 56,
  address: '0x3333333333333333333333333333333333333333',
  symbol: 'USDC',
  decimals: 6,
};

function runtime(quoteToken: string): CheeseRuntime {
  return {
    index: 1n,
    token: cheeseToken.address,
    quoteToken: quoteToken as `0x${string}`,
    fundManager,
    initialBase: 1n,
    initialQuote: 1n,
    totalSellingBase: 1n,
    reserveBase: 1n,
    reserveQuote: 1n,
    state: 0,
    listedAt: 1n,
    tokenType: 0,
  };
}

function quote(input: { quoteToken: Token; isSell: boolean }): QuoteResult {
  const contracts = getCheeseContracts(56);
  if (!contracts) throw new Error('Cheese contracts missing');
  const raw: CheeseRawQuote = {
    kind: 'cheese',
    quoteSide: 'exactIn',
    match: {
      kind: 'cheese',
      mainTokenAddress: cheeseToken.address,
      raisedTokenAddress: input.quoteToken.address,
      isSell: input.isSell,
    },
    contracts,
    runtime: runtime(input.quoteToken.address),
    inputAmount: 100n,
    outputAmount: 200n,
    minOutputAmount: 198n,
  };
  return {
    sourceId: 'cheese',
    requestKey: 'cheese-trade',
    routeLabel: 'Cheese',
    routeTokens: input.isSell
      ? [cheeseToken.address, input.quoteToken.address]
      : [input.quoteToken.address, cheeseToken.address],
    raw,
  };
}

describe('Cheese final trade plan', () => {
  beforeEach(() => {
    clearSwapAllowanceSnapshots();
    readAllowanceMock.mockReset();
  });

  it('builds a native buy with the graduate method and an exact custom-error fallback', async () => {
    const finalQuote = await buildInternalFinalQuote({
      chainId: 56,
      quote: quote({ quoteToken: bnb, isSell: false }),
      inputToken: bnb,
      account,
    });
    const primary = decodeFunctionData({ abi: cheeseTradeAbi, data: finalQuote.swapTx.data });
    const fallback = decodeFunctionData({
      abi: cheeseTradeAbi,
      data: finalQuote.swapTx.estimateGasFallback!.data,
    });

    expect(finalQuote.needApprove).toBe(false);
    expect(finalQuote.swapTx.to).toBe(getCheeseContracts(56)?.contract);
    expect(finalQuote.swapTx.value).toBe('100');
    expect(primary.functionName).toBe('buyBondingCurveAndGraduate');
    expect(primary.args).toEqual([fundManager, 100n, 198n]);
    expect(fallback.functionName).toBe('buyBondingCurve');
    expect(fallback.args).toEqual([fundManager, 100n, 198n]);
  });

  it('approves the exact ERC20 quote token to PoolManager and sends no native value', async () => {
    readAllowanceMock.mockResolvedValue(0n);
    const finalQuote = await buildInternalFinalQuote({
      chainId: 56,
      quote: quote({ quoteToken: usdc, isSell: false }),
      inputToken: usdc,
      account,
      approvalMode: 'exact',
    });
    const approval = decodeFunctionData({ abi: ERC20_ABI, data: finalQuote.approveTx!.data });

    expect(finalQuote.needApprove).toBe(true);
    expect(finalQuote.swapTx.value).toBeUndefined();
    expect(finalQuote.approveTx?.to).toBe(usdc.address);
    expect(approval.args?.[0]).toBe(getCheeseContracts(56)?.contract);
    expect(approval.args?.[1]).toBe(100n);
  });

  it('rejects a changed input token before reading or granting allowance', async () => {
    await expect(buildInternalFinalQuote({
      chainId: 56,
      quote: quote({ quoteToken: usdc, isSell: false }),
      inputToken: bnb,
      account,
    })).rejects.toThrow('CHEESE_INPUT_TOKEN_CHANGED');

    expect(readAllowanceMock).not.toHaveBeenCalled();
  });

  it('sells the Cheese token through PoolManager with token allowance', async () => {
    readAllowanceMock.mockResolvedValue(0n);
    const finalQuote = await buildInternalFinalQuote({
      chainId: 56,
      quote: quote({ quoteToken: bnb, isSell: true }),
      inputToken: cheeseToken,
      account,
      approvalMode: 'exact',
    });
    const trade = decodeFunctionData({ abi: cheeseTradeAbi, data: finalQuote.swapTx.data });

    expect(finalQuote.needApprove).toBe(true);
    expect(finalQuote.approval?.spender).toBe(getCheeseContracts(56)?.contract);
    expect(finalQuote.swapTx.value).toBeUndefined();
    expect(finalQuote.swapTx.estimateGasFallback).toBeUndefined();
    expect(trade.functionName).toBe('sellBondingCurve');
    expect(trade.args).toEqual([fundManager, 100n, 198n]);
  });
});
