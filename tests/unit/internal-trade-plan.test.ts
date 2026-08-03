import { decodeFunctionData } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { buildInternalFinalQuote } from '../../src/ecosystems/evm/domains/quotes/internal/internal-trade-plan';
import { flapTradeAbi } from '../../src/ecosystems/evm/domains/quotes/internal/flap-trade-abi';
import {
  fourMemeHelperTradeAbi,
  fourMemeStockRouterTradeAbi,
  fourMemeTradeAbi,
} from '../../src/ecosystems/evm/domains/quotes/internal/fourmeme-trade-abi';
import { openFourTradeAbi } from '../../src/ecosystems/evm/domains/quotes/internal/openfour-trade-abi';
import { ERC20_ABI } from '../../src/ecosystems/evm/domains/routefi/onchain/abi';
import type { QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';
import { clearSwapAllowanceSnapshots } from '../../src/ecosystems/evm/domains/wallet/swap-allowance-snapshot';

const readAllowanceMock = vi.hoisted(() => vi.fn());

vi.mock('../../src/ecosystems/evm/domains/wallet/allowance', () => ({
  readErc20Allowance: readAllowanceMock,
}));

const account = '0x1111111111111111111111111111111111111111' as const;
const bnb: Token = { chainId: 56, address: ZERO_ADDRESS, symbol: 'BNB', decimals: 18 };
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
const fourToken: Token = {
  chainId: 56,
  address: '0x10e99a830a5f763a3fa16c27569ac86809964444',
  symbol: 'FOUR',
  decimals: 18,
};
const flapToken: Token = {
  chainId: 56,
  address: '0x4a7cae6e093e330881d8370bb370af8757fc7777',
  symbol: 'FLAP',
  decimals: 18,
};
const openToken: Token = {
  chainId: 56,
  address: '0x7777777777777777777777777777777777777777',
  symbol: 'OPEN',
  decimals: 18,
};

describe('buildInternalFinalQuote', () => {
  beforeEach(() => {
    clearSwapAllowanceSnapshots();
    readAllowanceMock.mockReset();
  });

  it('builds a FourMeme native buy transaction without approval', async () => {
    const quote = {
      sourceId: 'fourmeme',
      requestKey: 'four-1',
      routeLabel: 'FourMeme',
      routeTokens: [bnb.address, fourToken.address],
      raw: {
        kind: 'fourmeme',
        quoteSide: 'exactIn',
        match: {
          kind: 'fourmeme',
          mainTokenAddress: fourToken.address,
          raisedTokenAddress: bnb.address,
          isSell: false,
        },
        contracts: {
          owner: '0x5c952063c7fc8610ffdb798152d69f0b9550762b',
          contract: '0x5c952063c7fc8610ffdb798152d69f0b9550762b',
          helper: '0xf251f83e40a78868fcfa3fa4599dad6494e46034',
        },
        tokenInfo: [] as unknown,
        inputAmount: 100n,
        outputAmount: 300n,
        minOutputAmount: 297n,
      },
    } as QuoteResult;

    const finalQuote = await buildInternalFinalQuote({ chainId: 56, quote, inputToken: bnb, account });
    const decoded = decodeFunctionData({ abi: fourMemeTradeAbi, data: finalQuote.swapTx.data });

    expect(finalQuote.needApprove).toBe(false);
    expect(finalQuote.approveTx).toBeUndefined();
    expect(finalQuote.swapTx.value).toBe('100');
    expect(decoded.functionName).toBe('buyTokenAMAP');
    expect(decoded.args?.[0]?.toLowerCase()).toBe(fourToken.address.toLowerCase());
    expect(decoded.args?.slice(1)).toEqual([100n, 297n]);
  });

  it('builds a FourMeme exact-output buy transaction with max funds', async () => {
    const quote = {
      sourceId: 'fourmeme',
      requestKey: 'four-exact-out',
      routeLabel: 'FourMeme',
      routeTokens: [bnb.address, fourToken.address],
      raw: {
        kind: 'fourmeme',
        quoteSide: 'exactOut',
        match: {
          kind: 'fourmeme',
          mainTokenAddress: fourToken.address,
          raisedTokenAddress: bnb.address,
          isSell: false,
        },
        contracts: {
          owner: '0x5c952063c7fc8610ffdb798152d69f0b9550762b',
          contract: '0x5c952063c7fc8610ffdb798152d69f0b9550762b',
          helper: '0xf251f83e40a78868fcfa3fa4599dad6494e46034',
        },
        tokenInfo: [] as unknown,
        inputAmount: 105n,
        requiredInputAmount: 100n,
        outputAmount: 300n,
        minOutputAmount: 300n,
      },
    } as QuoteResult;

    const finalQuote = await buildInternalFinalQuote({ chainId: 56, quote, inputToken: bnb, account });
    const decoded = decodeFunctionData({ abi: fourMemeTradeAbi, data: finalQuote.swapTx.data });

    expect(finalQuote.needApprove).toBe(false);
    expect(finalQuote.swapTx.value).toBe('105');
    expect(decoded.functionName).toBe('buyToken');
    expect(decoded.args?.[0]?.toLowerCase()).toBe(fourToken.address.toLowerCase());
    expect(decoded.args?.slice(1)).toEqual([300n, 105n]);
  });

  it('builds a FourMeme Helper3 native bridge buy without approval', async () => {
    const raisedTokenAddress = '0x02fca66c1d1afb4e2a7884261eb00f63598a7436' as const;
    const helper = '0xf251f83e40a78868fcfa3fa4599dad6494e46034' as const;
    const quote = {
      sourceId: 'fourmeme',
      requestKey: 'four-native-bridge',
      routeLabel: 'FourMeme',
      routeTokens: [bnb.address, fourToken.address],
      raw: {
        kind: 'fourmeme',
        execution: 'native-buy',
        quoteSide: 'exactIn',
        match: {
          kind: 'fourmeme',
          mainTokenAddress: fourToken.address,
          raisedTokenAddress,
          isSell: false,
        },
        contracts: {
          owner: '0x5c952063c7fc8610ffdb798152d69f0b9550762b',
          contract: '0x5c952063c7fc8610ffdb798152d69f0b9550762b',
          helper,
        },
        tokenInfo: [] as unknown,
        inputAmount: 100n,
        outputAmount: 300n,
        minOutputAmount: 297n,
        nativeBuyRoute: { kind: 'helper3' },
      },
    } as QuoteResult;

    const finalQuote = await buildInternalFinalQuote({ chainId: 56, quote, inputToken: bnb, account });
    const decoded = decodeFunctionData({
      abi: fourMemeHelperTradeAbi,
      data: finalQuote.swapTx.data,
    });

    expect(finalQuote.needApprove).toBe(false);
    expect(finalQuote.swapTx.to.toLowerCase()).toBe(helper);
    expect(finalQuote.swapTx.value).toBe('100');
    expect(decoded.functionName).toBe('buyWithEth');
    expect(decoded.args[0]).toBe(0n);
    expect(decoded.args[1].toLowerCase()).toBe(fourToken.address);
    expect(decoded.args.slice(2)).toEqual([account, 100n, 297n]);
    expect(readAllowanceMock).not.toHaveBeenCalled();
  });

  it('builds a FourMeme Pancake V3 stock bridge buy without approval', async () => {
    const raisedTokenAddress = '0x02Fca66C1D1aFB4E2A7884261eB00F63598a7436' as const;
    const stockRouter = '0x1de460f363AF910f51726DEf188F9004276Bf4bc' as const;
    const stockV3Factory = '0x0BFbCF9fa4f9C56B0F40a671Ad40E0805A091865' as const;
    const pool = '0xdEbed59510885E29CE1D3DA0e5412d49D21f0354' as const;
    const quote = {
      sourceId: 'fourmeme',
      requestKey: 'four-stock-native-bridge',
      routeLabel: 'Pancake V3 → FourMeme',
      routeTokens: [bnb.address, raisedTokenAddress, fourToken.address],
      raw: {
        kind: 'fourmeme',
        execution: 'native-buy',
        quoteSide: 'exactIn',
        match: {
          kind: 'fourmeme',
          mainTokenAddress: fourToken.address,
          raisedTokenAddress,
          isSell: false,
        },
        contracts: {
          owner: '0x5c952063c7fc8610ffdb798152d69f0b9550762b',
          contract: '0x5c952063c7fc8610ffdb798152d69f0b9550762b',
          helper: '0xf251f83e40a78868fcfa3fa4599dad6494e46034',
          stockRouter,
          stockV3Factory,
        },
        tokenInfo: [] as unknown,
        inputAmount: 100n,
        outputAmount: 300n,
        minOutputAmount: 297n,
        nativeBuyRoute: {
          kind: 'pancake-v3-stock',
          router: stockRouter,
          factory: stockV3Factory,
          pool,
          fee: 2500,
          tokenMiddle: raisedTokenAddress,
        },
      },
    } as QuoteResult;

    const before = Math.floor(Date.now() / 1000);
    const finalQuote = await buildInternalFinalQuote({ chainId: 56, quote, inputToken: bnb, account });
    const after = Math.floor(Date.now() / 1000);
    const decoded = decodeFunctionData({
      abi: fourMemeStockRouterTradeAbi,
      data: finalQuote.swapTx.data,
    });
    const params = decoded.args[0];

    expect(finalQuote.needApprove).toBe(false);
    expect(finalQuote.swapTx.to).toBe(stockRouter);
    expect(finalQuote.swapTx.value).toBe('100');
    expect(decoded.functionName).toBe('buyMemeToken2');
    expect(params.route).toBe('v3');
    expect(params.fee).toBe(2500);
    expect(params.factory).toBe(stockV3Factory);
    expect(params.tokenMiddle).toBe(raisedTokenAddress);
    expect(params.token.toLowerCase()).toBe(fourToken.address);
    expect(params.recipient).toBe(account);
    expect(params.amountIn).toBe(100n);
    expect(params.amountOutMinimum).toBe(297n);
    expect(params.deadline).toBeGreaterThanOrEqual(BigInt(before + 20 * 60));
    expect(params.deadline).toBeLessThanOrEqual(BigInt(after + 20 * 60));
    expect(readAllowanceMock).not.toHaveBeenCalled();
  });

  it('builds a FourMeme exact-output sell transaction with capped token input', async () => {
    readAllowanceMock.mockResolvedValue(10n);
    const quote = {
      sourceId: 'fourmeme',
      requestKey: 'four-sell-exact-out',
      routeLabel: 'FourMeme',
      routeTokens: [fourToken.address, usdt.address],
      raw: {
        kind: 'fourmeme',
        quoteSide: 'exactOut',
        match: {
          kind: 'fourmeme',
          mainTokenAddress: fourToken.address,
          raisedTokenAddress: usdt.address,
          isSell: true,
        },
        contracts: {
          owner: '0x5c952063c7fc8610ffdb798152d69f0b9550762b',
          contract: '0x5c952063c7fc8610ffdb798152d69f0b9550762b',
          helper: '0xf251f83e40a78868fcfa3fa4599dad6494e46034',
        },
        tokenInfo: [] as unknown,
        inputAmount: 105n,
        requiredInputAmount: 100n,
        outputAmount: 300n,
        minOutputAmount: 300n,
      },
    } as QuoteResult;

    const finalQuote = await buildInternalFinalQuote({
      chainId: 56,
      quote,
      inputToken: fourToken,
      account,
      approvalMode: 'exact',
    });
    const decoded = decodeFunctionData({ abi: fourMemeTradeAbi, data: finalQuote.swapTx.data });

    expect(finalQuote.needApprove).toBe(true);
    expect(finalQuote.approveTx?.to).toBe(fourToken.address);
    const approval = decodeFunctionData({ abi: ERC20_ABI, data: finalQuote.approveTx!.data });
    expect(approval.functionName).toBe('approve');
    expect((approval.args?.[0] as string).toLowerCase()).toBe('0x5c952063c7fc8610ffdb798152d69f0b9550762b');
    expect(approval.args?.[1]).toBe(105n);
    expect(decoded.functionName).toBe('sellToken');
    expect(decoded.args?.[0]?.toLowerCase()).toBe(fourToken.address.toLowerCase());
    expect(decoded.args?.slice(1)).toEqual([105n, 300n]);
  });

  it('builds approval and Flap swap transaction when ERC20 allowance is insufficient', async () => {
    readAllowanceMock.mockResolvedValue(10n);
    const quote = {
      sourceId: 'flap',
      requestKey: 'flap-1',
      routeLabel: 'Flap',
      routeTokens: [usdt.address, flapToken.address],
      raw: {
        kind: 'flap',
        match: {
          kind: 'flap',
          mainTokenAddress: flapToken.address,
          raisedTokenAddress: usdt.address,
          isSell: false,
        },
        contracts: {
          owner: '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0',
          contract: '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0',
        },
        tokenInfo: {} as unknown,
        inputAmount: 100n,
        outputAmount: 200n,
        minOutputAmount: 198n,
      },
    } as QuoteResult;

    const finalQuote = await buildInternalFinalQuote({
      chainId: 56,
      quote,
      inputToken: usdt,
      account,
      approvalMode: 'exact',
    });
    const decoded = decodeFunctionData({ abi: flapTradeAbi, data: finalQuote.swapTx.data });

    expect(finalQuote.needApprove).toBe(true);
    expect(finalQuote.approveTx?.to).toBe(usdt.address);
    const approval = decodeFunctionData({ abi: ERC20_ABI, data: finalQuote.approveTx!.data });
    expect(approval.functionName).toBe('approve');
    expect((approval.args?.[0] as string).toLowerCase()).toBe('0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0');
    expect(approval.args?.[1]).toBe(100n);
    expect(finalQuote.swapTx.value).toBeUndefined();
    expect(decoded.functionName).toBe('swapExactInput');
    const params = decoded.args?.[0] as {
      inputToken: string;
      outputToken: string;
      inputAmount: bigint;
      minOutputAmount: bigint;
      permitData: string;
    };
    expect(params).toMatchObject({
      inputAmount: 100n,
      minOutputAmount: 198n,
      permitData: '0x',
    });
    expect(params.inputToken.toLowerCase()).toBe(usdt.address.toLowerCase());
    expect(params.outputToken.toLowerCase()).toBe(flapToken.address.toLowerCase());
  });

  it('uses Flap quote token address for native buy transaction params while sending native value', async () => {
    const quote = {
      sourceId: 'flap',
      requestKey: 'flap-native-buy',
      routeLabel: 'Flap',
      routeTokens: [bnb.address, flapToken.address],
      raw: {
        kind: 'flap',
        match: {
          kind: 'flap',
          mainTokenAddress: flapToken.address,
          raisedTokenAddress: bnb.address,
          isSell: false,
        },
        contracts: {
          owner: '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0',
          contract: '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0',
        },
        tokenInfo: { quoteTokenAddress: wbnb.address },
        inputAmount: 100n,
        outputAmount: 200n,
        minOutputAmount: 198n,
      },
    } as QuoteResult;

    const finalQuote = await buildInternalFinalQuote({ chainId: 56, quote, inputToken: bnb, account });
    const decoded = decodeFunctionData({ abi: flapTradeAbi, data: finalQuote.swapTx.data });
    const params = decoded.args?.[0] as { inputToken: string; outputToken: string };

    expect(finalQuote.needApprove).toBe(false);
    expect(finalQuote.swapTx.value).toBe('100');
    expect(params.inputToken.toLowerCase()).toBe(wbnb.address.toLowerCase());
    expect(params.outputToken.toLowerCase()).toBe(flapToken.address.toLowerCase());
  });

  it('uses the native sentinel for a Flap non-native raised-token bridge buy', async () => {
    const raisedTokenAddress = '0x02fca66c1d1afb4e2a7884261eb00f63598a7436' as const;
    const quote = {
      sourceId: 'flap',
      requestKey: 'flap-native-bridge',
      routeLabel: 'Flap',
      routeTokens: [bnb.address, flapToken.address],
      raw: {
        kind: 'flap',
        execution: 'native-buy',
        match: {
          kind: 'flap',
          mainTokenAddress: flapToken.address,
          raisedTokenAddress,
          isSell: false,
        },
        contracts: {
          owner: '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0',
          contract: '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0',
        },
        tokenInfo: {
          quoteTokenAddress: raisedTokenAddress,
          nativeToQuoteSwapEnabled: true,
        },
        inputAmount: 100n,
        outputAmount: 200n,
        minOutputAmount: 198n,
      },
    } as QuoteResult;

    const finalQuote = await buildInternalFinalQuote({ chainId: 56, quote, inputToken: bnb, account });
    const decoded = decodeFunctionData({ abi: flapTradeAbi, data: finalQuote.swapTx.data });
    const params = decoded.args?.[0] as { inputToken: string; outputToken: string };

    expect(finalQuote.needApprove).toBe(false);
    expect(finalQuote.swapTx.value).toBe('100');
    expect(params.inputToken.toLowerCase()).toBe(ZERO_ADDRESS);
    expect(params.outputToken.toLowerCase()).toBe(flapToken.address);
    expect(readAllowanceMock).not.toHaveBeenCalled();
  });

  it('rejects a stale Flap bridge quote when the contract capability flag is disabled', async () => {
    const raisedTokenAddress = '0x02fca66c1d1afb4e2a7884261eb00f63598a7436' as const;
    const quote = {
      sourceId: 'flap',
      requestKey: 'flap-native-bridge-disabled',
      routeLabel: 'Flap',
      routeTokens: [bnb.address, flapToken.address],
      raw: {
        kind: 'flap',
        execution: 'native-buy',
        match: {
          kind: 'flap',
          mainTokenAddress: flapToken.address,
          raisedTokenAddress,
          isSell: false,
        },
        contracts: {
          owner: '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0',
          contract: '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0',
        },
        tokenInfo: {
          quoteTokenAddress: raisedTokenAddress,
          nativeToQuoteSwapEnabled: false,
        },
        inputAmount: 100n,
        outputAmount: 200n,
        minOutputAmount: 198n,
      },
    } as QuoteResult;

    await expect(buildInternalFinalQuote({
      chainId: 56,
      quote,
      inputToken: bnb,
      account,
    })).rejects.toThrow();
  });

  it('uses Flap quote token address for native sell output transaction params', async () => {
    readAllowanceMock.mockResolvedValue(10n);
    const quote = {
      sourceId: 'flap',
      requestKey: 'flap-native-sell',
      routeLabel: 'Flap',
      routeTokens: [flapToken.address, bnb.address],
      raw: {
        kind: 'flap',
        match: {
          kind: 'flap',
          mainTokenAddress: flapToken.address,
          raisedTokenAddress: bnb.address,
          isSell: true,
        },
        contracts: {
          owner: '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0',
          contract: '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0',
        },
        tokenInfo: { quoteTokenAddress: wbnb.address },
        inputAmount: 100n,
        outputAmount: 90n,
        minOutputAmount: 88n,
      },
    } as QuoteResult;

    const finalQuote = await buildInternalFinalQuote({ chainId: 56, quote, inputToken: flapToken, account });
    const decoded = decodeFunctionData({ abi: flapTradeAbi, data: finalQuote.swapTx.data });
    const params = decoded.args?.[0] as { inputToken: string; outputToken: string };

    expect(finalQuote.needApprove).toBe(true);
    expect(params.inputToken.toLowerCase()).toBe(flapToken.address.toLowerCase());
    expect(params.outputToken.toLowerCase()).toBe(wbnb.address.toLowerCase());
  });

  it('builds an OpenFour native exact-input buy transaction', async () => {
    const quote = {
      sourceId: 'openfour',
      requestKey: 'openfour-buy',
      routeLabel: 'OpenFour',
      routeTokens: [bnb.address, openToken.address],
      raw: {
        kind: 'openfour',
        quoteSide: 'exactIn',
        match: {
          kind: 'openfour',
          mainTokenAddress: openToken.address,
          raisedTokenAddress: bnb.address,
          isSell: false,
        },
        contracts: {
          contract: '0xebe7b6c1089d9f72ad07f34e36d898e44e5e27f3',
          helper: '0x97da82f56fef1a0b974587a48135fa9da2a4e905',
        },
        runtime: {} as unknown,
        snapshot: {} as unknown,
        estimate: {} as unknown,
        inputAmount: 100n,
        outputAmount: 300n,
        minOutputAmount: 297n,
      },
    } as QuoteResult;

    const finalQuote = await buildInternalFinalQuote({ chainId: 56, quote, inputToken: bnb, account });
    const decoded = decodeFunctionData({ abi: openFourTradeAbi, data: finalQuote.swapTx.data });

    expect(finalQuote.needApprove).toBe(false);
    expect(finalQuote.swapTx.value).toBe('100');
    expect(decoded.functionName).toBe('buyByBudget');
    expect(decoded.args?.[0]?.toLowerCase()).toBe(openToken.address.toLowerCase());
    expect(decoded.args?.slice(1)).toEqual([100n, 297n, 0n, '0x']);
  });

  it('builds an OpenFour native exact-output buy transaction with max funds', async () => {
    const quote = {
      sourceId: 'openfour',
      requestKey: 'openfour-buy-out',
      routeLabel: 'OpenFour',
      routeTokens: [bnb.address, openToken.address],
      raw: {
        kind: 'openfour',
        quoteSide: 'exactOut',
        match: {
          kind: 'openfour',
          mainTokenAddress: openToken.address,
          raisedTokenAddress: bnb.address,
          isSell: false,
        },
        contracts: {
          contract: '0xebe7b6c1089d9f72ad07f34e36d898e44e5e27f3',
          helper: '0x97da82f56fef1a0b974587a48135fa9da2a4e905',
        },
        runtime: {} as unknown,
        snapshot: {} as unknown,
        estimate: {} as unknown,
        inputAmount: 105n,
        requiredInputAmount: 100n,
        outputAmount: 300n,
        minOutputAmount: 300n,
        maxInputAmount: 105n,
      },
    } as QuoteResult;

    const finalQuote = await buildInternalFinalQuote({ chainId: 56, quote, inputToken: bnb, account });
    const decoded = decodeFunctionData({ abi: openFourTradeAbi, data: finalQuote.swapTx.data });

    expect(finalQuote.swapTx.value).toBe('105');
    expect(decoded.functionName).toBe('buy');
    expect(decoded.args?.[0]?.toLowerCase()).toBe(openToken.address.toLowerCase());
    expect(decoded.args?.slice(1)).toEqual([300n, 105n, 0n, '0x']);
  });

  it('builds approval and OpenFour sell transaction when ERC20 allowance is insufficient', async () => {
    readAllowanceMock.mockResolvedValue(10n);
    const quote = {
      sourceId: 'openfour',
      requestKey: 'openfour-sell',
      routeLabel: 'OpenFour',
      routeTokens: [openToken.address, usdt.address],
      raw: {
        kind: 'openfour',
        quoteSide: 'exactIn',
        match: {
          kind: 'openfour',
          mainTokenAddress: openToken.address,
          raisedTokenAddress: usdt.address,
          isSell: true,
        },
        contracts: {
          contract: '0xebe7b6c1089d9f72ad07f34e36d898e44e5e27f3',
          helper: '0x97da82f56fef1a0b974587a48135fa9da2a4e905',
        },
        runtime: {} as unknown,
        snapshot: {} as unknown,
        estimate: {} as unknown,
        inputAmount: 100n,
        outputAmount: 90n,
        minOutputAmount: 88n,
      },
    } as QuoteResult;

    const finalQuote = await buildInternalFinalQuote({
      chainId: 56,
      quote,
      inputToken: openToken,
      account,
      approvalMode: 'exact',
    });
    const decoded = decodeFunctionData({ abi: openFourTradeAbi, data: finalQuote.swapTx.data });

    expect(finalQuote.needApprove).toBe(true);
    expect(finalQuote.approveTx?.to).toBe(openToken.address);
    const approval = decodeFunctionData({ abi: ERC20_ABI, data: finalQuote.approveTx!.data });
    expect(approval.functionName).toBe('approve');
    expect((approval.args?.[0] as string).toLowerCase()).toBe('0xebe7b6c1089d9f72ad07f34e36d898e44e5e27f3');
    expect(approval.args?.[1]).toBe(100n);
    expect(decoded.functionName).toBe('sell');
    expect(decoded.args?.[0]?.toLowerCase()).toBe(openToken.address.toLowerCase());
    expect(decoded.args?.slice(1)).toEqual([100n, 88n, 0n, '0x']);
  });

  it('builds OpenFour sell exact-output transaction using max input and requested output', async () => {
    readAllowanceMock.mockResolvedValue(110n);
    const quote = {
      sourceId: 'openfour',
      requestKey: 'openfour-sell-out',
      routeLabel: 'OpenFour',
      routeTokens: [openToken.address, usdt.address],
      raw: {
        kind: 'openfour',
        quoteSide: 'exactOut',
        match: {
          kind: 'openfour',
          mainTokenAddress: openToken.address,
          raisedTokenAddress: usdt.address,
          isSell: true,
        },
        contracts: {
          contract: '0xebe7b6c1089d9f72ad07f34e36d898e44e5e27f3',
          helper: '0x97da82f56fef1a0b974587a48135fa9da2a4e905',
        },
        runtime: {} as unknown,
        snapshot: {} as unknown,
        estimate: {} as unknown,
        inputAmount: 105n,
        requiredInputAmount: 100n,
        outputAmount: 100n,
        minOutputAmount: 100n,
        maxInputAmount: 105n,
      },
    } as QuoteResult;

    const finalQuote = await buildInternalFinalQuote({ chainId: 56, quote, inputToken: openToken, account });
    const decoded = decodeFunctionData({ abi: openFourTradeAbi, data: finalQuote.swapTx.data });

    expect(finalQuote.needApprove).toBe(false);
    expect(decoded.functionName).toBe('sell');
    expect(decoded.args?.[0]?.toLowerCase()).toBe(openToken.address.toLowerCase());
    expect(decoded.args?.slice(1)).toEqual([105n, 100n, 0n, '0x']);
  });
});
