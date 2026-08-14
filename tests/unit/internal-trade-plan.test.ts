import { decodeFunctionData } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { buildInternalPoolSessionKey } from '../../src/ecosystems/evm/domains/quotes/internal/internal-pool-types';
import { buildInternalFinalQuote } from '../../src/ecosystems/evm/domains/quotes/internal/internal-trade-plan';
import { flapTradeAbi } from '../../src/ecosystems/evm/domains/quotes/internal/flap-trade-abi';
import {
  fourMemeHelperTradeAbi,
  fourMemeTradeAbi,
} from '../../src/ecosystems/evm/domains/quotes/internal/fourmeme-trade-abi';
import { openFourTradeAbi } from '../../src/ecosystems/evm/domains/quotes/internal/openfour-trade-abi';
import { buildOpenFourCapabilityRevision } from '../../src/ecosystems/evm/domains/quotes/internal/openfour-mapper';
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

function nativeIdentity(input: {
  kind: 'fourmeme' | 'flap';
  mainTokenAddress: `0x${string}`;
  actualRaisedTokenAddress: `0x${string}`;
  direction: 'buy' | 'sell';
  executionRoute: 'native-direct' | 'fourmeme-native-bridge' | 'flap-native-bridge';
  capabilityRevision: string;
}) {
  return {
    direction: input.direction,
    actualRaisedTokenAddress: input.actualRaisedTokenAddress,
    settlementTokenAddress: ZERO_ADDRESS,
    capabilityRevision: input.capabilityRevision,
    intent: {
      kind: input.kind,
      mainTokenAddress: input.mainTokenAddress,
      actualRaisedTokenAddress: input.actualRaisedTokenAddress,
      settlementPreference: input.executionRoute === 'native-direct' ? 'raised' as const : 'native' as const,
      direction: input.direction,
      executionRoute: input.executionRoute,
      sessionKey: buildInternalPoolSessionKey({
        chainId: 56,
        kind: input.kind,
        mainTokenAddress: input.mainTokenAddress,
      }),
      capabilityRevision: input.capabilityRevision,
    },
  };
}

function openFourIdentity(input: {
  direction: 'buy' | 'sell';
  actualRaisedTokenAddress: `0x${string}`;
}) {
  const contracts = {
    contract: '0xebe7b6c1089d9f72ad07f34e36d898e44e5e27f3' as const,
    helper: '0x97da82f56fef1a0b974587a48135fa9da2a4e905' as const,
  };
  const match = {
    kind: 'openfour' as const,
    mainTokenAddress: openToken.address,
    raisedTokenAddress: input.actualRaisedTokenAddress,
    isSell: input.direction === 'sell',
  };
  const runtime = {
    presetId: 1n,
    token: openToken.address,
    quoteAsset: input.actualRaisedTokenAddress,
    vault: '0x8888888888888888888888888888888888888888' as const,
    exists: true,
    paused: false,
  };
  const capabilityRevision = buildOpenFourCapabilityRevision({ chainId: 56, match, runtime });
  const executionRoute = input.actualRaisedTokenAddress.toLowerCase() === wbnb.address.toLowerCase()
    ? 'native-direct' as const
    : 'raised-direct' as const;
  return {
    contracts,
    match,
    runtime,
    direction: input.direction,
    actualRaisedTokenAddress: input.actualRaisedTokenAddress,
    settlementTokenAddress: executionRoute === 'native-direct' ? ZERO_ADDRESS : input.actualRaisedTokenAddress,
    executionRoute,
    capabilityRevision,
    swapTarget: contracts.contract,
    approvalSpender: contracts.contract,
    recipient: account,
    intent: {
      kind: 'openfour' as const,
      mainTokenAddress: openToken.address,
      actualRaisedTokenAddress: input.actualRaisedTokenAddress,
      settlementPreference: 'raised' as const,
      direction: input.direction,
      executionRoute,
      sessionKey: buildInternalPoolSessionKey({
        chainId: 56,
        kind: 'openfour',
        mainTokenAddress: openToken.address,
      }),
      capabilityRevision,
    },
  };
}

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
        executionRoute: 'native-direct',
        ...nativeIdentity({
          kind: 'fourmeme',
          mainTokenAddress: fourToken.address,
          actualRaisedTokenAddress: ZERO_ADDRESS,
          direction: 'buy',
          executionRoute: 'native-direct',
          capabilityRevision: 'four-native-1',
        }),
        swapTarget: '0x5c952063c7fc8610ffdb798152d69f0b9550762b',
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
        executionRoute: 'native-direct',
        ...nativeIdentity({
          kind: 'fourmeme',
          mainTokenAddress: fourToken.address,
          actualRaisedTokenAddress: ZERO_ADDRESS,
          direction: 'buy',
          executionRoute: 'native-direct',
          capabilityRevision: 'four-native-2',
        }),
        swapTarget: '0x5c952063c7fc8610ffdb798152d69f0b9550762b',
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
        executionRoute: 'raised-direct',
        swapTarget: '0x5c952063c7fc8610ffdb798152d69f0b9550762b',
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

  it('builds a FourMeme Helper BNB buy as one payable swap without approval', async () => {
    const helper = '0xf251f83e40a78868fcfa3fa4599dad6494e46034' as const;
    const quote = {
      sourceId: 'fourmeme',
      requestKey: 'four-native-bridge-buy',
      routeLabel: 'FourMeme',
      routeTokens: [bnb.address, fourToken.address],
      raw: {
        kind: 'fourmeme',
        quoteSide: 'exactIn',
        match: {
          kind: 'fourmeme',
          mainTokenAddress: fourToken.address,
          raisedTokenAddress: usdt.address,
          isSell: false,
        },
        contracts: {
          owner: '0x5c952063c7fc8610ffdb798152d69f0b9550762b',
          contract: '0x5c952063c7fc8610ffdb798152d69f0b9550762b',
          helper,
        },
        tokenInfo: [] as unknown,
        executionRoute: 'fourmeme-native-bridge',
        ...nativeIdentity({
          kind: 'fourmeme',
          mainTokenAddress: fourToken.address,
          actualRaisedTokenAddress: usdt.address,
          direction: 'buy',
          executionRoute: 'fourmeme-native-bridge',
          capabilityRevision: 'four-bridge-buy',
        }),
        swapTarget: helper,
        recipient: account,
        inputAmount: 100n,
        outputAmount: 300n,
        minOutputAmount: 297n,
      },
    } as QuoteResult;

    const finalQuote = await buildInternalFinalQuote({ chainId: 56, quote, inputToken: bnb, account });
    const decoded = decodeFunctionData({ abi: fourMemeHelperTradeAbi, data: finalQuote.swapTx.data });

    expect(finalQuote.needApprove).toBe(false);
    expect(finalQuote.swapTx.to).toBe(helper);
    expect(finalQuote.swapTx.value).toBe('100');
    expect(decoded.functionName).toBe('buyWithEth');
    expect(decoded.args?.[0]).toBe(0n);
    expect((decoded.args?.[1] as string).toLowerCase()).toBe(fourToken.address);
    expect(decoded.args?.slice(2)).toEqual([account, 100n, 297n]);
  });

  it('builds a FourMeme Helper BNB sell with TokenManager approval and one swap', async () => {
    const helper = '0xf251f83e40a78868fcfa3fa4599dad6494e46034' as const;
    const tokenManager = '0x3333333333333333333333333333333333333333' as const;
    readAllowanceMock.mockResolvedValue(0n);
    const quote = {
      sourceId: 'fourmeme',
      requestKey: 'four-native-bridge-sell',
      routeLabel: 'FourMeme',
      routeTokens: [fourToken.address, bnb.address],
      raw: {
        kind: 'fourmeme',
        quoteSide: 'exactIn',
        match: {
          kind: 'fourmeme',
          mainTokenAddress: fourToken.address,
          raisedTokenAddress: usdt.address,
          isSell: true,
        },
        contracts: {
          owner: '0x5c952063c7fc8610ffdb798152d69f0b9550762b',
          contract: '0x5c952063c7fc8610ffdb798152d69f0b9550762b',
          helper,
        },
        tokenInfo: [] as unknown,
        executionRoute: 'fourmeme-native-bridge',
        ...nativeIdentity({
          kind: 'fourmeme',
          mainTokenAddress: fourToken.address,
          actualRaisedTokenAddress: usdt.address,
          direction: 'sell',
          executionRoute: 'fourmeme-native-bridge',
          capabilityRevision: 'four-bridge-sell',
        }),
        approvalSpender: tokenManager,
        swapTarget: helper,
        recipient: account,
        inputAmount: 100n,
        outputAmount: 90n,
        minOutputAmount: 88n,
      },
    } as QuoteResult;

    const finalQuote = await buildInternalFinalQuote({
      chainId: 56,
      quote,
      inputToken: fourToken,
      account,
      approvalMode: 'exact',
    });
    const decoded = decodeFunctionData({ abi: fourMemeHelperTradeAbi, data: finalQuote.swapTx.data });
    const approval = decodeFunctionData({ abi: ERC20_ABI, data: finalQuote.approveTx!.data });

    expect(finalQuote.needApprove).toBe(true);
    expect(finalQuote.swapTx.to).toBe(helper);
    expect(finalQuote.swapTx.value).toBeUndefined();
    expect(approval.args?.[0]).toBe(tokenManager);
    expect(decoded.functionName).toBe('sellForEth');
    expect(decoded.args?.[0]).toBe(0n);
    expect((decoded.args?.[1] as string).toLowerCase()).toBe(fourToken.address);
    expect(decoded.args?.slice(2)).toEqual([100n, 88n]);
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
        executionRoute: 'raised-direct',
        contractInputTokenAddress: usdt.address,
        contractOutputTokenAddress: flapToken.address,
        approvalSpender: '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0',
        swapTarget: '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0',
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

  it('uses the zero-address sentinel for a native Flap buy while sending native value', async () => {
    const quote = {
      sourceId: 'flap',
      requestKey: 'flap-native-pool-buy',
      routeLabel: 'Flap',
      routeTokens: [bnb.address, flapToken.address],
      raw: {
        kind: 'flap',
        match: {
          kind: 'flap',
          mainTokenAddress: flapToken.address,
          raisedTokenAddress: wbnb.address,
          isSell: false,
        },
        contracts: {
          owner: '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0',
          contract: '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0',
        },
        executionRoute: 'native-direct',
        ...nativeIdentity({
          kind: 'flap',
          mainTokenAddress: flapToken.address,
          actualRaisedTokenAddress: wbnb.address,
          direction: 'buy',
          executionRoute: 'native-direct',
          capabilityRevision: 'flap-native-buy',
        }),
        contractInputTokenAddress: ZERO_ADDRESS,
        contractOutputTokenAddress: flapToken.address,
        swapTarget: '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0',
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
    expect(params.inputToken.toLowerCase()).toBe(ZERO_ADDRESS);
    expect(params.outputToken.toLowerCase()).toBe(flapToken.address.toLowerCase());
  });

  it('uses the zero-address sentinel for native Flap sell output params', async () => {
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
          raisedTokenAddress: wbnb.address,
          isSell: true,
        },
        contracts: {
          owner: '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0',
          contract: '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0',
        },
        executionRoute: 'native-direct',
        ...nativeIdentity({
          kind: 'flap',
          mainTokenAddress: flapToken.address,
          actualRaisedTokenAddress: wbnb.address,
          direction: 'sell',
          executionRoute: 'native-direct',
          capabilityRevision: 'flap-native-sell',
        }),
        contractInputTokenAddress: flapToken.address,
        contractOutputTokenAddress: ZERO_ADDRESS,
        approvalSpender: '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0',
        swapTarget: '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0',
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
    expect(params.outputToken.toLowerCase()).toBe(ZERO_ADDRESS);
  });

  it('builds an ERC-20 raised Flap BNB bridge buy as one payable Portal swap', async () => {
    const portal = '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0' as const;
    const quote = {
      sourceId: 'flap',
      requestKey: 'flap-bridge-buy',
      routeLabel: 'Flap',
      routeTokens: [bnb.address, flapToken.address],
      raw: {
        kind: 'flap',
        match: {
          kind: 'flap',
          mainTokenAddress: flapToken.address,
          raisedTokenAddress: usdt.address,
          isSell: false,
        },
        contracts: { owner: portal, contract: portal },
        executionRoute: 'flap-native-bridge',
        ...nativeIdentity({
          kind: 'flap',
          mainTokenAddress: flapToken.address,
          actualRaisedTokenAddress: usdt.address,
          direction: 'buy',
          executionRoute: 'flap-native-bridge',
          capabilityRevision: 'flap-bridge-buy',
        }),
        contractInputTokenAddress: ZERO_ADDRESS,
        contractOutputTokenAddress: flapToken.address,
        swapTarget: portal,
        tokenInfo: { quoteTokenAddress: usdt.address },
        inputAmount: 100n,
        outputAmount: 200n,
        minOutputAmount: 198n,
      },
    } as QuoteResult;

    const finalQuote = await buildInternalFinalQuote({ chainId: 56, quote, inputToken: bnb, account });
    const decoded = decodeFunctionData({ abi: flapTradeAbi, data: finalQuote.swapTx.data });
    const params = decoded.args?.[0] as { inputToken: string; outputToken: string; permitData: string };

    expect(finalQuote.needApprove).toBe(false);
    expect(finalQuote.swapTx.to).toBe(portal);
    expect(finalQuote.swapTx.value).toBe('100');
    expect(params.inputToken.toLowerCase()).toBe(ZERO_ADDRESS);
    expect(params.outputToken.toLowerCase()).toBe(flapToken.address.toLowerCase());
    expect(params.permitData).toBe('0x');
  });

  it('builds an ERC-20 raised Flap BNB bridge sell with Portal approval and no permit signature', async () => {
    const portal = '0xe2ce6ab80874fa9fa2aae65d277dd6b8e65c9de0' as const;
    readAllowanceMock.mockResolvedValue(0n);
    const quote = {
      sourceId: 'flap',
      requestKey: 'flap-bridge-sell',
      routeLabel: 'Flap',
      routeTokens: [flapToken.address, bnb.address],
      raw: {
        kind: 'flap',
        match: {
          kind: 'flap',
          mainTokenAddress: flapToken.address,
          raisedTokenAddress: usdt.address,
          isSell: true,
        },
        contracts: { owner: portal, contract: portal },
        executionRoute: 'flap-native-bridge',
        ...nativeIdentity({
          kind: 'flap',
          mainTokenAddress: flapToken.address,
          actualRaisedTokenAddress: usdt.address,
          direction: 'sell',
          executionRoute: 'flap-native-bridge',
          capabilityRevision: 'flap-bridge-sell',
        }),
        contractInputTokenAddress: flapToken.address,
        contractOutputTokenAddress: ZERO_ADDRESS,
        approvalSpender: portal,
        swapTarget: portal,
        tokenInfo: { quoteTokenAddress: usdt.address },
        inputAmount: 100n,
        outputAmount: 90n,
        minOutputAmount: 88n,
      },
    } as QuoteResult;

    const finalQuote = await buildInternalFinalQuote({
      chainId: 56,
      quote,
      inputToken: flapToken,
      account,
      approvalMode: 'exact',
    });
    const decoded = decodeFunctionData({ abi: flapTradeAbi, data: finalQuote.swapTx.data });
    const params = decoded.args?.[0] as { inputToken: string; outputToken: string; permitData: string };
    const approval = decodeFunctionData({ abi: ERC20_ABI, data: finalQuote.approveTx!.data });

    expect(finalQuote.needApprove).toBe(true);
    expect(finalQuote.swapTx.value).toBeUndefined();
    expect((approval.args?.[0] as string).toLowerCase()).toBe(portal);
    expect(params.inputToken.toLowerCase()).toBe(flapToken.address.toLowerCase());
    expect(params.outputToken.toLowerCase()).toBe(ZERO_ADDRESS);
    expect(params.permitData).toBe('0x');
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
        ...openFourIdentity({ direction: 'buy', actualRaisedTokenAddress: wbnb.address }),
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
        ...openFourIdentity({ direction: 'buy', actualRaisedTokenAddress: wbnb.address }),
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
        ...openFourIdentity({ direction: 'sell', actualRaisedTokenAddress: usdt.address }),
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
        ...openFourIdentity({ direction: 'sell', actualRaisedTokenAddress: usdt.address }),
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
