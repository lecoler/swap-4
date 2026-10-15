import { act } from 'preact/test-utils';
import {
  decodeFunctionData,
  encodeAbiParameters,
  keccak256,
  parseAbiParameters,
  toBytes,
} from 'viem';
import { afterEach, beforeEach, vi } from 'vitest';
import { ZERO_ADDRESS, getChain } from '../../src/ecosystems/evm/config/chains';
import { BSC_TOKEN_PROFILE } from '../../src/ecosystems/evm/config/profiles/bsc/tokens';
import { handlerDetectAbi } from '../../src/ecosystems/evm/domains/handler/handler-detect-abi';
import { clearPriceCache } from '../../src/ecosystems/evm/domains/market/price-cache';
import {
  clearRouteFiRouteCacheForTests,
} from '../../src/ecosystems/evm/domains/quotes/cache/routefi-route-cache';
import { buildNativeWrapFinalQuote } from '../../src/ecosystems/evm/domains/quotes/native-wrap/native-wrap-final-quote';
import { requestQuoteFromRegistry } from '../../src/ecosystems/evm/domains/quotes/quote-polling';
import type { QuoteRequestContext, QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import { QUOTE_ENGINE_ABI } from '../../src/ecosystems/evm/domains/routefi/onchain/abi';
import type { AccountAwareOutputRequest } from '../../src/ecosystems/evm/domains/routefi/onchain/account-aware-output';
import { getRouteFiOnchainConfig } from '../../src/ecosystems/evm/domains/routefi/onchain/config';
import { buildRouteFiOnchainFinalQuote } from '../../src/ecosystems/evm/domains/routefi/onchain/final-quote';
import type { QuoteParams, RouteFiOnchainQuoteResult } from '../../src/ecosystems/evm/domains/routefi/onchain/types';
import {
  executeAggregateReadPlan,
} from '../../src/ecosystems/evm/domains/rpc/aggregate-read-plan';
import type { FinalQuote, PreviewQuote, Token } from '../../src/ecosystems/evm/domains/trading/types';
import { clearTxNotifications } from '../../src/ecosystems/evm/domains/tx/tx-notifications';
import { BSC_POOL_CLASSIFIER_V1_ABI } from '../../src/ecosystems/evm/domains/unified/chains/bsc/helper-abi';
import { BSC_UNIFIED_HOT_TOKENS } from '../../src/ecosystems/evm/domains/unified/chains/bsc/hot-tokens';
import { BSC_UNIFIED_V7_PROFILE } from '../../src/ecosystems/evm/domains/unified/chains/bsc/profile';
import { buildUnifiedV7FinalQuote } from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/final-quote';
import { readTokenBalance, readTokenBalancesInfoMulticall, readTokenBalancesInfoQueuedMulticall } from '../../src/ecosystems/evm/domains/wallet/balances';
import {
  clearSwapAllowanceSnapshots,
  getSwapAllowanceSnapshot,
  writeSwapAllowanceSnapshot,
} from '../../src/ecosystems/evm/domains/wallet/swap-allowance-snapshot';
import { clearTokenBalanceCache } from '../../src/ecosystems/evm/domains/wallet/token-balances';
import { submitApproveTx, submitBatchedFinalQuote, submitSwapTx, waitForSubmittedTxReceipt } from '../../src/ecosystems/evm/domains/wallet/transactions';
import { loadAtomicBatchSupport } from '../../src/ecosystems/evm/domains/wallet/wallet-capabilities-cache';
import { clearNativeMaxGasBudgetForTests } from '../../src/ecosystems/evm/features/swap/core/native-max-amount';
import { SEED_QUOTE_MIN_DELAY_MS } from '../../src/ecosystems/evm/features/swap/page/swap-page-constants';
import { clearQuoteCache } from '../../src/ecosystems/evm/features/swap/quote/quote-cache';
import { clearQuoteRateCache } from '../../src/ecosystems/evm/features/swap/quote/quote-rate-cache';
import { globalRefreshScheduler } from '../../src/shared/scheduler/global-refresh-scheduler';
import type { ActiveStaticTokenRankingItem } from '../../src/shared/static-data';
import './legacy-bsc-profile';
let testChainId: number = 56;
let unifiedTestMode = true;

const tokenRankingRuntimeMock = vi.hoisted(() => ({
  loadCached: vi.fn(async () => [] as ActiveStaticTokenRankingItem[]),
  load: vi.fn(async () => [] as ActiveStaticTokenRankingItem[]),
}));
const tokenBalancePrefetchRuntimeMock = vi.hoisted(() => ({
  prefetch: vi.fn(async () => undefined),
}));
const allowancePreloadRuntimeMock = vi.hoisted(() => ({
  preload: vi.fn(),
}));

vi.mock('../../src/shared/static-data/token-ranking-runtime', () => ({
  loadCachedActiveTokenRankings: tokenRankingRuntimeMock.loadCached,
  loadActiveTokenRankings: tokenRankingRuntimeMock.load,
}));

vi.mock('../../src/ecosystems/evm/domains/wallet/token-list-balance-prefetch-runtime', () => ({
  prefetchTokenListBalances: tokenBalancePrefetchRuntimeMock.prefetch,
}));

vi.mock('../../src/ecosystems/evm/features/swap/page/allowance-preload-runtime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/ecosystems/evm/features/swap/page/allowance-preload-runtime')>();
  return {
    ...actual,
    preloadOnchainAllowance: async (input: Parameters<typeof actual.preloadOnchainAllowance>[0]) => {
      allowancePreloadRuntimeMock.preload(input);
      return actual.preloadOnchainAllowance(input);
    },
  };
});

const handlerTaxMock = vi.hoisted(() => ({
  simulate: vi.fn(),
  simulateBatch: vi.fn(),
}));

const handlerPoolTypesMock = vi.hoisted(() => ({
  detect: vi.fn(),
}));

const handlerPricesMock = vi.hoisted(() => vi.fn());
const aggregateReadPlanMock = vi.hoisted(() => vi.fn());
const accountOutputSimulationMock = vi.hoisted(() => ({ simulate: vi.fn() }));
const routeFiSubmitMocks = vi.hoisted(() => ({
  prepareTransaction: vi.fn(async ({ tx }: { tx: FinalQuote['swapTx'] }) => ({ ...tx, gas: '240000', gasPrice: '5000000000' })),
  submitAtomicBatch: vi.fn(async () => ({ batchId: 'routefi_batch_1' })),
  waitAtomicBatch: vi.fn(async () => ({
    state: 'success' as const,
    batchId: 'routefi_batch_1',
    txHash: `0x${'3'.repeat(64)}` as `0x${string}`,
  })),
}));

const gasPriceCacheMock = vi.hoisted(() => ({
  getCachedWalletGasPriceWei: vi.fn(),
  loadWalletGasPriceWei: vi.fn(),
  refreshWalletGasPriceWei: vi.fn(),
}));

vi.mock('../../src/ecosystems/evm/domains/wallet/wallet-gas-price', () => gasPriceCacheMock);

vi.mock('../../src/ecosystems/evm/domains/wallet/transactions', () => ({
  submitApproveTx: vi.fn(async (_wallet, _quote, waitForReceipt) => {
    const hash = `0x${'1'.repeat(64)}` as const;
    if (waitForReceipt) await waitForReceipt(hash);
    return hash;
  }),
  submitBatchedFinalQuote: vi.fn(async () => ({
    batchId: 'batch_1',
    swapHash: '0x3333333333333333333333333333333333333333333333333333333333333333',
  })),
  submitSwapTx: vi.fn(async () => '0x3333333333333333333333333333333333333333333333333333333333333333'),
  waitForSubmittedTxReceipt: vi.fn(async () => undefined),
}));

vi.mock('../../src/ecosystems/evm/domains/wallet/wallet-capabilities-cache', () => ({
  loadAtomicBatchSupport: vi.fn(async () => false),
}));

vi.mock('../../src/ecosystems/evm/domains/wallet/wallet-client', () => ({
  createSelectedWalletPublicClient: () => ({ id: 'wallet-public-client' }),
}));

vi.mock('../../src/ecosystems/evm/domains/wallet/onchain-submit-precheck', () => ({
  prepareOnchainTransaction: routeFiSubmitMocks.prepareTransaction,
}));

vi.mock('../../src/ecosystems/evm/domains/wallet/onchain-atomic-batch', () => ({
  submitOnchainAtomicBatch: routeFiSubmitMocks.submitAtomicBatch,
  waitForOnchainAtomicBatchStatus: routeFiSubmitMocks.waitAtomicBatch,
}));

vi.mock('../../src/ecosystems/evm/domains/quotes/quote-polling', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/ecosystems/evm/domains/quotes/quote-polling')>();
  return {
    ...actual,
    requestQuoteFromRegistry: vi.fn(),
  };
});

vi.mock('../../src/ecosystems/evm/domains/rpc/aggregate-read-plan', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/ecosystems/evm/domains/rpc/aggregate-read-plan')>();
  return {
    ...actual,
    executeAggregateReadPlan: aggregateReadPlanMock,
  };
});

vi.mock('../../src/ecosystems/evm/domains/routefi/onchain/final-quote', () => ({
  buildRouteFiOnchainFinalQuote: vi.fn(),
}));

vi.mock('../../src/ecosystems/evm/domains/routefi/onchain/account-aware-output-simulation', () => ({
  simulateAccountAwareOutput: accountOutputSimulationMock.simulate,
}));

vi.mock('../../src/ecosystems/evm/domains/quotes/native-wrap/native-wrap-final-quote', () => ({
  buildNativeWrapFinalQuote: vi.fn(),
}));

vi.mock('../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/final-quote', () => ({
  buildUnifiedV7FinalQuote: vi.fn(),
}));

vi.mock('../../src/ecosystems/evm/domains/wallet/balances', () => ({
  readTokenBalance: vi.fn(async () => '10'),
  readTokenBalanceInfo: vi.fn(async () => ({ raw: 10n, formatted: '10' })),
  readTokenBalancesInfoQueuedMulticall: vi.fn(async (_owner, tokens) =>
    Object.fromEntries(
      tokens.map((token: Token) => [`${token.chainId}:${token.address.toLowerCase()}`, { raw: 10n, formatted: '10' }]),
    ),
  ),
  readTokenBalancesInfoMulticall: vi.fn(async (_owner, tokens) =>
    Object.fromEntries(
      tokens.map((token: Token) => [`${token.chainId}:${token.address.toLowerCase()}`, { raw: 10n, formatted: '10' }]),
    ),
  ),
}));

vi.mock('../../src/ecosystems/evm/domains/handler/handler-tax', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/ecosystems/evm/domains/handler/handler-tax')>();
  return {
    ...actual,
    simulateHandlerTokenTax: handlerTaxMock.simulate,
    simulateHandlerTokenTaxes: handlerTaxMock.simulateBatch,
  };
});

vi.mock('../../src/ecosystems/evm/domains/handler/handler-pool-types', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/ecosystems/evm/domains/handler/handler-pool-types')>();
  return {
    ...actual,
    detectHandlerPoolTypes: handlerPoolTypesMock.detect,
  };
});

vi.mock('../../src/ecosystems/evm/domains/handler/handler-token-price-client', () => ({
  HandlerTokenPriceClient: class {
    getTokenPrices = handlerPricesMock;
  },
}));

export const bnb: Token = {
  chainId: testChainId,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'BNB',
  name: 'BNB',
  decimals: 18,
};

export const usdt: Token = {
  chainId: testChainId,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  name: 'Tether USD',
  decimals: 18,
};

export const wbnb: Token = {
  chainId: testChainId,
  address: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',
  symbol: 'WBNB',
  name: 'Wrapped BNB',
  decimals: 18,
};

export const usdc: Token = {
  chainId: testChainId,
  address: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
  symbol: 'USDC',
  name: 'USD Coin',
  decimals: 18,
};

export const taxedToken: Token = {
  chainId: testChainId,
  address: '0x02bcc4c181b83a8c0a342bc003389cbecb4bc54d',
  symbol: 'TAX',
  name: 'Tax Token',
  decimals: 18,
};

export const tokenA: Token = {
  chainId: testChainId,
  address: '0x1111111111111111111111111111111111111112',
  symbol: 'AAA',
  name: 'Token AAA',
  decimals: 18,
};

export const tokenB: Token = {
  chainId: testChainId,
  address: '0x2222222222222222222222222222222222222223',
  symbol: 'BBB',
  name: 'Token BBB',
  decimals: 18,
};

export const v2BaseToken: Token = {
  chainId: testChainId,
  address: '0x671ecbcb89ee3f85e2199294e723d309d98c4444',
  symbol: 'V2BASE',
  name: 'V2 Base Token',
  decimals: 18,
};

export const v2RoutedToken: Token = {
  chainId: testChainId,
  address: '0xabe8f9d58a1a84a11b7e8b2c61f08458586b3a72',
  symbol: 'V2',
  name: 'V2 Routed Token',
  decimals: 18,
  v2Routing: {
    routerAddress: '0xc0e6eef914d7bb0d4e6f72bc64ed69383fdb06e4',
    additionalBaseAddresses: ['0x671ecbcb89ee3f85e2199294e723d309d98c4444'],
    tokenListVersion: 'test-v2',
  },
};

export const wallet = {
  walletId: 'metamask' as const,
  account: '0x1111111111111111111111111111111111111111' as const,
  chainId: testChainId,
  provider: {
    request: async <T = unknown>() => '0x1' as T,
  },
};

export const defaultFinalQuote: FinalQuote = {
  finalQuoteId: 'fq_onchain_1',
  needApprove: false,
  swapTx: {
    to: '0x2222222222222222222222222222222222222222',
    data: '0x1234',
    value: '1000000000000000000',
  },
};

export function approvalMetadata(
  token: Token,
  spender: `0x${string}`,
  steps: ReadonlyArray<{ kind: 'reset' | 'approve'; amount: bigint }> = [{ kind: 'approve', amount: 1n }],
): NonNullable<FinalQuote['approval']> {
  return {
    token: token.address,
    spender,
    requiredAmount: 1n,
    mode: 'unlimited',
    snapshotRevision: 1,
    decision: {
      plan: {
        kind: steps.length ? 'approve' : 'none',
        strategy: steps[0]?.kind === 'reset' ? 'reset-to-zero' : 'direct',
        status: steps.length ? 'action-required' : 'satisfied',
        reason: steps.length ? 'insufficient' : undefined,
        currentAllowance: steps[0]?.kind === 'reset' ? 2n : 0n,
        requiredAmount: 1n,
        targetAmount: 1n,
        steps,
        approvalAmounts: steps.map((step) => step.amount),
      },
      allowanceContextKey: `${testChainId}:${wallet.account}:${token.address}:${spender}:1`,
      approvalDecisionKey: `test:${token.address}:${spender}:1`,
    },
  };
}

export function bscRouteFiSpender(): `0x${string}` {
  const config = getRouteFiOnchainConfig(testChainId);
  if (!config.enabled) throw new Error('BSC RouteFi config must be enabled for this test');
  return config.contracts.swapExecutor;
}

export function primeWbnbAllowance(): `0x${string}` {
  const spender = bscRouteFiSpender();
  writeSwapAllowanceSnapshot({
    chainId: testChainId,
    account: wallet.account,
    token: wbnb.address,
    spender,
    allowance: 0n,
  });
  return spender;
}

export function decimalToMockUnits(value: string, decimals: number): string {
  const [whole = '0', fraction = ''] = value.split('.');
  const paddedFraction = `${fraction}${'0'.repeat(decimals)}`.slice(0, decimals);
  return `${BigInt(whole || '0') * 10n ** BigInt(decimals) + BigInt(paddedFraction || '0')}`;
}

export function unitsToMockDecimal(value: bigint, decimals: number): string {
  const scale = 10n ** BigInt(decimals);
  const whole = value / scale;
  const fraction = value % scale;
  if (fraction === 0n) return whole.toString();
  return `${whole}.${fraction.toString().padStart(decimals, '0').replace(/0+$/, '')}`;
}

export function findMockToken(address: string): Token {
  const lower = address.toLowerCase();
  return [bnb, usdt, wbnb, usdc, taxedToken, tokenA, tokenB, v2RoutedToken, ...BSC_TOKEN_PROFILE.commonTokens, ...BSC_UNIFIED_HOT_TOKENS]
    .find((token) => token.address.toLowerCase() === lower) ?? {
    chainId: testChainId,
    address: lower as `0x${string}`,
    symbol: 'MOCK',
    name: 'Mock Token',
    decimals: 18,
  };
}

export function routeFiContextFromReadItem(item: { callData: `0x${string}` }, chainId: number): QuoteRequestContext {
  const decoded = decodeFunctionData({
    abi: QUOTE_ENGINE_ABI,
    data: item.callData,
  });
  const params = decoded.args[0] as QuoteParams;
  const slippageBps = Number(decoded.functionName === 'quoteRouteExactInput' ? decoded.args[2] : decoded.args[1]);
  const inputToken = findMockToken(params.tokenIn);
  const outputToken = findMockToken(params.tokenOut);
  const exactIn = params.amountIn > 0n;
  return {
    chainId,
    inputToken,
    outputToken,
    payAmount: exactIn ? unitsToMockDecimal(params.amountIn, inputToken.decimals) : '',
    receiveAmount: exactIn ? '' : unitsToMockDecimal(params.amountOut, outputToken.decimals),
    quoteSide: exactIn ? 'exactIn' : 'exactOut',
    slippageBps,
    feeMode: 'FROM_INPUT',
    feeConfigVersion: getChain(chainId).feeConfigVersion,
  };
}

export function mockRouteFiRawQuote(context: QuoteRequestContext): RouteFiOnchainQuoteResult {
  const preview = mockPreviewFromContext(context, 'aggregate');
  const amountIn = BigInt(preview.requiredAmountIn ?? preview.maxAmountIn ?? '0');
  const amountOut = BigInt(preview.expectedAmountOut ?? preview.requestedAmountOut ?? '0');
  return {
    ok: true,
    route: {
      legs: [{
        protocolType: 0,
        venueKey: `0x${'0'.repeat(64)}`,
        adapter: `0x${'0'.repeat(40)}`,
        tokenIn: context.inputToken.address,
        tokenOut: context.outputToken.address,
        pool: `0x${'0'.repeat(40)}`,
        fee: 0,
        adapterData: encodeAbiParameters(
          parseAbiParameters('address[] path'),
          [[context.inputToken.address, context.outputToken.address]],
        ),
        poolHops: 1,
      }],
      poolHopCount: 1,
      routeHash: keccak256(toBytes(`${context.chainId}:${context.inputToken.address.toLowerCase()}:${context.outputToken.address.toLowerCase()}`)),
    },
    amountIn,
    amountOut,
    amountOutMin: BigInt(preview.amountOutMin ?? preview.requestedAmountOut ?? preview.expectedAmountOut ?? '0'),
    requiredAmountIn: BigInt(preview.requiredAmountIn ?? preview.maxAmountIn ?? '0'),
    maxAmountIn: BigInt(preview.maxAmountIn ?? preview.requiredAmountIn ?? '0'),
    feeAmount: 0n,
    feeToken: context.inputToken.address,
    candidateCount: 1n,
    failedCandidateCount: 0n,
    reason: '0x',
  };
}

export function mockFourMemeTokenInfo(mainToken: Token = taxedToken, raisedToken: Token = usdt) {
  return [
    mainToken.address,
    raisedToken.address,
    0n,
    0n,
    1000n,
    0n,
    0n,
    700n,
    0n,
    10n ** 18n,
    0n,
    0n,
    0n,
  ] as const;
}

export function mockPreviewFromContext(context: QuoteRequestContext, requestKey = 'quote-key'): PreviewQuote {
  if (context.quoteSide === 'exactOut') {
    const requestedAmountOut = decimalToMockUnits(context.receiveAmount, context.outputToken.decimals);
    return {
      previewQuoteId: `onchain-${requestKey}`,
      quoteSide: 'EXACT_OUTPUT',
      maxAmountIn: '1000000000000000000',
      requestedAmountOut,
      rawExpectedAmountOut: requestedAmountOut,
      route: {
        label: 'RouteFi Onchain',
        path: [context.inputToken.address, context.outputToken.address],
        protocols: ['RouteFi Onchain'],
      },
      source: 'routefi-onchain',
    };
  }

  const amountIn = BigInt(decimalToMockUnits(context.payAmount, context.inputToken.decimals));
  const expectedAmountOut = (amountIn * 300n).toString();
  return {
    previewQuoteId: `onchain-${requestKey}`,
    quoteSide: 'EXACT_INPUT',
    expectedAmountOut,
    amountOutMin: expectedAmountOut,
    requiredAmountIn: amountIn.toString(),
    rawExpectedAmountOut: expectedAmountOut,
    route: {
      label: 'RouteFi Onchain',
      path: [context.inputToken.address, context.outputToken.address],
      protocols: ['RouteFi Onchain'],
    },
    source: 'routefi-onchain',
  };
}

export function mockQuoteResult(context: QuoteRequestContext, requestKey = 'quote-key'): QuoteResult {
  const preview = mockPreviewFromContext(context, requestKey);
  const rawQuote = mockRouteFiRawQuote(context);
  const config = getRouteFiOnchainConfig(context.chainId);
  return {
    sourceId: unifiedTestMode ? 'unified-v7' : 'routefi',
    presentation: {
      accountSimulation: !unifiedTestMode && config.enabled ? config.accountSimulation : undefined,
      market: context.internalAggregatorIntent ? 'internal' : 'ordinary',
      executionKind: 'onchain',
      revision: 'page-fixture',
      pathTaxProbe: !unifiedTestMode ? {
        key: `${context.chainId}:${context.inputToken.address}:${context.outputToken.address}:${context.quoteSide}`,
        measure: async () => {
          const targetTokens = [context.inputToken, context.outputToken].filter((token) => token.address === taxedToken.address);
          if (!targetTokens.length) return { source: 'path-simulation' as const, bps: 0 };
          const results = await handlerTaxMock.simulateBatch({ chainId: context.chainId, targetTokens });
          const result = results?.[targetTokens[0].address.toLowerCase()];
          return result?.status === 'success' && result.buyTaxBps !== null
            ? { source: 'path-simulation' as const, bps: result.buyTaxBps } : undefined;
        },
      } : undefined,
      approvalSpender: unifiedTestMode ? BSC_UNIFIED_V7_PROFILE.executor
        : config.enabled ? config.contracts.swapExecutor : undefined,
      slippageOutputBasis: !unifiedTestMode && context.quoteSide === 'exactIn' ? rawQuote.amountOut.toString() : undefined,
    },
    requestKey,
    inputAmount: preview.requiredAmountIn ?? preview.maxAmountIn,
    outputAmount: preview.expectedAmountOut ?? preview.requestedAmountOut,
    routeLabel: 'RouteFi Onchain',
    routeTokens: [context.inputToken.address, context.outputToken.address],
    preview,
    previewRequest: {
      chainId: context.chainId,
      tokenIn: context.inputToken.address,
      tokenOut: context.outputToken.address,
      quoteSide: preview.quoteSide,
      slippageBps: context.slippageBps,
      feeMode: context.feeMode,
      feeConfigVersion: context.feeConfigVersion,
      amountIn: preview.quoteSide === 'EXACT_INPUT' ? preview.requiredAmountIn : undefined,
      amountOut: preview.quoteSide === 'EXACT_OUTPUT' ? preview.requestedAmountOut : undefined,
    },
    raw: {
      ...(!unifiedTestMode ? {} : (() => {
        const plan = {
          mainRoute: rawQuote.route, feeRoute: { legs: [], poolHopCount: 0, routeHash: '0x' + '0'.repeat(64) },
          feeAnchor: ZERO_ADDRESS, feeSettlement: ZERO_ADDRESS, sourceFeeAmount: 0n,
          expectedUserAmountOut: rawQuote.amountOut, userAmountOutMin: rawQuote.amountOutMin,
          expectedSettledFee: 0n, feeAmountOutMin: 0n, behaviorFlags: 0n, planHash: rawQuote.route.routeHash,
        };
        return {
          kind: 'unified-single-plan-v7', profileRevision: BSC_UNIFIED_V7_PROFILE.profileRevision,
          abiAdapterRevision: BSC_UNIFIED_V7_PROFILE.abiAdapterRevision,
          mode: context.internalAggregatorIntent ? 'internal' : 'standard', quoteSide: context.quoteSide,
          deploymentLane: 'primary-v26', quoteFacade: BSC_UNIFIED_V7_PROFILE.quoteFacade,
          executor: BSC_UNIFIED_V7_PROFILE.executor, approvalSpender: BSC_UNIFIED_V7_PROFILE.executor,
          attemptGasLimit: BSC_UNIFIED_V7_PROFILE.attemptGasLimit,
          request: { tokenIn: context.inputToken.address, tokenOut: context.outputToken.address,
            amountIn: rawQuote.amountIn, slippageBps: context.slippageBps },
          plan, executionPlan: plan, route: rawQuote.route, quotedAt: Date.now(),
        };
      })()),
      params: {
        tokenIn: context.inputToken.address,
        tokenOut: context.outputToken.address,
        amountIn: context.quoteSide === 'exactIn' ? BigInt(preview.requiredAmountIn ?? '0') : 0n,
        amountOut: context.quoteSide === 'exactOut' ? BigInt(preview.requestedAmountOut ?? '0') : 0n,
        feeMode: 0,
      },
      quote: rawQuote,
      config,
    },
  };
}

export function mockNativeWrapQuoteResult(context: QuoteRequestContext, requestKey = 'native-wrap-key'): QuoteResult {
  const amount = decimalToMockUnits(context.payAmount || context.receiveAmount, 18);
  return {
    sourceId: 'native-wrap',
    requestKey,
    inputAmount: amount,
    outputAmount: amount,
    routeLabel: 'Wrap BNB',
    routeTokens: [context.inputToken.address, context.outputToken.address],
    minReceiveAmount: context.quoteSide === 'exactIn' ? amount : undefined,
    maxPayAmount: context.quoteSide === 'exactOut' ? amount : undefined,
    previewRequest: {
      chainId: context.chainId,
      tokenIn: context.inputToken.address,
      tokenOut: context.outputToken.address,
      quoteSide: context.quoteSide === 'exactIn' ? 'EXACT_INPUT' : 'EXACT_OUTPUT',
      slippageBps: context.slippageBps,
      feeMode: context.feeMode,
      feeConfigVersion: context.feeConfigVersion,
      amountIn: context.quoteSide === 'exactIn' ? amount : undefined,
      amountOut: context.quoteSide === 'exactOut' ? amount : undefined,
    },
    preview: {
      previewQuoteId: `native-wrap-${requestKey}`,
      quoteSide: context.quoteSide === 'exactIn' ? 'EXACT_INPUT' : 'EXACT_OUTPUT',
      expectedAmountOut: context.quoteSide === 'exactIn' ? amount : undefined,
      amountOutMin: context.quoteSide === 'exactIn' ? amount : undefined,
      requiredAmountIn: context.quoteSide === 'exactIn' ? amount : undefined,
      maxAmountIn: context.quoteSide === 'exactOut' ? amount : undefined,
      requestedAmountOut: context.quoteSide === 'exactOut' ? amount : undefined,
      rawExpectedAmountOut: amount,
      route: { label: 'BNB -> WBNB', path: [context.inputToken.address, context.outputToken.address] },
      source: 'native-wrap',
    },
    raw: { direction: 'wrap', wrappedAddress: wbnb.address },
  };
}

export function mockRouteFiFinalQuote(finalQuote: FinalQuote = defaultFinalQuote): void {
  vi.mocked(buildRouteFiOnchainFinalQuote).mockResolvedValue(finalQuote);
}

export function mockNativeWrapFinalQuote(finalQuote: FinalQuote = defaultFinalQuote): void {
  vi.mocked(buildNativeWrapFinalQuote).mockResolvedValue(finalQuote);
}

export function mockInternalFinalQuote(finalQuote: FinalQuote = defaultFinalQuote): void {
  vi.mocked(buildUnifiedV7FinalQuote).mockImplementation(async (options) => {
    const context = { chainId: options.chainId, account: options.account,
      token: options.inputToken.address, spender: BSC_UNIFIED_V7_PROFILE.executor };
    const allowance = finalQuote.needApprove ? 0n : 2n ** 255n;
    const snapshot = getSwapAllowanceSnapshot(context);
    // 生产预检会复用 ready snapshot；重复构造不能虚构一次 allowance 修订。
    if (snapshot.status !== 'ready' || snapshot.allowance !== allowance) writeSwapAllowanceSnapshot({ ...context, allowance });
    return finalQuote;
  });
}

export function createFetchMock(_tokenList = [bnb, usdt], _finalQuote?: Record<string, unknown>) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('api.geckoterminal.com/api/v2/networks/') && url.includes('/tokens/') && url.includes('/pools')) {
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }
    if (url.includes('/token_security/')) {
      return new Response(
        JSON.stringify({
          result: {
            [usdt.address]: {
              is_honeypot: '1',
              buy_tax: '1%',
              sell_tax: '2%',
            },
          },
        }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ result: {}, data: { attributes: { token_prices: {} } } }), {
      status: 200,
    });
  });
}

export function previewCalls() {
  return vi.mocked(requestQuoteFromRegistry).mock.calls;
}

export async function mockAggregateReadPlan(input: {
  chainId: number;
  source: string;
  plan: { items: Array<{ id: string; callData: `0x${string}`; allowFailure: boolean }> };
}) {
  const items: Record<string, { success: boolean; returnData: `0x${string}`; value?: unknown }> = {};
  const values: Record<string, unknown> = {};

  for (const item of input.plan.items) {
    try {
      if (item.id === 'handler.detectTokenPoolTypes') {
        const decoded = decodeFunctionData({
          abi: input.chainId === 56 ? BSC_POOL_CLASSIFIER_V1_ABI : handlerDetectAbi,
          data: item.callData,
        });
        const [tokens] = decoded.args as readonly [readonly `0x${string}`[]];
        const detected = await handlerPoolTypesMock.detect({
          chainId: input.chainId,
          tokens,
        });
        items[item.id] = { success: true, returnData: '0x', value: detected };
        values[item.id] = detected;
        continue;
      }

      if (item.id.startsWith('balance.')) {
        const key = item.id.slice('balance.'.length);
        const token = findMockToken(key.split(':')[1] ?? ZERO_ADDRESS);
        const value = {
          key,
          token,
          balance: { raw: 10n, formatted: '10' },
        };
        items[item.id] = { success: true, returnData: '0x', value };
        values[item.id] = value;
        continue;
      }

      if (item.id === 'handler.price') {
        const prices = await handlerPricesMock();
        items[item.id] = { success: true, returnData: '0x', value: prices };
        values[item.id] = prices;
        continue;
      }

      if (item.id === 'fourmeme.tokenInfo') {
        const value = mockFourMemeTokenInfo();
        items[item.id] = { success: true, returnData: '0x', value };
        values[item.id] = value;
        continue;
      }

      if (item.id.startsWith('allowance.')) {
        items[item.id] = { success: true, returnData: '0x', value: 0n };
        values[item.id] = 0n;
        continue;
      }

      if (item.id === 'routefi.quote' || item.id === 'routefi.seedQuote') {
        const context = routeFiContextFromReadItem(item, input.chainId);
        await vi.mocked(requestQuoteFromRegistry)({} as never, context, { requestKey: item.id });
        const quote = mockRouteFiRawQuote(context);
        items[item.id] = { success: true, returnData: '0x', value: quote };
        values[item.id] = quote;
        continue;
      }

      if (item.id.startsWith('handler.taxBuyQuote.') || item.id.startsWith('handler.taxSellQuote.')) {
        const prefix = item.id.startsWith('handler.taxBuyQuote.') ? 'handler.taxBuyQuote.' : 'handler.taxSellQuote.';
        const address = item.id.slice(prefix.length);
        const token = findMockToken(address);
        const context = routeFiContextFromReadItem(item, input.chainId);
        const value = { token, quote: mockRouteFiRawQuote(context) };
        items[item.id] = { success: true, returnData: '0x', value };
        values[item.id] = value;
        continue;
      }

      if (item.id.startsWith('handler.taxReverseHash.')) {
        const address = item.id.slice('handler.taxReverseHash.'.length);
        const token = findMockToken(address);
        const decoded = decodeFunctionData({ abi: QUOTE_ENGINE_ABI, data: item.callData });
        if (decoded.functionName !== 'hashRoute') throw new Error('expected hashRoute');
        const reverseHash = keccak256(toBytes(`reverse:${decoded.args[0].routeHash}:${address}`));
        const reverseRoute = { ...decoded.args[0], routeHash: reverseHash };
        const reverseLeg = reverseRoute.legs[0];
        const buyQuote = mockRouteFiRawQuote({
          chainId: input.chainId,
          inputToken: findMockToken(reverseLeg.tokenOut),
          outputToken: token,
          payAmount: '0.001',
          receiveAmount: '',
          quoteSide: 'exactIn',
          slippageBps: 100,
          feeMode: 'FROM_INPUT',
          feeConfigVersion: getChain(input.chainId).feeConfigVersion,
        });
        const value = { token, buyQuote, reverseRoute, routeHash: reverseHash };
        items[item.id] = { success: true, returnData: '0x', value };
        values[item.id] = value;
        continue;
      }

      if (item.id.startsWith('handler.taxReverseQuote.')) {
        const address = item.id.slice('handler.taxReverseQuote.'.length);
        const token = findMockToken(address);
        const context = routeFiContextFromReadItem(item, input.chainId);
        const decoded = decodeFunctionData({ abi: QUOTE_ENGINE_ABI, data: item.callData });
        if (decoded.functionName !== 'quoteRouteExactInput') throw new Error('expected quoteRouteExactInput');
        const quote = { ...mockRouteFiRawQuote(context), route: decoded.args[1] };
        const value = { token, quote };
        items[item.id] = { success: true, returnData: '0x', value };
        values[item.id] = value;
        continue;
      }

      items[item.id] = { success: false, returnData: '0x' };
    } catch (error) {
      if (!item.allowFailure) throw error;
      items[item.id] = { success: false, returnData: '0x' };
    }
  }

  return { items, values };
}

export function hasDeprecatedRouteFiApiCall(fetcher: ReturnType<typeof createFetchMock>) {
  return fetcher.mock.calls.some(([input]) => String(input).includes('/v1/'));
}

export async function flushEffects() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

export async function flushDynamicImports() {
  await act(async () => {
    await vi.dynamicImportSettled();
    await Promise.resolve();
    await Promise.resolve();
  });
}

export async function drainIdleCallbacks(idleCallbacks: IdleRequestCallback[]) {
  let idleIndex = 0;
  while (idleIndex < idleCallbacks.length) {
    const callbacks = idleCallbacks.slice(idleIndex);
    idleIndex = idleCallbacks.length;
    await act(async () => {
      for (const callback of callbacks) {
        await Promise.resolve(callback({ didTimeout: false, timeRemaining: () => 50 }) as unknown);
      }
    });
    await flushEffects();
    await flushDynamicImports();
    await advanceTimersAndFlush(SEED_QUOTE_MIN_DELAY_MS);
    await flushDynamicImports();
  }
}

export async function advanceSelectionOrchestratorFallback() {
  await advanceTimersAndFlush(1_200);
  await advanceTimersAndFlush(SEED_QUOTE_MIN_DELAY_MS);
}

export async function advanceSwapRefreshTick() {
  await advanceTimersAndFlush(1_500);
}
export async function advanceTimersAndFlush(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  await flushEffects();
  await flushDynamicImports();
  await flushEffects();
}
export function installSwapPageHarness(chainId: 56, unified = true): void {
  testChainId = chainId;
  unifiedTestMode = unified;
  for (const token of [bnb, wbnb, usdt, usdc, taxedToken, tokenA, tokenB, v2BaseToken, v2RoutedToken]) token.chainId = chainId;
  wallet.chainId = chainId;

  beforeEach(async () => {
    vi.useFakeTimers();
    window.localStorage.clear();
    window.history.replaceState(null, '', '/');
    tokenRankingRuntimeMock.loadCached.mockReset().mockResolvedValue([]);
    tokenRankingRuntimeMock.load.mockReset().mockResolvedValue([]);
    tokenBalancePrefetchRuntimeMock.prefetch.mockReset().mockResolvedValue(undefined);
    allowancePreloadRuntimeMock.preload.mockReset();
    clearTxNotifications();
    clearTokenBalanceCache();
    clearSwapAllowanceSnapshots();
    clearNativeMaxGasBudgetForTests();
    clearQuoteCache();
    clearQuoteRateCache();
    clearPriceCache();
    await clearRouteFiRouteCacheForTests();
    vi.mocked(loadAtomicBatchSupport).mockClear();
    vi.mocked(loadAtomicBatchSupport).mockResolvedValue(false);
    routeFiSubmitMocks.prepareTransaction.mockClear();
    routeFiSubmitMocks.prepareTransaction.mockImplementation(async ({ tx }) => ({ ...tx, gas: '240000', gasPrice: '5000000000' }));
    routeFiSubmitMocks.submitAtomicBatch.mockClear();
    routeFiSubmitMocks.submitAtomicBatch.mockResolvedValue({ batchId: 'routefi_batch_1' });
    routeFiSubmitMocks.waitAtomicBatch.mockClear();
    routeFiSubmitMocks.waitAtomicBatch.mockResolvedValue({
      state: 'success',
      batchId: 'routefi_batch_1',
      txHash: `0x${'3'.repeat(64)}`,
    });
    vi.mocked(submitApproveTx).mockClear();
    vi.mocked(submitBatchedFinalQuote).mockClear();
    vi.mocked(submitSwapTx).mockClear();
    vi.mocked(waitForSubmittedTxReceipt).mockClear();
    vi.mocked(waitForSubmittedTxReceipt).mockResolvedValue({ status: 'success' });
    vi.mocked(readTokenBalance).mockReset();
    vi.mocked(readTokenBalance).mockResolvedValue('10');
    vi.mocked(readTokenBalancesInfoQueuedMulticall).mockReset();
    vi.mocked(readTokenBalancesInfoQueuedMulticall).mockImplementation(async (_owner, balanceTokens) =>
      Object.fromEntries(
        balanceTokens.map((token) => [`${token.chainId}:${token.address.toLowerCase()}`, { raw: 10n, formatted: '10' }]),
      ),
    );
    vi.mocked(readTokenBalancesInfoMulticall).mockReset();
    vi.mocked(readTokenBalancesInfoMulticall).mockImplementation(async (_owner, balanceTokens) =>
      Object.fromEntries(
        balanceTokens.map((token) => [`${token.chainId}:${token.address.toLowerCase()}`, { raw: 10n, formatted: '10' }]),
      ),
    );
    gasPriceCacheMock.getCachedWalletGasPriceWei.mockReset();
    gasPriceCacheMock.getCachedWalletGasPriceWei.mockReturnValue(undefined);
    gasPriceCacheMock.loadWalletGasPriceWei.mockReset();
    gasPriceCacheMock.loadWalletGasPriceWei.mockResolvedValue('100000000');
    gasPriceCacheMock.refreshWalletGasPriceWei.mockReset();
    gasPriceCacheMock.refreshWalletGasPriceWei.mockResolvedValue('100000000');
    vi.mocked(requestQuoteFromRegistry).mockReset();
    vi.mocked(requestQuoteFromRegistry).mockImplementation(async (_registry, context, options) =>
      mockQuoteResult(context, options.requestKey),
    );
    vi.mocked(executeAggregateReadPlan).mockReset();
    vi.mocked(executeAggregateReadPlan).mockImplementation(mockAggregateReadPlan);
    vi.mocked(buildRouteFiOnchainFinalQuote).mockReset();
    mockRouteFiFinalQuote();
    accountOutputSimulationMock.simulate.mockReset();
    accountOutputSimulationMock.simulate.mockImplementation(async (request: AccountAwareOutputRequest) => ({
      status: 'unavailable' as const,
      identity: request.identity,
      retryAt: Date.now() + 15_000,
    }));
    vi.mocked(buildNativeWrapFinalQuote).mockReset();
    mockNativeWrapFinalQuote();
    vi.mocked(buildUnifiedV7FinalQuote).mockReset();
    mockInternalFinalQuote();
    handlerTaxMock.simulate.mockReset();
    handlerTaxMock.simulate.mockResolvedValue({
      status: 'success',
      buyTaxBps: 500,
      sellTaxBps: 500,
      transferTaxBps: 0,
      failedStage: 0,
      statusBits: 7,
    });
    handlerTaxMock.simulateBatch.mockReset();
    handlerTaxMock.simulateBatch.mockResolvedValue({
      [taxedToken.address.toLowerCase()]: {
        status: 'success',
        buyTaxBps: 500,
        sellTaxBps: 500,
        transferTaxBps: 0,
        failedStage: 0,
        statusBits: 7,
      },
    });
    handlerPoolTypesMock.detect.mockReset();
    handlerPoolTypesMock.detect.mockResolvedValue({});
    handlerPricesMock.mockReset();
    handlerPricesMock.mockResolvedValue({});
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    globalRefreshScheduler.clearTasks();
    await clearRouteFiRouteCacheForTests();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
}

export { accountOutputSimulationMock, aggregateReadPlanMock, allowancePreloadRuntimeMock, gasPriceCacheMock, handlerPoolTypesMock, handlerPricesMock, handlerTaxMock, routeFiSubmitMocks, tokenBalancePrefetchRuntimeMock, tokenRankingRuntimeMock };
