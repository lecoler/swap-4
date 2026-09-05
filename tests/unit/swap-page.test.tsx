import '../fixtures/legacy-evm-engine';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'preact/test-utils';
import {
  decodeFunctionData,
  encodeAbiParameters,
  keccak256,
  parseAbiParameters,
  toBytes,
} from 'viem';
import { clearQuoteCache } from '../../src/ecosystems/evm/features/swap/quote/quote-cache';
import { clearQuoteRateCache } from '../../src/ecosystems/evm/features/swap/quote/quote-rate-cache';
import { storeTokenSelection } from '../../src/ecosystems/evm/features/swap/core/token-selection';
import { initialTokenList } from '../../src/ecosystems/evm/features/swap/page/swap-selection-helpers';
import { saveCustomToken } from '../../src/ecosystems/evm/domains/tokens/custom-tokens';
import { SwapPage } from '../../src/ecosystems/evm/features/swap/page/SwapPage';
import { isPricePoolKindsReadyForSwap } from '../../src/ecosystems/evm/features/swap/page/swap-tax-token-helpers';
import { readUserPreferences } from '../../src/shared/preferences/user-preferences';
import { storeSlippageBps } from '../../src/shared/settings/slippage';
import { loadAtomicBatchSupport } from '../../src/ecosystems/evm/domains/wallet/wallet-capabilities-cache';
import { submitApproveTx, submitBatchedFinalQuote, submitSwapTx, waitForSubmittedTxReceipt } from '../../src/ecosystems/evm/domains/wallet/transactions';
import { requestQuoteFromRegistry } from '../../src/ecosystems/evm/domains/quotes/quote-polling';
import {
  AggregateReadItemError,
  executeAggregateReadPlan,
} from '../../src/ecosystems/evm/domains/rpc/aggregate-read-plan';
import { SEED_QUOTE_MIN_DELAY_MS } from '../../src/ecosystems/evm/features/swap/page/swap-page-constants';
import { buildRouteFiOnchainFinalQuote } from '../../src/ecosystems/evm/domains/routefi/onchain/final-quote';
import { buildNativeWrapFinalQuote } from '../../src/ecosystems/evm/domains/quotes/native-wrap/native-wrap-final-quote';
import { buildInternalFinalQuote } from '../../src/ecosystems/evm/domains/quotes/internal/internal-trade-plan';
import { getFourMemeContracts } from '../../src/ecosystems/evm/domains/quotes/internal/fourmeme-contracts';
import { readTokenBalance, readTokenBalancesInfoMulticall, readTokenBalancesInfoQueuedMulticall } from '../../src/ecosystems/evm/domains/wallet/balances';
import type { QuoteRequestContext, QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import { handlerDetectAbi } from '../../src/ecosystems/evm/domains/handler/handler-detect-abi';
import { QUOTE_ENGINE_ABI } from '../../src/ecosystems/evm/domains/routefi/onchain/abi';
import type { QuoteParams, RouteFiOnchainQuoteResult } from '../../src/ecosystems/evm/domains/routefi/onchain/types';
import type { FinalQuote, PreviewQuote, Token } from '../../src/ecosystems/evm/domains/routefi/types';
import {
  clearSwapAllowanceSnapshots,
  writeSwapAllowanceSnapshot,
} from '../../src/ecosystems/evm/domains/wallet/swap-allowance-snapshot';
import type { Eip1193Provider } from '../../src/ecosystems/evm/domains/wallet/wallet-types';
import { globalRefreshScheduler } from '../../src/shared/scheduler/global-refresh-scheduler';
import { clearRouteFiSeedQuoteInFlight } from '../../src/ecosystems/evm/features/swap/page/routefi-selection-runtime';
import {
  buildRouteFiRouteCacheContext,
  clearRouteFiRouteCacheForTests,
  setRouteFiRouteCacheEntry,
} from '../../src/ecosystems/evm/domains/quotes/cache/routefi-route-cache';
import { clearTxNotifications, getTxNotifications } from '../../src/ecosystems/evm/domains/tx/tx-notifications';
import { getChain, ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { getRouteFiOnchainConfig } from '../../src/ecosystems/evm/domains/routefi/onchain/config';
import type { ActiveStaticTokenRankingItem } from '../../src/shared/static-data';
import { clearTokenBalanceCache, loadTokenBalances } from '../../src/ecosystems/evm/domains/wallet/token-balances';
import { clearNativeMaxGasBudgetForTests } from '../../src/ecosystems/evm/features/swap/core/native-max-amount';
import { storeExpertModeEnabled } from '../../src/ecosystems/evm/features/swap/page/expert-mode';
import { BSC_TOKEN_PROFILE } from '../../src/ecosystems/evm/config/profiles/bsc/tokens';
import { BSC_UNIFIED_HOT_TOKENS } from '../../src/ecosystems/evm/domains/unified/chains/bsc/hot-tokens';
import * as unifiedChainEngine from '../../src/ecosystems/evm/domains/unified/core/chain-engine';
import type { AccountAwareOutputRequest } from '../../src/ecosystems/evm/domains/routefi/onchain/account-aware-output';
import { clearPriceCache } from '../../src/ecosystems/evm/domains/market/price-cache';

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

vi.mock('../../src/ecosystems/evm/domains/quotes/internal/internal-trade-plan', () => ({
  buildInternalFinalQuote: vi.fn(),
}));

// 该文件覆盖既有 SwapPage/官方内盘状态机；聚合执行提供方由独立单元测试与 E2E 覆盖，
// 避免这里的通用 RPC fixture 被生产环境默认开启的 BSC 聚合路径改写。
vi.mock('../../src/ecosystems/evm/domains/quotes/internal/aggregator/bsc-internal-aggregator-config', () => ({
  loadBscInternalAggregatorProfile: vi.fn(async () => undefined),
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

const bnb: Token = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'BNB',
  name: 'BNB',
  decimals: 18,
};

const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  name: 'Tether USD',
  decimals: 18,
};

const wbnb: Token = {
  chainId: 56,
  address: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c',
  symbol: 'WBNB',
  name: 'Wrapped BNB',
  decimals: 18,
};

const usdc: Token = {
  chainId: 56,
  address: '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d',
  symbol: 'USDC',
  name: 'USD Coin',
  decimals: 18,
};

const taxedToken: Token = {
  chainId: 56,
  address: '0x02bcc4c181b83a8c0a342bc003389cbecb4bc54d',
  symbol: 'TAX',
  name: 'Tax Token',
  decimals: 18,
};

const tokenA: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111112',
  symbol: 'AAA',
  name: 'Token AAA',
  decimals: 18,
};

const tokenB: Token = {
  chainId: 56,
  address: '0x2222222222222222222222222222222222222223',
  symbol: 'BBB',
  name: 'Token BBB',
  decimals: 18,
};

const v2BaseToken: Token = {
  chainId: 56,
  address: '0x671ecbcb89ee3f85e2199294e723d309d98c4444',
  symbol: 'V2BASE',
  name: 'V2 Base Token',
  decimals: 18,
};

const v2RoutedToken: Token = {
  chainId: 56,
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

const wallet = {
  walletId: 'metamask' as const,
  account: '0x1111111111111111111111111111111111111111' as const,
  chainId: 56,
  provider: {
    request: async <T = unknown>() => '0x1' as T,
  },
};

const defaultFinalQuote: FinalQuote = {
  finalQuoteId: 'fq_onchain_1',
  needApprove: false,
  swapTx: {
    to: '0x2222222222222222222222222222222222222222',
    data: '0x1234',
    value: '1000000000000000000',
  },
};

function approvalMetadata(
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
      allowanceContextKey: `56:${wallet.account}:${token.address}:${spender}:1`,
      approvalDecisionKey: `test:${token.address}:${spender}:1`,
    },
  };
}

function bscRouteFiSpender(): `0x${string}` {
  const config = getRouteFiOnchainConfig(56);
  if (!config.enabled) throw new Error('BSC RouteFi config must be enabled for this test');
  return config.contracts.swapExecutor;
}

function primeWbnbAllowance(): `0x${string}` {
  const spender = bscRouteFiSpender();
  writeSwapAllowanceSnapshot({
    chainId: 56,
    account: wallet.account,
    token: wbnb.address,
    spender,
    allowance: 0n,
  });
  return spender;
}

function decimalToMockUnits(value: string, decimals: number): string {
  const [whole = '0', fraction = ''] = value.split('.');
  const paddedFraction = `${fraction}${'0'.repeat(decimals)}`.slice(0, decimals);
  return `${BigInt(whole || '0') * 10n ** BigInt(decimals) + BigInt(paddedFraction || '0')}`;
}

function unitsToMockDecimal(value: bigint, decimals: number): string {
  const scale = 10n ** BigInt(decimals);
  const whole = value / scale;
  const fraction = value % scale;
  if (fraction === 0n) return whole.toString();
  return `${whole}.${fraction.toString().padStart(decimals, '0').replace(/0+$/, '')}`;
}

function findMockToken(address: string): Token {
  const lower = address.toLowerCase();
  return [bnb, usdt, wbnb, usdc, taxedToken, tokenA, tokenB, v2RoutedToken, ...BSC_TOKEN_PROFILE.commonTokens, ...BSC_UNIFIED_HOT_TOKENS]
    .find((token) => token.address.toLowerCase() === lower) ?? {
    chainId: 56,
    address: lower as `0x${string}`,
    symbol: 'MOCK',
    name: 'Mock Token',
    decimals: 18,
  };
}

function routeFiContextFromReadItem(item: { callData: `0x${string}` }, chainId: number): QuoteRequestContext {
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

function mockRouteFiRawQuote(context: QuoteRequestContext): RouteFiOnchainQuoteResult {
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

function mockFourMemeTokenInfo(mainToken: Token = taxedToken, raisedToken: Token = usdt) {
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

function mockPreviewFromContext(context: QuoteRequestContext, requestKey = 'quote-key'): PreviewQuote {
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

function mockQuoteResult(context: QuoteRequestContext, requestKey = 'quote-key'): QuoteResult {
  const preview = mockPreviewFromContext(context, requestKey);
  const rawQuote = mockRouteFiRawQuote(context);
  const config = getRouteFiOnchainConfig(context.chainId);
  return {
    sourceId: 'routefi',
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

function mockNativeWrapQuoteResult(context: QuoteRequestContext, requestKey = 'native-wrap-key'): QuoteResult {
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

function mockRouteFiFinalQuote(finalQuote: FinalQuote = defaultFinalQuote): void {
  vi.mocked(buildRouteFiOnchainFinalQuote).mockResolvedValue(finalQuote);
}

function mockNativeWrapFinalQuote(finalQuote: FinalQuote = defaultFinalQuote): void {
  vi.mocked(buildNativeWrapFinalQuote).mockResolvedValue(finalQuote);
}

function mockInternalFinalQuote(finalQuote: FinalQuote = defaultFinalQuote): void {
  vi.mocked(buildInternalFinalQuote).mockResolvedValue(finalQuote);
}

function createFetchMock(_tokenList = [bnb, usdt], _finalQuote?: Record<string, unknown>) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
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

function previewCalls() {
  return vi.mocked(requestQuoteFromRegistry).mock.calls;
}

async function mockAggregateReadPlan(input: {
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
          abi: handlerDetectAbi,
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

      if (item.id === 'fourmeme.trySell' || item.id === 'fourmeme.tryBuy') {
        const tokenManager = getFourMemeContracts(input.chainId)?.contract;
        if (!tokenManager) throw new Error('FourMeme contract must be configured for this test');
        const outputAmount = 300n * 10n ** 18n;
        const value = [tokenManager, usdt.address, outputAmount, 0n, 0n, 10n ** 18n];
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

function hasDeprecatedRouteFiApiCall(fetcher: ReturnType<typeof createFetchMock>) {
  return fetcher.mock.calls.some(([input]) => String(input).includes('/v1/'));
}

async function flushEffects() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function flushDynamicImports() {
  await act(async () => {
    await vi.dynamicImportSettled();
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function drainIdleCallbacks(idleCallbacks: IdleRequestCallback[]) {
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

async function advanceSelectionOrchestratorFallback() {
  await advanceTimersAndFlush(1_200);
  await advanceTimersAndFlush(SEED_QUOTE_MIN_DELAY_MS);
}

async function advanceSwapRefreshTick() {
  await advanceTimersAndFlush(1_500);
}
async function advanceTimersAndFlush(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  await flushEffects();
  await flushDynamicImports();
  await flushEffects();
}

describe('SwapPage quote timing', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    window.localStorage.clear();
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
    clearRouteFiSeedQuoteInFlight();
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
    vi.mocked(buildInternalFinalQuote).mockReset();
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

  it('waits about 100ms before requesting a preview quote', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await flushEffects();

    expect(screen.getByRole('button', { name: '请先连接钱包' }).textContent).toBe('请先连接钱包');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(99);
    });
    expect(previewCalls()).toHaveLength(0);

    await advanceTimersAndFlush(1);

    // 当前金额 quote 与后台 discovery 进入同一个协调器，只发送一次 quoteBest。
    expect(previewCalls()).toHaveLength(1);
    expect(hasDeprecatedRouteFiApiCall(fetcher)).toBe(false);
    await waitFor(() => expect(screen.getByRole('button', { name: '请先连接钱包' })).toBeTruthy());
  });

  it('blocks with a short quote state and shows the quote error below the CTA', async () => {
    vi.mocked(requestQuoteFromRegistry).mockRejectedValue(new Error('NO_ROUTE'));
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);

    const button = screen.getByRole('button', { name: '暂无报价' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toBe('暂无可用流动性。');

    fireEvent.click(button);
    await flushEffects();
    expect(buildRouteFiOnchainFinalQuote).not.toHaveBeenCalled();
    expect(submitSwapTx).not.toHaveBeenCalled();
  });

  it('keeps a retryable RPC quote failure non-blocking while preserving the current quote cycle', async () => {
    vi.mocked(requestQuoteFromRegistry).mockRejectedValue({
      name: 'RpcRequestError',
      message: 'RPC Request failed. URL: https://rpc.example Request body: {"method":"eth_call"}',
      cause: { name: 'HttpRequestError', status: 503 },
    });
    vi.stubGlobal('fetch', createFetchMock());
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);

    expect(screen.getByText('RPC 节点暂时不可用，正在切换节点并重试。')).toBeTruthy();
    const button = screen.getByRole('button', { name: '正在寻找最优交易路径' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(document.body.textContent).not.toContain('https://rpc.example');
    expect(document.body.textContent).not.toContain('eth_call');
  });

  it('replaces an empty RouteFi quote revert with a localized unavailable-route message', async () => {
    vi.mocked(requestQuoteFromRegistry).mockRejectedValue(new AggregateReadItemError({
      itemId: 'routefi.quote',
      target: '0x1111111111111111111111111111111111111111',
      returnData: '0x',
    }));
    vi.stubGlobal('fetch', createFetchMock());
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);

    const button = screen.getByRole('button', { name: '暂无报价' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toBe('当前交易对暂无可用交易路径。');
    expect(document.body.textContent).not.toContain('Multicall3 item reverted');
  });

  it('prints TOKEN_TO_TOKEN_NOT_ALLOWED contract quote failures through the error logger', async () => {
    const contractError = new Error(
      'Execution reverted with reason: TOKEN_TO_TOKEN_NOT_ALLOWED',
    );
    vi.mocked(requestQuoteFromRegistry).mockRejectedValue(contractError);
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', createFetchMock());
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);

    expect(errorLog).toHaveBeenCalledWith(
      '[w-debug:quote]',
      'routefi:TOKEN_TO_TOKEN_NOT_ALLOWED',
      expect.objectContaining({
        code: 'TOKEN_TO_TOKEN_NOT_ALLOWED',
        chainId: 56,
        tokenIn: ZERO_ADDRESS,
        tokenOut: usdt.address,
        error: contractError,
      }),
    );
  });

  it('disables the main swap button while waiting for the first quote preview', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await flushEffects();

    const button = screen.getByRole('button', { name: '正在寻找最优交易路径' });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(previewCalls()).toHaveLength(0);

    fireEvent.click(button);
    await flushEffects();
    expect(buildRouteFiOnchainFinalQuote).not.toHaveBeenCalled();
    expect(submitSwapTx).not.toHaveBeenCalled();
  });

  it('clears the quote blocking error banner after editing the amount', async () => {
    vi.mocked(requestQuoteFromRegistry).mockRejectedValue(new Error('NO_ROUTE'));
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    expect(screen.getByRole('button', { name: '暂无报价' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('暂无可用流动性。');

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '2' } });
    await flushEffects();

    expect(screen.queryByRole('button', { name: '暂无报价' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('normalizes redundant leading zeroes without dropping the editable decimal suffix', async () => {
    vi.stubGlobal('fetch', createFetchMock());
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    const payInput = screen.getByLabelText('支付') as HTMLInputElement;
    fireEvent.input(payInput, { target: { value: '00000.1' } });

    expect(payInput.value).toBe('0.1');
  });

  it('keeps submit errors in the error banner instead of the disabled quote button', async () => {
    vi.mocked(submitSwapTx).mockRejectedValueOnce(new Error('submit failed'));
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(200);

    fireEvent.click(screen.getByRole('button', { name: '交易' }));
    await flushEffects();

    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('submit failed'));
    expect(screen.queryByRole('button', { name: 'submit failed' })).toBeNull();
  });

  it('restores the swap button after the user cancels the wallet transaction', async () => {
    vi.mocked(submitSwapTx).mockRejectedValueOnce({ code: 4001, message: 'User rejected the request.' });
    vi.stubGlobal('fetch', createFetchMock());
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(200);

    fireEvent.click(screen.getByRole('button', { name: '交易' }));
    await flushEffects();

    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('用户已取消'));
    const button = screen.getByRole('button', { name: '交易' }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
  });

  it('initializes tokens without requesting the deprecated RouteFi token list', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);

    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    expect(hasDeprecatedRouteFiApiCall(fetcher)).toBe(false);
    expect(screen.getByText('BNB')).toBeTruthy();
    expect(screen.getByText('USDT')).toBeTruthy();
  });

  it('does not restart selection when opening the selector only refreshes token metadata', async () => {
    const tokenListRuntime = await import('../../src/ecosystems/evm/features/swap/page/swap-token-list-runtime');
    const refreshTokenList = vi.spyOn(tokenListRuntime, 'refreshIfChanged').mockResolvedValue(undefined);
    vi.stubGlobal('fetch', createFetchMock([bnb, usdt, usdc]));
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await advanceSelectionOrchestratorFallback();

    const selectionCallCount = () => vi.mocked(executeAggregateReadPlan).mock.calls
      .filter(([input]) => input.source === 'selection-orchestrator').length;
    const beforeOpen = selectionCallCount();

    fireEvent.click(screen.getByRole('button', { name: 'USDT' }));
    const dialog = await screen.findByRole('dialog', { name: '选择接收代币' });
    await flushEffects();
    await waitFor(() => expect(refreshTokenList).toHaveBeenCalledWith(56, expect.any(Array), expect.any(AbortSignal)));
    refreshTokenList.mockClear();

    fireEvent.click(within(dialog).getByRole('button', { name: '关闭选择代币' }));
    await flushEffects();
    await waitFor(() => expect(refreshTokenList).toHaveBeenCalledWith(56, expect.any(Array), expect.any(AbortSignal)));
    await advanceTimersAndFlush(1_500);

    expect(selectionCallCount()).toBe(beforeOpen);
  });

  it('renders the banner loading placeholder above the swap card and preserves its slot when data is disabled', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);

    const { container } = render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    const layout = container.querySelector('.swap-layout');
    const mainColumn = container.querySelector('.swap-main-column');
    const banner = container.querySelector('.swap-banner-placeholder');
    const slot = container.querySelector('.swap-card-slot');
    const panel = container.querySelector('.swap-panel');

    expect(layout?.children[0]).toBe(mainColumn);
    expect(mainColumn?.children[0]).toBe(banner);
    expect(mainColumn?.children[1]).toBe(slot);
    expect(slot?.firstElementChild).toBe(panel);
    expect(banner?.getAttribute('aria-hidden')).toBe('true');

    await advanceTimersAndFlush(1_200);
    await waitFor(() => expect(container.querySelector('.swap-banner-placeholder')).toBeNull());
    expect(mainColumn?.children[0]?.classList.contains('swap-banner-empty')).toBe(true);
    expect(mainColumn?.children[1]).toBe(slot);
  });

  it('shows quote details only after the user enters an amount', async () => {
    const fetcher = createFetchMock();
    const onQuoteCriticalWindowChange = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const { container } = render(
      <SwapPage
        chainId={56}
        onWalletChange={() => undefined}
        connectWallet={vi.fn()}
        onQuoteCriticalWindowChange={onQuoteCriticalWindowChange}
      />,
    );
    await flushEffects();

    const layout = container.querySelector('.swap-layout');
    expect(layout?.getAttribute('data-swap-mode')).toBe('routefi');
    expect(layout?.getAttribute('data-quote-current')).toBe('false');
    expect(screen.queryByText('价格')).toBeNull();
    expect(screen.queryByText('滑点')).toBeNull();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(250);

    await waitFor(() => expect(screen.getByText('价格')).toBeTruthy());
    expect(screen.getByText('价格')).toBeTruthy();
    expect(screen.getByText('滑点')).toBeTruthy();
    expect(onQuoteCriticalWindowChange).toHaveBeenCalledWith(true);

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '' } });
    await flushEffects();
    expect(onQuoteCriticalWindowChange).toHaveBeenLastCalledWith(false);
  });

  it('releases the quote critical window after the safety timeout', async () => {
    const onQuoteCriticalWindowChange = vi.fn();
    vi.stubGlobal('fetch', createFetchMock());
    vi.mocked(executeAggregateReadPlan).mockImplementation(
      () => new Promise(() => undefined),
    );
    render(
      <SwapPage
        chainId={56}
        onWalletChange={() => undefined}
        connectWallet={vi.fn()}
        onQuoteCriticalWindowChange={onQuoteCriticalWindowChange}
      />,
    );
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await flushEffects();
    expect(onQuoteCriticalWindowChange).toHaveBeenCalledWith(true);
    expect(screen.queryByText('价格')).toBeNull();

    await advanceTimersAndFlush(11_999);
    expect(onQuoteCriticalWindowChange).not.toHaveBeenLastCalledWith(false);
    expect(screen.queryByText('价格')).toBeNull();

    await advanceTimersAndFlush(1);
    expect(onQuoteCriticalWindowChange).toHaveBeenLastCalledWith(false);
    await waitFor(() => expect(screen.getByText('价格')).toBeTruthy());
  });

  it('shows Handler tax simulation in quote details without blocking the swap flow', async () => {
    saveCustomToken(taxedToken);
    storeTokenSelection(56, bnb, taxedToken, localStorage);
    const fetcher = createFetchMock([bnb, taxedToken]);
    const idleCallbacks: IdleRequestCallback[] = [];
    const requestIdleCallback = vi.fn((callback: IdleRequestCallback) => {
      idleCallbacks.push(callback);
      return idleCallbacks.length;
    });
    vi.stubGlobal('requestIdleCallback', requestIdleCallback);
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    vi.stubGlobal('fetch', fetcher);
    const { container } = render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await drainIdleCallbacks(idleCallbacks);

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(250);
    await advanceTimersAndFlush(350);
    await advanceTimersAndFlush(0);
    await flushDynamicImports();
    await advanceTimersAndFlush(350);
    await flushDynamicImports();
    await advanceTimersAndFlush(0);
    await flushDynamicImports();

    expect(container.textContent).toContain('税率');
    expect(container.textContent).not.toContain('税费检测（参考）');
    expect(container.textContent).toContain('买5%');
    expect(container.textContent).toContain('卖5%');
    expect(container.textContent).toContain('转0%');
    expect(handlerTaxMock.simulateBatch).toHaveBeenCalledWith(
      expect.objectContaining({
        chainId: 56,
        targetTokens: [expect.objectContaining({ address: taxedToken.address })],
      }),
    );
    expect(screen.getByRole('button', { name: '交易' })).toBeTruthy();
  });

  it('uses tax plus 1% as effective slippage with auto slippage enabled by default', async () => {
    saveCustomToken(taxedToken);
    storeTokenSelection(56, bnb, taxedToken, localStorage);
    const fetcher = createFetchMock([bnb, taxedToken]);
    const idleCallbacks: IdleRequestCallback[] = [];
    const requestIdleCallback = vi.fn((callback: IdleRequestCallback) => {
      idleCallbacks.push(callback);
      return idleCallbacks.length;
    });
    vi.stubGlobal('requestIdleCallback', requestIdleCallback);
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    vi.stubGlobal('fetch', fetcher);

    const { container } = render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await drainIdleCallbacks(idleCallbacks);

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    expect((await screen.findByRole('button', { name: '自动' })).className).toContain('active');
    expect(readUserPreferences().swap.autoSlippageEnabled).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }));

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(250);
    await advanceTimersAndFlush(350);
    await advanceTimersAndFlush(0);
    await flushDynamicImports();
    await advanceTimersAndFlush(350);
    await flushDynamicImports();
    await advanceTimersAndFlush(250);
    await flushDynamicImports();
    await flushEffects();

    expect(handlerTaxMock.simulateBatch).toHaveBeenCalled();
    expect(container.textContent).toContain('6%（自动）');
    expect(previewCalls().some(([, context]) => context.slippageBps === 600)).toBe(true);
    expect(readUserPreferences().swap.slippageBps).not.toBe(600);
  });

  it('temporarily uses manual slippage when auto tax is unavailable without disabling the preference', async () => {
    saveCustomToken(taxedToken);
    storeTokenSelection(56, bnb, taxedToken, localStorage);
    storeSlippageBps(100);
    handlerTaxMock.simulateBatch.mockResolvedValue({
      [taxedToken.address.toLowerCase()]: {
        status: 'unavailable',
        buyTaxBps: null,
        sellTaxBps: null,
        transferTaxBps: null,
        failedStage: 0,
        statusBits: 0,
      },
    });
    const fetcher = createFetchMock([bnb, taxedToken]);
    const idleCallbacks: IdleRequestCallback[] = [];
    vi.stubGlobal('requestIdleCallback', vi.fn((callback: IdleRequestCallback) => {
      idleCallbacks.push(callback);
      return idleCallbacks.length;
    }));
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    vi.stubGlobal('fetch', fetcher);

    const { container } = render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await drainIdleCallbacks(idleCallbacks);

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    expect((await screen.findByRole('button', { name: '自动' })).className).toContain('active');
    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }));

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(250);
    await advanceTimersAndFlush(350);
    await advanceTimersAndFlush(0);
    await flushDynamicImports();
    await advanceTimersAndFlush(350);
    await flushDynamicImports();
    await advanceTimersAndFlush(250);
    await flushDynamicImports();
    await flushEffects();

    expect(handlerTaxMock.simulateBatch).toHaveBeenCalled();
    expect(previewCalls().some(([, context]) => context.slippageBps === 100)).toBe(true);
    expect(container.textContent).not.toContain('1%（自动）');
    expect(readUserPreferences().swap.autoSlippageEnabled).toBeUndefined();
    expect(readUserPreferences().swap.slippageBps).not.toBe(600);

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    expect((await screen.findByRole('button', { name: '自动' })).className).toContain('active');
    expect(screen.getByText('测税暂不可用，当前临时使用手动滑点。')).toBeTruthy();
  });

  it('turns off swap auto slippage when a manual preset is selected', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    expect((await screen.findByRole('button', { name: '自动' })).className).toContain('active');
    fireEvent.click(screen.getByRole('button', { name: '0.5%' }));
    expect(readUserPreferences().swap.autoSlippageEnabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }));

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(250);

    expect(previewCalls()[0][1].slippageBps).toBe(50);
  });

  it('does not quote invalid amounts', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '0' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });

    expect(previewCalls()).toHaveLength(0);
  });

  it('rejects more than 9 significant fractional digits without truncating the amount', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '0.123456789987654321' } });

    expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe('');
    await waitFor(() => expect(screen.getByText('小数部分最多支持 9 个有效数字')).toBeTruthy());
  });

  it('uses exact-output mode when the receive amount is edited', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('接收'), { target: { value: '300' } });
    await advanceTimersAndFlush(200);

    const request = previewCalls()[0][1];
    expect(request.quoteSide).toBe('exactOut');
    expect(request.receiveAmount).toBe('300');
    expect(request.payAmount).toBe('');
    expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe('1');
  });

  it('limits a quoted amount to the editable precision when switching token direction', async () => {
    const quotedOutput = '308641972808641972';
    vi.mocked(executeAggregateReadPlan).mockImplementation(async (input) => {
      const result = await mockAggregateReadPlan(input);
      for (const id of ['routefi.quote', 'routefi.seedQuote']) {
        const quote = result.values[id] as RouteFiOnchainQuoteResult | undefined;
        if (!quote || quote.amountIn === 0n) continue;
        quote.amountOut = BigInt(quotedOutput);
        quote.amountOutMin = BigInt(quotedOutput);
      }
      return result;
    });
    vi.stubGlobal('fetch', createFetchMock());
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('0.308641972808641972');

    fireEvent.click(screen.getByRole('button', { name: '切换代币' }));

    const payInput = screen.getByLabelText('支付') as HTMLInputElement;
    expect(payInput.value).toBe('0.308641972');
    fireEvent.input(payInput, { target: { value: '0.30864197' } });
    expect(payInput.value).toBe('0.30864197');
  });

  it('limits an exact-output pay quote when it becomes the editable receive amount', async () => {
    const quotedInput = 308641972808641972n;
    vi.mocked(executeAggregateReadPlan).mockImplementation(async (input) => {
      const result = await mockAggregateReadPlan(input);
      for (const id of ['routefi.quote', 'routefi.seedQuote']) {
        const quote = result.values[id] as RouteFiOnchainQuoteResult | undefined;
        if (!quote) continue;
        quote.amountIn = quotedInput;
        quote.requiredAmountIn = quotedInput;
        quote.maxAmountIn = quotedInput;
      }
      return result;
    });
    vi.stubGlobal('fetch', createFetchMock());
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('接收'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe('0.308641972808641972');

    fireEvent.click(screen.getByRole('button', { name: '切换代币' }));

    const receiveInput = screen.getByLabelText('接收') as HTMLInputElement;
    expect(receiveInput.value).toBe('0.308641972');
    fireEvent.input(receiveInput, { target: { value: '0.30864197' } });
    expect(receiveInput.value).toBe('0.30864197');
  });

  it('raises RouteFi exact-input receive estimates by 0.8% for display only', async () => {
    saveCustomToken(tokenA);
    storeTokenSelection(56, bnb, tokenA);
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);

    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('302.4');
    expect(previewCalls()[0][1].payAmount).toBe('1');
  });

  it('uses custom slippage above 10% when requesting a preview quote', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    const customSlippage = (await screen.findByLabelText('自定义滑点')) as HTMLInputElement;
    fireEvent.focus(customSlippage);
    fireEvent.input(customSlippage, { target: { value: '12.5' } });

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);

    const request = previewCalls()[0][1];
    expect(request.slippageBps).toBe(1250);
    const button = await screen.findByRole('button', { name: '滑点较高，继续交易' });
    expect((button as HTMLButtonElement).disabled).toBe(false);
    expect(button.className).toContain('swap-cta-warning');
  });

  it('uses the warning CTA color when the estimated price impact reaches 10%', async () => {
    handlerPricesMock.mockResolvedValue({
      [bnb.address.toLowerCase()]: 400,
      [usdt.address.toLowerCase()]: 1,
    });
    vi.stubGlobal('fetch', createFetchMock());
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(0);

    expect(handlerPricesMock).toHaveBeenCalled();
    expect(screen.getByLabelText('价格影响 -25%').textContent).toContain('-25%');
    const button = await screen.findByRole('button', { name: '价格影响较高，继续交易' });
    expect((button as HTMLButtonElement).disabled).toBe(false);
    expect(button.className).toContain('swap-cta-warning');
  });

  it('uses an exact high-danger CTA when the estimated price impact reaches 50%', async () => {
    handlerPricesMock.mockResolvedValue({
      [bnb.address.toLowerCase()]: 600,
      [usdt.address.toLowerCase()]: 1,
    });
    vi.stubGlobal('fetch', createFetchMock());
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(0);

    expect(screen.getByLabelText('价格影响 -50%').textContent).toContain('-50%');
    const button = await screen.findByRole('button', { name: '价格影响高达50%，请谨慎交易。' });
    expect((button as HTMLButtonElement).disabled).toBe(false);
    expect(button.className).toContain('swap-cta-danger');
    expect(button.className).not.toContain('swap-cta-warning');
  });

  it('uses a combined warning label when slippage and price impact are both high', async () => {
    handlerPricesMock.mockResolvedValue({
      [bnb.address.toLowerCase()]: 400,
      [usdt.address.toLowerCase()]: 1,
    });
    vi.stubGlobal('fetch', createFetchMock());
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    const customSlippage = (await screen.findByLabelText('自定义滑点')) as HTMLInputElement;
    fireEvent.focus(customSlippage);
    fireEvent.input(customSlippage, { target: { value: '12.5' } });

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(0);

    const button = await screen.findByRole('button', { name: '交易风险较高，继续交易' });
    expect((button as HTMLButtonElement).disabled).toBe(false);
    expect(button.className).toContain('swap-cta-warning');
  });

  it('restores the last custom slippage after reopening the swap page', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    const first = render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    const firstCustomSlippage = await screen.findByLabelText('自定义滑点');
    fireEvent.focus(firstCustomSlippage);
    fireEvent.input(firstCustomSlippage, { target: { value: '12.5' } });
    first.unmount();

    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    fireEvent.click(screen.getByRole('button', { name: '设置' }));

    expect(((await screen.findByLabelText('自定义滑点')) as HTMLInputElement).value).toBe('12.5');
  });

  it('shows queried default gas speed and restores selected gas speed', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    const request = vi.fn(async ({ method }: { method: string }) => {
      if (method === 'eth_gasPrice') return '0x5f5e100';
      return '0x1';
    });
    const gasWallet = {
      ...wallet,
      provider: {
        request: request as Eip1193Provider['request'],
      },
    };
    const first = render(<SwapPage chainId={56} wallet={gasWallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await advanceTimersAndFlush(1_000);

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    expect(await screen.findByRole('button', { name: '默认 (0.1)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '快速 (1)' }));
    expect(readUserPreferences().chainSettings['56']?.gasSpeed).toBe('fast');
    first.unmount();

    render(<SwapPage chainId={56} wallet={gasWallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await advanceTimersAndFlush(1_000);
    fireEvent.click(screen.getByRole('button', { name: '设置' }));

    expect((await screen.findByRole('button', { name: '快速 (1)' })).className).toContain('active');
  });

  it('clears both amount inputs whenever precise approval mode changes', async () => {
    vi.stubGlobal('fetch', createFetchMock());
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    const payInput = screen.getByLabelText('支付') as HTMLInputElement;
    const receiveInput = screen.getByLabelText('接收') as HTMLInputElement;
    fireEvent.input(payInput, { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    expect(payInput.value).toBe('1');
    expect(receiveInput.value).not.toBe('');

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    const preciseApprovalSwitch = await screen.findByRole('switch', { name: '精准授权' });
    fireEvent.click(preciseApprovalSwitch);

    expect(preciseApprovalSwitch.getAttribute('aria-checked')).toBe('true');
    expect(payInput.value).toBe('');
    expect(receiveInput.value).toBe('');
    expect(readUserPreferences().swap.approvalMode).toBe('exact');

    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }));
    fireEvent.input(payInput, { target: { value: '2' } });
    await advanceTimersAndFlush(200);
    expect(payInput.value).toBe('2');
    expect(receiveInput.value).not.toBe('');

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    fireEvent.click(screen.getByRole('switch', { name: '精准授权' }));

    expect(payInput.value).toBe('');
    expect(receiveInput.value).toBe('');
    expect(readUserPreferences().swap.approvalMode).toBe('unlimited');
  });

  it('reserves gas when MAX uses the native BNB balance', async () => {
    vi.mocked(readTokenBalance).mockResolvedValue('0.003001019987654321');
    vi.mocked(readTokenBalancesInfoQueuedMulticall).mockImplementation(async (_owner, balanceTokens) =>
      Object.fromEntries(
        balanceTokens.map((balanceToken) => [
          `${balanceToken.chainId}:${balanceToken.address.toLowerCase()}`,
          balanceToken.address.toLowerCase() === ZERO_ADDRESS
            ? { raw: 3_001_019_987_654_321n, formatted: '0.003001019987654321' }
            : { raw: 10n, formatted: '10' },
        ]),
      ),
    );
    vi.mocked(readTokenBalancesInfoMulticall).mockImplementation(async (_owner, balanceTokens) =>
      Object.fromEntries(
        balanceTokens.map((balanceToken) => [
          `${balanceToken.chainId}:${balanceToken.address.toLowerCase()}`,
          balanceToken.address.toLowerCase() === ZERO_ADDRESS
            ? { raw: 3_001_019_987_654_321n, formatted: '0.003001019987654321' }
            : { raw: 10n, formatted: '10' },
        ]),
      ),
    );
    gasPriceCacheMock.getCachedWalletGasPriceWei.mockReturnValue('50000000');
    gasPriceCacheMock.loadWalletGasPriceWei.mockResolvedValue('50000000');
    gasPriceCacheMock.refreshWalletGasPriceWei.mockResolvedValue('50000000');
    vi.mocked(executeAggregateReadPlan).mockImplementation(async (input) => {
      const result = await mockAggregateReadPlan(input);
      for (const id of Object.keys(result.values)) {
        if (!id.startsWith('balance.')) continue;
        const current = result.values[id] as { key: string; token: Token; balance: { raw: bigint; formatted: string } };
        const value = {
          ...current,
          balance: { raw: 3_001_019_987_654_321n, formatted: '0.003001019987654321' },
        };
        result.values[id] = value;
        result.items[id] = { success: true, returnData: '0x', value };
      }
      return result;
    });
    vi.stubGlobal('fetch', createFetchMock());
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await advanceTimersAndFlush(1_500);

    fireEvent.click(screen.getByRole('button', { name: 'MAX' }));
    await flushEffects();
    await flushDynamicImports();
    await flushEffects();

    expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe('0.00287601998');
    expect((screen.getByLabelText('支付') as HTMLInputElement).value).not.toBe('0.003001019987654321');

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    fireEvent.click(await screen.findByRole('button', { name: '快速 (1)' }));
    expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe('');
  });

  it('rejects malformed amounts without quoting and still prompts wallet connection', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '0.0.1212' } });
    await advanceTimersAndFlush(250);

    expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe('');
    expect(screen.getByRole('button', { name: '请先连接钱包' })).toBeTruthy();
    expect(previewCalls()).toHaveLength(0);
  });

  it('formats quote detail slippage and opens settings from the detail edit button', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    fireEvent.click(await screen.findByRole('button', { name: '5%' }));
    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }));

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(250);

    await waitFor(() => expect(screen.getByText('5%')).toBeTruthy());
    expect(screen.getByText('5%')).toBeTruthy();
    expect(screen.queryByText('5.00%')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '编辑滑点上限' }));

    expect(await screen.findByRole('dialog', { name: '设置' })).toBeTruthy();
  });

  it('estimates the opposite amount while a fresh quote is pending', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('300');

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '2' } });
    await flushEffects();

    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('600');
    expect(screen.getByRole('button', { name: '请先连接钱包' })).toBeTruthy();
  });

  it('does not show a final-quote refresh blocker while a local estimate waits for the next quote', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('300');

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '2' } });
    await flushEffects();

    expect(screen.queryByRole('button', { name: '正在刷新最终报价' })).toBeNull();
    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('600');
    expect(previewCalls()).toHaveLength(1);
  });

  it('clears local estimates and shows route loading after selecting another token', async () => {
    const fetcher = createFetchMock([bnb, usdt, usdc]);
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('300');

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '2' } });
    await flushEffects();
    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('600');

    fireEvent.click(screen.getByRole('button', { name: 'USDT' }));
    expect(await screen.findByRole('dialog', { name: '选择接收代币' })).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: /USDC/ })[0]);
    await flushEffects();

    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('');
    expect(screen.getByRole('button', { name: '请先连接钱包' })).toBeTruthy();
  });

  it('clamps a preserved exact-input amount to the newly selected pay token precision', async () => {
    const fist = BSC_UNIFIED_HOT_TOKENS.find((token) => token.symbol === 'FIST');
    if (!fist) throw new Error('expected the BSC FIST token fixture');
    vi.stubGlobal('fetch', createFetchMock());
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '0.002186302' } });
    await advanceTimersAndFlush(200);
    vi.mocked(requestQuoteFromRegistry).mockClear();

    fireEvent.click(screen.getByRole('button', { name: 'BNB' }));
    const dialog = await screen.findByRole('dialog', { name: '选择支付代币' });
    fireEvent.click(within(dialog).getByRole('tab', { name: '热门代币' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'FISTFIST' }));
    await flushEffects();

    expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe('0.002186');
    await advanceSelectionOrchestratorFallback();
    await advanceTimersAndFlush(200);

    expect(vi.mocked(requestQuoteFromRegistry).mock.calls.some(([, context]) =>
      context.inputToken.address.toLowerCase() === fist.address.toLowerCase()
      && context.payAmount === '0.002186')).toBe(true);
    expect((screen.getByLabelText('接收') as HTMLInputElement).value).not.toBe('');
    expect(screen.queryByRole('button', { name: '正在寻找最优交易路径' })).toBeNull();
  });

  it('clamps a preserved exact-output amount to the newly selected receive token precision', async () => {
    const fist = BSC_UNIFIED_HOT_TOKENS.find((token) => token.symbol === 'FIST');
    if (!fist) throw new Error('expected the BSC FIST token fixture');
    vi.stubGlobal('fetch', createFetchMock());
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('接收'), { target: { value: '0.123456789' } });
    await advanceTimersAndFlush(200);
    vi.mocked(requestQuoteFromRegistry).mockClear();

    fireEvent.click(screen.getByRole('button', { name: 'USDT' }));
    const dialog = await screen.findByRole('dialog', { name: '选择接收代币' });
    fireEvent.click(within(dialog).getByRole('tab', { name: '热门代币' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'FISTFIST' }));
    await flushEffects();

    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('0.123456');
    await advanceSelectionOrchestratorFallback();
    await advanceTimersAndFlush(200);

    expect(vi.mocked(requestQuoteFromRegistry).mock.calls.some(([, context]) =>
      context.outputToken.address.toLowerCase() === fist.address.toLowerCase()
      && context.receiveAmount === '0.123456')).toBe(true);
    expect(Number((screen.getByLabelText('支付') as HTMLInputElement).value)).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: '正在寻找最优交易路径' })).toBeNull();
  });

  it('keeps the entered amount and automatically requotes after selecting a V2 routed token', async () => {
    saveCustomToken(v2RoutedToken);
    vi.stubGlobal('fetch', createFetchMock());
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('300');
    vi.mocked(requestQuoteFromRegistry).mockClear();
    let resolveStaleRouteFiRead!: (value: Awaited<ReturnType<typeof mockAggregateReadPlan>>) => void;
    let staleRouteFiContext: QuoteRequestContext | undefined;
    const staleRouteFiRead = new Promise<Awaited<ReturnType<typeof mockAggregateReadPlan>>>((resolve) => {
      resolveStaleRouteFiRead = resolve;
    });
    let resolveV2Selection!: (value: Awaited<ReturnType<typeof mockAggregateReadPlan>>) => void;
    let v2SelectionResult: Promise<Awaited<ReturnType<typeof mockAggregateReadPlan>>> | undefined;
    const v2SelectionRead = new Promise<Awaited<ReturnType<typeof mockAggregateReadPlan>>>((resolve) => {
      resolveV2Selection = resolve;
    });
    vi.mocked(executeAggregateReadPlan).mockImplementation((input) => {
      if (input.source === 'selection-orchestrator') {
        v2SelectionResult = mockAggregateReadPlan(input);
        return v2SelectionRead;
      }
      const quoteItem = input.plan.items.find((item) => item.id === 'routefi.quote');
      if (input.source.startsWith('routefi:amount-refresh') && quoteItem) {
        const context = routeFiContextFromReadItem(quoteItem, input.chainId);
        if (context.outputToken.address.toLowerCase() === v2RoutedToken.address.toLowerCase()) {
          staleRouteFiContext = context;
          return staleRouteFiRead;
        }
      }
      return mockAggregateReadPlan(input);
    });

    fireEvent.click(screen.getByRole('button', { name: 'USDT' }));
    const dialog = await screen.findByRole('dialog', { name: '选择接收代币' });
    fireEvent.click(within(dialog).getByRole('button', { name: /V2V2/ }));

    expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe('1');
    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('');
    await advanceTimersAndFlush(200);
    if (!staleRouteFiContext || !v2SelectionResult) {
      throw new Error('expected concurrent RouteFi quote and V2 selection reads');
    }
    resolveV2Selection(await v2SelectionResult);
    await advanceTimersAndFlush(0);
    await advanceTimersAndFlush(200);

    expect(vi.mocked(requestQuoteFromRegistry).mock.calls.some(([, context]) =>
      context.outputToken.address.toLowerCase() === v2RoutedToken.address.toLowerCase())).toBe(true);
    expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe('1');
    expect(Number((screen.getByLabelText('接收') as HTMLInputElement).value)).toBeGreaterThan(0);

    const failedRouteFiQuote = {
      ...mockRouteFiRawQuote(staleRouteFiContext),
      ok: false,
      route: {
        legs: [],
        poolHopCount: 0,
        routeHash: `0x${'0'.repeat(64)}` as `0x${string}`,
      },
      reason: '0x' as const,
    };
    resolveStaleRouteFiRead({
      items: {
        'routefi.quote': {
          success: true,
          returnData: '0x',
          value: failedRouteFiQuote,
        },
      },
      values: { 'routefi.quote': failedRouteFiQuote },
    });
    await advanceTimersAndFlush(0);

    expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe('1');
    expect(Number((screen.getByLabelText('接收') as HTMLInputElement).value)).toBeGreaterThan(0);
  });

  it('restores a compatible historical rate across an auto-slippage transition before quoteRoute resolves', async () => {
    const currentPairContext: QuoteRequestContext = {
      chainId: 56,
      inputToken: bnb,
      outputToken: usdt,
      payAmount: '1',
      receiveAmount: '',
      quoteSide: 'exactIn',
      slippageBps: 100,
      feeMode: 'FROM_INPUT',
      feeConfigVersion: getChain(56).feeConfigVersion,
    };
    const historyContext: QuoteRequestContext = {
      chainId: 56,
      inputToken: bnb,
      outputToken: usdc,
      payAmount: '1',
      receiveAmount: '',
      quoteSide: 'exactIn',
      slippageBps: 787,
      feeMode: 'FROM_INPUT',
      feeConfigVersion: getChain(56).feeConfigVersion,
    };
    const currentPairAmountOut = 300n * 10n ** 18n;
    const historyAmountOut = 250n * 10n ** 18n;
    await setRouteFiRouteCacheEntry({
      context: buildRouteFiRouteCacheContext(currentPairContext),
      quote: {
        ...mockRouteFiRawQuote(currentPairContext),
        amountOut: currentPairAmountOut,
        amountOutMin: currentPairAmountOut,
      },
    });
    await setRouteFiRouteCacheEntry({
      context: buildRouteFiRouteCacheContext(historyContext),
      quote: {
        ...mockRouteFiRawQuote(historyContext),
        amountOut: historyAmountOut,
        amountOutMin: historyAmountOut,
      },
    });

    vi.stubGlobal('fetch', createFetchMock([bnb, usdt, usdc]));
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('300');

    const heldRead = new Promise<Awaited<ReturnType<typeof mockAggregateReadPlan>>>(() => undefined);
    vi.mocked(executeAggregateReadPlan).mockImplementation((input) =>
      input.source === 'selection-orchestrator' || input.source.startsWith('routefi:amount-refresh')
        ? heldRead
        : mockAggregateReadPlan(input));

    fireEvent.click(screen.getByRole('button', { name: 'USDT' }));
    const dialog = await screen.findByRole('dialog', { name: '选择接收代币' });
    fireEvent.click(within(dialog).getAllByRole('button', { name: /USDC/ })[0]);
    await advanceTimersAndFlush(0);

    expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe('1');
    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('250');
    expect(vi.mocked(executeAggregateReadPlan).mock.calls.some(([input]) =>
      input.source.startsWith('routefi:amount-refresh'))).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'USDC' }));
    const returnDialog = await screen.findByRole('dialog', { name: '选择接收代币' });
    fireEvent.click(within(returnDialog).getAllByRole('button', { name: /USDT/ })[0]);
    await advanceTimersAndFlush(0);

    expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe('1');
    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('300');
  });

  it('keeps known pair balances visible while selecting another token', async () => {
    await loadTokenBalances(wallet.account, [usdc], {
      reader: vi.fn(async () => ({ raw: 7250000000000000000n, formatted: '7.25' })),
    });
    vi.stubGlobal('fetch', createFetchMock([bnb, usdt, usdc]));
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await advanceSelectionOrchestratorFallback();

    expect(Array.from(document.querySelectorAll('.amount-balance-value')).map((node) => node.textContent))
      .toEqual(['10', '10']);
    fireEvent.click(screen.getByRole('button', { name: 'USDT' }));
    const dialog = await screen.findByRole('dialog', { name: '选择接收代币' });
    const usdcRow = Array.from(dialog.querySelectorAll<HTMLButtonElement>('.token-list .token-row'))
      .find((row) => row.querySelector('strong')?.textContent === 'USDC');
    fireEvent.click(usdcRow as HTMLButtonElement);

    expect(Array.from(document.querySelectorAll('.amount-balance-value')).map((node) => node.textContent))
      .toEqual(['10', '7.25']);
  });

  it('swaps token selection when the receive side selects the pay token', async () => {
    const fetcher = createFetchMock([bnb, usdt]);
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: 'USDT' }));
    const dialog = await screen.findByRole('dialog', { name: '选择接收代币' });
    fireEvent.click(within(dialog).getAllByRole('button', { name: /BNB/ })[0]);
    await flushEffects();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '选择接收代币' })).toBeNull());

    const tokenButtons = document.querySelectorAll('.amount-box .token-button');
    expect(tokenButtons[0].getAttribute('aria-label')).toBe('USDT');
    expect(tokenButtons[1].getAttribute('aria-label')).toBe('BNB');
  });

  it('keeps both arbitrary BSC tokens when a newly selected pay token changes the pair', async () => {
    saveCustomToken(tokenA);
    saveCustomToken(tokenB);
    storeTokenSelection(56, bnb, tokenA);
    vi.stubGlobal('fetch', createFetchMock());
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    expect((screen.getByLabelText('接收') as HTMLInputElement).value).not.toBe('');

    fireEvent.click(screen.getByRole('button', { name: 'BNB' }));
    const dialog = await screen.findByRole('dialog', { name: '选择支付代币' });
    fireEvent.click(within(dialog).getAllByRole('button', { name: /BBB/ })[0]);
    await flushEffects();

    const tokenButtons = document.querySelectorAll('.amount-box .token-button');
    expect(tokenButtons[0].getAttribute('aria-label')).toBe('BBB');
    expect(tokenButtons[1].getAttribute('aria-label')).toBe('AAA');
    expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe('1');
    expect((screen.getByLabelText('接收') as HTMLInputElement).value).not.toBe('');
  });

  it('keeps both arbitrary BSC tokens when a newly selected receive token changes the pair', async () => {
    saveCustomToken(tokenA);
    saveCustomToken(tokenB);
    storeTokenSelection(56, tokenA, usdt);
    vi.stubGlobal('fetch', createFetchMock());
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: 'USDT' }));
    const dialog = await screen.findByRole('dialog', { name: '选择接收代币' });
    fireEvent.click(within(dialog).getAllByRole('button', { name: /BBB/ })[0]);
    await flushEffects();

    const tokenButtons = document.querySelectorAll('.amount-box .token-button');
    expect(tokenButtons[0].getAttribute('aria-label')).toBe('AAA');
    expect(tokenButtons[1].getAttribute('aria-label')).toBe('BBB');
  });

  it('keeps a new amount entered immediately after changing internal settlement tokens', async () => {
    saveCustomToken(taxedToken);
    storeTokenSelection(56, usdt, taxedToken);
    handlerPoolTypesMock.detect.mockResolvedValue({
      [taxedToken.address.toLowerCase()]: 'fourmeme',
    });
    vi.stubGlobal('fetch', createFetchMock([bnb, usdt, usdc, taxedToken]));
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await advanceSelectionOrchestratorFallback();

    fireEvent.click(screen.getByRole('button', { name: 'USDT' }));
    const dialog = await screen.findByRole('dialog', { name: '选择支付代币' });
    fireEvent.click(within(dialog).getAllByRole('button', { name: /BNB/ })[0]);
    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '0.001' } });
    await advanceTimersAndFlush(200);
    await advanceSelectionOrchestratorFallback();

    expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe('0.001');
  });

  it('keeps a configured non-common V2 base token opposite its child', async () => {
    saveCustomToken(v2BaseToken);
    saveCustomToken(v2RoutedToken);
    storeTokenSelection(56, bnb, v2RoutedToken);
    vi.stubGlobal('fetch', createFetchMock());
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: 'BNB' }));
    const dialog = await screen.findByRole('dialog', { name: '选择支付代币' });
    fireEvent.click(within(dialog).getAllByRole('button', { name: /V2BASE/ })[0]);
    await flushEffects();

    const tokenButtons = document.querySelectorAll('.amount-box .token-button');
    expect(tokenButtons[0].getAttribute('aria-label')).toBe('V2BASE');
    expect(tokenButtons[1].getAttribute('aria-label')).toBe('V2');
  });

  it('does not overwrite a manual token choice after the token list settles', async () => {
    const fetcher = createFetchMock([bnb, usdt, usdc]);
    vi.stubGlobal('fetch', fetcher);

    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: 'USDT' }));
    const dialog = await screen.findByRole('dialog', { name: '选择接收代币' });
    fireEvent.click(within(dialog).getAllByRole('button', { name: /BNB/ })[0]);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '选择接收代币' })).toBeNull());

    await flushEffects();

    const tokenButtons = document.querySelectorAll('.amount-box .token-button');
    expect(tokenButtons[0].getAttribute('aria-label')).toBe('USDT');
    expect(tokenButtons[1].getAttribute('aria-label')).toBe('BNB');
  });

  it('prefetches a seed quote after browser idle and uses it for instant local estimates', async () => {
    const fetcher = createFetchMock();
    let idleCallback: IdleRequestCallback | undefined;
    const requestIdleCallback = vi.fn((callback: IdleRequestCallback) => {
      idleCallback = callback;
      return 1;
    });
    vi.stubGlobal('requestIdleCallback', requestIdleCallback);
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    await advanceTimersAndFlush(1_200);
    expect(requestIdleCallback).toHaveBeenCalledWith(expect.any(Function), { timeout: 1500 });
    expect(previewCalls()).toHaveLength(0);

    await act(async () => {
      idleCallback?.({ didTimeout: false, timeRemaining: () => 50 });
    });
    await advanceTimersAndFlush(SEED_QUOTE_MIN_DELAY_MS);

    const seedRequest = previewCalls()[0][1];
    expect(seedRequest.payAmount).toBe('0.1');

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '2' } });
    await flushEffects();

    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('600');
  });

  it('refreshes route discovery in the background when token selection keeps an active amount', async () => {
    vi.stubGlobal('fetch', createFetchMock([bnb, usdt, usdc]));
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(0);
    vi.mocked(executeAggregateReadPlan).mockClear();
    vi.mocked(requestQuoteFromRegistry).mockClear();

    fireEvent.click(screen.getByRole('button', { name: 'USDT' }));
    const dialog = await screen.findByRole('dialog', { name: '选择接收代币' });
    fireEvent.click(within(dialog).getAllByRole('button', { name: /USDC/ })[0]);
    await advanceTimersAndFlush(0);

    expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe('1');
    expect(
      vi.mocked(executeAggregateReadPlan).mock.calls.some(([call]) =>
        call.plan.items.some((item) => item.id === 'routefi.seedQuote'),
      ),
    ).toBe(true);
    expect(
      previewCalls().some(([, context]) =>
        context.payAmount === '1' && context.outputToken.address.toLowerCase() === usdc.address.toLowerCase(),
      ),
    ).toBe(true);
  });

  it('does not poll Handler prices before the user enters an amount', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    await advanceTimersAndFlush(3600);

    expect(handlerPricesMock).not.toHaveBeenCalled();
  });

  it('does not emit swap-refresh ticks while only tokens are selected', async () => {
    localStorage.setItem('w.debugScopes', 'swap-refresh');
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={undefined} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    debug.mockClear();

    await advanceTimersAndFlush(3600);

    expect(debug).not.toHaveBeenCalledWith(
      '[w-debug:swap-refresh]',
      'tick:end',
      expect.anything(),
    );
    debug.mockRestore();
  });

  it('refreshes Handler prices independently without restarting on positive amount edits', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(0);

    expect(previewCalls()).toHaveLength(1);
    await advanceTimersAndFlush(1);
    expect(handlerPricesMock).toHaveBeenCalledOnce();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '2' } });
    await advanceTimersAndFlush(200);

    expect(handlerPricesMock).toHaveBeenCalledOnce();
    expect(previewCalls()).toHaveLength(2);

    await advanceTimersAndFlush(1_300);

    expect(handlerPricesMock.mock.calls.length).toBeGreaterThan(1);
  });

  it('applies a RouteFi quote without waiting for a slow Handler price request', async () => {
    let resolvePrices: ((prices: Record<string, number>) => void) | undefined;
    handlerPricesMock.mockImplementation(() => new Promise((resolve) => {
      resolvePrices = resolve;
    }));
    vi.stubGlobal('fetch', createFetchMock());
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(0);
    expect(previewCalls()).toHaveLength(1);
    await advanceTimersAndFlush(1);
    expect(handlerPricesMock).toHaveBeenCalledOnce();
    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('300');

    await act(async () => {
      resolvePrices?.({});
    });
  });

  it('logs the first swap-refresh tick after amount debounce in development', async () => {
    localStorage.setItem('w.debugScopes', 'swap-refresh');
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    debug.mockClear();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);

    expect(debug).toHaveBeenCalledWith(
      '[w-debug:swap-refresh]',
      'tick:start',
      expect.objectContaining({
        chainId: 56,
        hasActiveAmount: true,
      }),
    );
    expect(debug).toHaveBeenCalledWith(
      '[w-debug:swap-refresh]',
      'tick:end',
      expect.objectContaining({
        chainId: 56,
        results: expect.arrayContaining(['fulfilled']),
      }),
    );
  });

  it('does not rerun Handler tax when the same quote key refreshes', async () => {
    saveCustomToken(taxedToken);
    storeTokenSelection(56, bnb, taxedToken, localStorage);
    const fetcher = createFetchMock([bnb, taxedToken]);
    const idleCallbacks: IdleRequestCallback[] = [];
    const requestIdleCallback = vi.fn((callback: IdleRequestCallback) => {
      idleCallbacks.push(callback);
      return idleCallbacks.length;
    });
    vi.stubGlobal('requestIdleCallback', requestIdleCallback);
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    vi.stubGlobal('fetch', fetcher);

    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await drainIdleCallbacks(idleCallbacks);

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(250);
    await advanceTimersAndFlush(350);

    const initialTaxSimulationCount = handlerTaxMock.simulateBatch.mock.calls.length;
    expect(initialTaxSimulationCount).toBeGreaterThan(0);

    await advanceTimersAndFlush(1600);

    expect(handlerTaxMock.simulateBatch).toHaveBeenCalledTimes(initialTaxSimulationCount);
  });

  it('prewarms Handler pool type only for non-common selected tokens after browser idle', async () => {
    saveCustomToken(taxedToken);
    storeTokenSelection(56, bnb, taxedToken, localStorage);
    const fetcher = createFetchMock([bnb, taxedToken]);
    const idleCallbacks: IdleRequestCallback[] = [];
    const requestIdleCallback = vi.fn((callback: IdleRequestCallback) => {
      idleCallbacks.push(callback);
      return idleCallbacks.length;
    });
    vi.stubGlobal('requestIdleCallback', requestIdleCallback);
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    vi.stubGlobal('fetch', fetcher);

    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await waitFor(() => expect(requestIdleCallback).toHaveBeenCalled());

    await drainIdleCallbacks(idleCallbacks);

    const selectionCall = vi.mocked(executeAggregateReadPlan).mock.calls.find(([input]) => input.source === 'selection-orchestrator')?.[0];
    const detectItem = selectionCall?.plan.items.find((item) => item.id === 'handler.detectTokenPoolTypes');
    expect(detectItem).toBeTruthy();
    const decoded = decodeFunctionData({
      abi: handlerDetectAbi,
      data: detectItem?.callData as `0x${string}`,
    });
    const decodedAddresses = decoded.args[0] as readonly `0x${string}`[];
    expect(decodedAddresses.map((address) => address.toLowerCase())).toEqual([taxedToken.address.toLowerCase()]);
  });

  it('passes prewarmed buy and sell routes into Handler tax simulation', async () => {
    saveCustomToken(taxedToken);
    storeTokenSelection(56, bnb, taxedToken, localStorage);
    const fetcher = createFetchMock([bnb, taxedToken]);
    const idleCallbacks: IdleRequestCallback[] = [];
    const requestIdleCallback = vi.fn((callback: IdleRequestCallback) => {
      idleCallbacks.push(callback);
      return idleCallbacks.length;
    });
    vi.stubGlobal('requestIdleCallback', requestIdleCallback);
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    vi.stubGlobal('fetch', fetcher);

    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    expect(requestIdleCallback).toHaveBeenCalled();

    await drainIdleCallbacks(idleCallbacks);

    const aggregateSources = vi.mocked(executeAggregateReadPlan).mock.calls.map(([input]) => input.source);
    expect(aggregateSources).toContain('routefi:tax-reverse-hashes');
    expect(aggregateSources).toContain('routefi:tax-reverse-routes');
    expect(aggregateSources).not.toContain('routefi:tax-sell-routes');

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(250);
    await advanceTimersAndFlush(350);

    expect(handlerTaxMock.simulateBatch).toHaveBeenCalledWith(
      expect.objectContaining({
        preparedRoutesByToken: {
          [taxedToken.address.toLowerCase()]: {
            buyQuote: expect.objectContaining({ ok: true }),
            sellQuote: expect.objectContaining({ ok: true }),
          },
        },
      }),
    );
  });

  it('runs Handler tax simulation after RouteFi init before the user enters an amount', async () => {
    saveCustomToken(taxedToken);
    storeTokenSelection(56, bnb, taxedToken, localStorage);
    const fetcher = createFetchMock([bnb, taxedToken]);
    const idleCallbacks: IdleRequestCallback[] = [];
    const requestIdleCallback = vi.fn((callback: IdleRequestCallback) => {
      idleCallbacks.push(callback);
      return idleCallbacks.length;
    });
    vi.stubGlobal('requestIdleCallback', requestIdleCallback);
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    vi.stubGlobal('fetch', fetcher);

    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    expect(requestIdleCallback).toHaveBeenCalled();

    await drainIdleCallbacks(idleCallbacks);
    await advanceTimersAndFlush(1_200);
    await flushEffects();
    await flushDynamicImports();

    expect(handlerTaxMock.simulateBatch).toHaveBeenCalled();
    expect(handlerTaxMock.simulateBatch).toHaveBeenCalledWith(
      expect.objectContaining({
        preparedRoutesByToken: {
          [taxedToken.address.toLowerCase()]: {
            buyQuote: expect.objectContaining({ ok: true }),
            sellQuote: expect.objectContaining({ ok: true }),
          },
        },
      }),
    );

    const initialTaxSimulationCount = handlerTaxMock.simulateBatch.mock.calls.length;
    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(250);
    await advanceTimersAndFlush(350);
    await flushDynamicImports();

    expect(handlerTaxMock.simulateBatch).toHaveBeenCalledTimes(initialTaxSimulationCount);
  });

  it('enables Handler price refresh only after selected pool kinds or confirmed source are available', () => {
    expect(isPricePoolKindsReadyForSwap({
      selectionPoolTypeKey: '',
      selectionPoolKindReadyKey: '',
      hasDisplayQuoteResult: false,
    })).toBe(true);
    expect(isPricePoolKindsReadyForSwap({
      selectionPoolTypeKey: '56:0xnoncommon',
      selectionPoolKindReadyKey: '',
      hasDisplayQuoteResult: false,
    })).toBe(false);
    expect(isPricePoolKindsReadyForSwap({
      selectionPoolTypeKey: '56:0xnoncommon',
      selectionPoolKindReadyKey: '56:0xnoncommon',
      hasDisplayQuoteResult: false,
    })).toBe(true);
    expect(isPricePoolKindsReadyForSwap({
      selectionPoolTypeKey: '56:0xnoncommon',
      selectionPoolKindReadyKey: '',
      hasDisplayQuoteResult: true,
    })).toBe(true);
  });

  it('records a submitted trade without confirming critical risk', async () => {
    const fetcher = createFetchMock();
    const onTradeRecorded = vi.fn();
    const confirm = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    vi.stubGlobal('confirm', confirm);
    render(
      <SwapPage
        chainId={56}
        wallet={wallet}
        onWalletChange={() => undefined}
        connectWallet={vi.fn()}
        onTradeRecorded={onTradeRecorded}
      />,
    );
    await flushEffects();
    await advanceSelectionOrchestratorFallback();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(200);

    fireEvent.click(screen.getByRole('button', { name: '交易' }));
    await flushEffects();

    await waitFor(() => expect(buildRouteFiOnchainFinalQuote).toHaveBeenCalledWith(
      expect.objectContaining({
        chainId: 56,
        inputToken: expect.objectContaining({ symbol: 'BNB' }),
        account: wallet.account,
      }),
    ));
    expect(hasDeprecatedRouteFiApiCall(fetcher)).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(onTradeRecorded).toHaveBeenCalledWith(
        expect.objectContaining({
          chainId: 56,
          wallet: wallet.account,
          tokenInSymbol: 'BNB',
          tokenOutSymbol: 'USDT',
          txHash: '0x3333333333333333333333333333333333333333333333333333333333333333',
          status: 'submitted',
        }),
      ),
    );
    await advanceTimersAndFlush(0);
    await waitFor(() => expect(getTxNotifications()[0]).toMatchObject({
      title: '兑换交易',
      txHash: '0x3333333333333333333333333333333333333333333333333333333333333333',
      status: 'success',
    }));
    const submittedRecord = onTradeRecorded.mock.calls.find(([record]) => record.status === 'submitted')?.[0];
    if (!submittedRecord) throw new Error('submitted history record missing');
    await waitFor(() =>
      expect(onTradeRecorded).toHaveBeenCalledWith(
        expect.objectContaining({
          id: submittedRecord.id,
          txHash: submittedRecord.txHash,
          status: 'success',
        }),
      ),
    );
  });

  it('refreshes balances and clears inputs after a submitted swap transaction', async () => {
    let resolveReceipt: (() => void) | undefined;
    vi.mocked(waitForSubmittedTxReceipt).mockImplementation(
      () => new Promise<{ status: 'success' }>((resolve) => {
        resolveReceipt = () => resolve({ status: 'success' });
      }),
    );
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await flushEffects();
    await advanceTimersAndFlush(0);
    await advanceSwapRefreshTick();
    const initialPostTxRefreshCount = vi.mocked(executeAggregateReadPlan).mock.calls
      .filter(([input]) => input.source === 'post-tx-refresh').length;

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(200);

    fireEvent.click(screen.getByRole('button', { name: '交易' }));
    await flushEffects();
    await flushEffects();
    await advanceTimersAndFlush(0);

    expect(submitSwapTx).toHaveBeenCalledOnce();
    await flushEffects();
    await advanceTimersAndFlush(1_500);
    expect(vi.mocked(executeAggregateReadPlan).mock.calls
      .filter(([input]) => input.source === 'post-tx-refresh').length).toBeGreaterThanOrEqual(initialPostTxRefreshCount + 1);
    expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('');
    expect(waitForSubmittedTxReceipt).toHaveBeenCalledWith(
      wallet,
      '0x3333333333333333333333333333333333333333333333333333333333333333',
    );

    resolveReceipt?.();
    await flushEffects();
    await flushDynamicImports();
    await flushEffects();
    await advanceTimersAndFlush(1_500);
    expect(vi.mocked(executeAggregateReadPlan).mock.calls
      .filter(([input]) => input.source === 'post-tx-refresh').length).toBeGreaterThanOrEqual(initialPostTxRefreshCount + 2);
    expect(tokenBalancePrefetchRuntimeMock.prefetch).toHaveBeenCalledWith(expect.objectContaining({
      owner: wallet.account,
      force: true,
      tokens: expect.arrayContaining([
        expect.objectContaining({ address: bnb.address }),
        expect.objectContaining({ address: usdt.address }),
      ]),
    }));
  });

  it('prefetches EVM token-list balances after first-screen idle without opening the selector', async () => {
    vi.stubGlobal('fetch', createFetchMock());
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    expect(tokenBalancePrefetchRuntimeMock.prefetch).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: '选择支付代币' })).toBeNull();

    await advanceTimersAndFlush(1_200);
    expect(tokenBalancePrefetchRuntimeMock.prefetch).not.toHaveBeenCalled();
    await advanceTimersAndFlush(2_400);

    expect(tokenBalancePrefetchRuntimeMock.prefetch).toHaveBeenCalledWith(expect.objectContaining({
      owner: wallet.account,
      tokens: expect.any(Array),
    }));
    expect(screen.queryByRole('dialog', { name: '选择支付代币' })).toBeNull();
  });

  it('does not repeat balance dirty reads on swap refresh ticks for the same selection', async () => {
    const fetcher = createFetchMock();
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await advanceTimersAndFlush(0);

    const selectionCalls = () => vi.mocked(executeAggregateReadPlan).mock.calls
      .filter(([input]) => input.source === 'selection-orchestrator');
    expect(selectionCalls()).toHaveLength(0);

    await advanceTimersAndFlush(1_500);

    expect(selectionCalls()).toHaveLength(1);

    await advanceTimersAndFlush(2_400);

    expect(selectionCalls()).toHaveLength(1);
  });

  it('submits native wrapper quotes without building a RouteFi final quote', async () => {
    const nativeFinalQuote: FinalQuote = {
      finalQuoteId: 'native-wrap-1',
      needApprove: false,
      swapTx: {
        to: wbnb.address,
        data: '0xd0e30db0',
        value: '1000000000000000000',
      },
    };
    mockNativeWrapFinalQuote(nativeFinalQuote);
    vi.mocked(requestQuoteFromRegistry).mockImplementation(async (_registry, context, options) =>
      mockNativeWrapQuoteResult(context, options.requestKey),
    );
    const fetcher = createFetchMock([bnb, wbnb, usdt]);
    const onTradeRecorded = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    storeTokenSelection(56, bnb, wbnb);

    render(
      <SwapPage
        chainId={56}
        wallet={wallet}
        onWalletChange={() => undefined}
        connectWallet={vi.fn()}
        onTradeRecorded={onTradeRecorded}
      />,
    );
    await flushEffects();
    await advanceSelectionOrchestratorFallback();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(200);
    await advanceSwapRefreshTick();
    expect(requestQuoteFromRegistry).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        inputToken: expect.objectContaining({ symbol: 'BNB' }),
        outputToken: expect.objectContaining({ symbol: 'WBNB' }),
      }),
      expect.anything(),
    );

    expect(screen.queryByText('滑点')).toBeNull();
    const submitButton = screen.getByRole('button', { name: '兑换' }) as HTMLButtonElement;
    expect(submitButton.disabled).toBe(false);
    await act(async () => {
      fireEvent.click(submitButton);
    });
    await vi.dynamicImportSettled();
    await flushEffects();

    expect(buildNativeWrapFinalQuote).toHaveBeenCalledWith(
      expect.objectContaining({
        chainId: 56,
        inputToken: expect.objectContaining({ symbol: 'BNB' }),
        outputToken: expect.objectContaining({ symbol: 'WBNB' }),
        inputAmount: '1000000000000000000',
        account: wallet.account,
      }),
    );
    expect(buildRouteFiOnchainFinalQuote).not.toHaveBeenCalled();
    await vi.dynamicImportSettled();
    await flushEffects();
    expect(submitSwapTx).toHaveBeenCalledWith(wallet, nativeFinalQuote, expect.anything());
    expect(getTxNotifications()[0]).toMatchObject({ title: '交易', status: 'success' });
    expect(onTradeRecorded).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'wrap',
        title: '交易',
        routeLabel: '包装',
        tokenInSymbol: 'BNB',
        tokenOutSymbol: 'WBNB',
      }),
    );
    expect(hasDeprecatedRouteFiApiCall(fetcher)).toBe(false);
  });

  it('keeps atomic approve plus swap available when insufficient allowance skips account simulation', async () => {
    vi.mocked(loadAtomicBatchSupport).mockResolvedValue(true);
    const spender = primeWbnbAllowance();
    const approvalFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_1',
      needApprove: true,
      approval: approvalMetadata(wbnb, spender),
      approveTx: {
        to: '0x2222222222222222222222222222222222222222',
        data: '0x1234',
      },
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
      },
    };
    mockRouteFiFinalQuote(approvalFinalQuote);
    storeTokenSelection(56, wbnb, usdt);
    const fetcher = createFetchMock([bnb, wbnb, usdt]);
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    const gasSavingSwitch = await screen.findByRole('switch', { name: '节省 Gas' });
    await waitFor(() => expect((gasSavingSwitch as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(gasSavingSwitch);
    fireEvent.click(await screen.findByRole('button', { name: '快速 (1)' }));
    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }));

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(200);

    expect(screen.queryByRole('button', { name: '授权 WBNB' })).toBeNull();
    expect(document.querySelector('.swap-separated-actions')).toBeNull();
    expect((screen.getByRole('button', { name: '交易' }) as HTMLButtonElement).disabled).toBe(false);
    expect(routeFiSubmitMocks.submitAtomicBatch).not.toHaveBeenCalled();
    expect(routeFiSubmitMocks.prepareTransaction).not.toHaveBeenCalled();
    expect(submitApproveTx).not.toHaveBeenCalled();
    expect(submitSwapTx).not.toHaveBeenCalled();
    expect(submitBatchedFinalQuote).not.toHaveBeenCalled();
  });

  it('splits approve and swap when gas saving setting is off even if wallet supports atomic batch', async () => {
    vi.mocked(loadAtomicBatchSupport).mockResolvedValue(true);
    const spender = primeWbnbAllowance();
    const approvalFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_1',
      needApprove: true,
      approval: approvalMetadata(wbnb, spender),
      approveTx: {
        to: '0x2222222222222222222222222222222222222222',
        data: '0x1234',
      },
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
      },
    };
    mockRouteFiFinalQuote(approvalFinalQuote);
    storeTokenSelection(56, wbnb, usdt);
    const fetcher = createFetchMock([bnb, wbnb, usdt]);
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(200);

    await advanceSwapRefreshTick();
    await waitFor(() => expect(screen.getByText('授权 WBNB')).toBeTruthy());
    expect(submitBatchedFinalQuote).not.toHaveBeenCalled();
  });

  it('shows the approve button proactively when gas saving is off and approval is required', async () => {
    vi.mocked(loadAtomicBatchSupport).mockResolvedValue(true);
    const spender = primeWbnbAllowance();
    const approvalFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_1',
      needApprove: true,
      approval: approvalMetadata(wbnb, spender),
      approveTx: {
        to: '0x2222222222222222222222222222222222222222',
        data: '0x1234',
      },
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
      },
    };
    mockRouteFiFinalQuote(approvalFinalQuote);
    storeTokenSelection(56, wbnb, usdt);
    const fetcher = createFetchMock([bnb, wbnb, usdt]);
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);

    await advanceSwapRefreshTick();
    await waitFor(() => expect(buildRouteFiOnchainFinalQuote).toHaveBeenCalledOnce());
    expect(buildRouteFiOnchainFinalQuote).toHaveBeenLastCalledWith(expect.objectContaining({ baseSlippageBps: 100 }));
    expect(screen.getByText('授权 WBNB')).toBeTruthy();
    expect(submitBatchedFinalQuote).not.toHaveBeenCalled();
    expect(submitSwapTx).not.toHaveBeenCalled();
  });

  it('keeps RouteFi quote and Handler price polling active while waiting for approval', async () => {
    const spender = primeWbnbAllowance();
    const approvalFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_polling_approval',
      needApprove: true,
      approval: approvalMetadata(wbnb, spender),
      approveTx: {
        to: '0x2222222222222222222222222222222222222222',
        data: '0x1234',
      },
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
      },
    };
    mockRouteFiFinalQuote(approvalFinalQuote);
    storeTokenSelection(56, wbnb, usdt);
    vi.stubGlobal('fetch', createFetchMock([bnb, wbnb, usdt]));
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceSwapRefreshTick();
    await waitFor(() => expect(screen.getByText('授权 WBNB')).toBeTruthy());
    const quoteCallsBeforePolling = previewCalls().length;
    const priceCallsBeforePolling = handlerPricesMock.mock.calls.length;

    await advanceSwapRefreshTick();

    expect(previewCalls().length).toBeGreaterThan(quoteCallsBeforePolling);
    expect(handlerPricesMock.mock.calls.length).toBeGreaterThan(priceCallsBeforePolling);
  });

  it('does not repeat the proactive allowance precheck on swap refresh ticks for the same quote key', async () => {
    const fetcher = createFetchMock([bnb, usdt]);
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(200);

    await advanceSwapRefreshTick();
    await waitFor(() => expect(buildRouteFiOnchainFinalQuote).toHaveBeenCalledTimes(2));
    await advanceTimersAndFlush(2_400);

    expect(buildRouteFiOnchainFinalQuote).toHaveBeenCalledTimes(2);
  });

  it('preloads the Unified fixed-spender allowance before a non-common token pool is classified', async () => {
    vi.spyOn(unifiedChainEngine, 'isUnifiedSwapRuntime').mockReturnValue(true);
    saveCustomToken(tokenA);
    storeTokenSelection(56, tokenA, usdt);
    vi.stubGlobal('fetch', createFetchMock([tokenA, usdt]));

    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await flushDynamicImports();

    expect(allowancePreloadRuntimeMock.preload).toHaveBeenCalledWith({
      chainId: 56,
      owner: wallet.account,
      token: tokenA.address,
      quoteSide: 'exactIn',
      unifiedMode: 'standard',
    });
    expect(handlerPoolTypesMock.detect).not.toHaveBeenCalled();
  });

  it('feeds a successful account simulation into auto slippage without changing the seed quote key', async () => {
    accountOutputSimulationMock.simulate.mockImplementation(async (request: AccountAwareOutputRequest) => {
      const raw = request.quote.raw as {
        config: { contracts: { swapExecutor: `0x${string}` } };
        params: { tokenIn: `0x${string}`; tokenOut: `0x${string}`; amountIn: bigint; feeMode: number };
        quote: { route: { routeHash: `0x${string}` } };
      };
      return {
        status: 'ready' as const,
        snapshot: {
          schemaVersion: 1 as const,
          identity: request.identity,
          chainId: request.chainId,
          account: request.account,
          swapExecutor: raw.config.contracts.swapExecutor,
          tokenIn: raw.params.tokenIn,
          tokenOut: raw.params.tokenOut,
          amountIn: raw.params.amountIn.toString(),
          feeMode: raw.params.feeMode,
          routeHash: raw.quote.route.routeHash,
          recipient: request.recipient,
          seedQuoteKey: request.quote.requestKey,
          feeConfigVersion: getChain(request.chainId).feeConfigVersion,
          allowanceContextKey: request.allowanceContextKey,
          allowanceRevision: request.allowanceRevision,
          quotedAmountOut: request.quotedAmountOut.toString(),
          simulatedAmountOut: (request.quotedAmountOut * 85n / 100n).toString(),
          dynamicDeductionBps: 1_500,
          marketBufferBps: 100,
          accountAutoSlippageBps: 1_600,
          createdAt: Date.now(),
          expiresAt: Date.now() + 15_000,
        },
      };
    });
    vi.stubGlobal('fetch', createFetchMock([bnb, usdt]));
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(200);
    await advanceSwapRefreshTick();

    await waitFor(() => expect(buildRouteFiOnchainFinalQuote).toHaveBeenCalledWith(
      expect.objectContaining({ baseSlippageBps: 1_600 }),
    ));
    expect(accountOutputSimulationMock.simulate).toHaveBeenCalledOnce();
    expect(previewCalls().every(([, context]) => context.slippageBps === 100)).toBe(true);
    expect(screen.queryByText('正在模拟实际到账')).toBeNull();
    expect(screen.queryByText('自动滑点来源')).toBeNull();
    expect(screen.queryByText('账户动态扣除')).toBeNull();
  });

  it('keeps cached allowance readiness while the amount-specific quote is changing', async () => {
    vi.stubGlobal('fetch', createFetchMock([bnb, usdt]));
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(200);
    await advanceSwapRefreshTick();
    await waitFor(() => expect(screen.getByRole('button', { name: '交易' })).toBeTruthy());

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '2' } });
    await flushEffects();

    expect(screen.queryByRole('button', { name: '正在检查授权额度' })).toBeNull();
  });

  it('rebuilds the final quote on submit after a no-approval proactive precheck', async () => {
    const stalePrecheckFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_stale_precheck',
      needApprove: false,
      swapTx: {
        to: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        data: '0xaaaa',
      },
    };
    const freshSubmitFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_fresh_submit',
      needApprove: false,
      swapTx: {
        to: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        data: '0xbbbb',
      },
    };
    vi.mocked(buildRouteFiOnchainFinalQuote)
      .mockResolvedValueOnce(stalePrecheckFinalQuote)
      .mockResolvedValueOnce(stalePrecheckFinalQuote)
      .mockResolvedValueOnce(freshSubmitFinalQuote);
    const fetcher = createFetchMock([bnb, usdt]);
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(200);

    await advanceSwapRefreshTick();
    await waitFor(() => expect(buildRouteFiOnchainFinalQuote).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole('button', { name: '交易' }));
    await flushEffects();

    await waitFor(() => expect(submitSwapTx).toHaveBeenCalledWith(
      wallet,
      {
        ...freshSubmitFinalQuote,
        swapTx: { ...freshSubmitFinalQuote.swapTx, gas: '240000', gasPrice: '5000000000' },
      },
    ));
    expect(buildRouteFiOnchainFinalQuote).toHaveBeenCalledTimes(3);
  });

  it('shows the approve button proactively for internal quotes when gas saving is off', async () => {
    const approvalFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_internal_approval',
      needApprove: true,
      approval: approvalMetadata(taxedToken, '0x3333333333333333333333333333333333333333'),
      approveTx: {
        to: '0x2222222222222222222222222222222222222222',
        data: '0x1234',
      },
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
      },
    };
    mockInternalFinalQuote(approvalFinalQuote);
    vi.mocked(requestQuoteFromRegistry).mockImplementation(async (_registry, context, options) => ({
      ...mockQuoteResult(context, options.requestKey),
      sourceId: 'fourmeme',
      routeLabel: 'FourMeme',
      internalDetails: {
        kind: 'fourmeme',
        progressRate: 30,
        status: 0,
      },
    }));
    saveCustomToken(taxedToken);
    storeTokenSelection(56, taxedToken, usdt);
    handlerPoolTypesMock.detect.mockResolvedValue({
      [taxedToken.address.toLowerCase()]: 'fourmeme',
    });
    const fetcher = createFetchMock([bnb, usdt, taxedToken]);
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await advanceSelectionOrchestratorFallback();
    vi.mocked(buildRouteFiOnchainFinalQuote).mockClear();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(0);

    expect(buildInternalFinalQuote).toHaveBeenCalled();
    expect(screen.getByText('授权 TAX')).toBeTruthy();
    expect(buildRouteFiOnchainFinalQuote).not.toHaveBeenCalled();
  });

  it('keeps an internal approval labeled as pending while its receipt is still on-chain', async () => {
    const internalSpender = getFourMemeContracts(56)?.contract;
    if (!internalSpender) throw new Error('BSC FourMeme contract must be configured for this test');
    const approvalFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_internal_approval_pending',
      needApprove: true,
      approval: approvalMetadata(taxedToken, internalSpender),
      approveTx: {
        to: taxedToken.address,
        data: '0x1234',
      },
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
      },
    };
    mockInternalFinalQuote(approvalFinalQuote);
    vi.mocked(requestQuoteFromRegistry).mockImplementation(async (_registry, context, options) => ({
      ...mockQuoteResult(context, options.requestKey),
      sourceId: 'fourmeme',
      routeLabel: 'FourMeme',
      raw: {
        kind: 'fourmeme',
        contracts: { contract: internalSpender },
      },
      internalDetails: {
        kind: 'fourmeme',
        progressRate: 30,
        status: 0,
      },
    }));
    let resolveReceipt: ((receipt: { status: 'success' }) => void) | undefined;
    vi.mocked(waitForSubmittedTxReceipt).mockImplementationOnce(
      () => new Promise((resolve) => {
        resolveReceipt = resolve;
      }),
    );
    saveCustomToken(taxedToken);
    storeTokenSelection(56, taxedToken, usdt);
    handlerPoolTypesMock.detect.mockResolvedValue({
      [taxedToken.address.toLowerCase()]: 'fourmeme',
    });
    vi.stubGlobal('fetch', createFetchMock([bnb, usdt, taxedToken]));
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await advanceSelectionOrchestratorFallback();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(0);
    fireEvent.click(screen.getByRole('button', { name: '授权 TAX' }));
    await flushDynamicImports();
    await flushEffects();

    await waitFor(() => expect(waitForSubmittedTxReceipt).toHaveBeenCalledOnce());
    expect(screen.getByRole('button', { name: '授权已提交，等待确认' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '检查授权中' })).toBeNull();

    await act(async () => {
      resolveReceipt?.({ status: 'success' });
    });
    await flushEffects();
  });

  it('restores the internal approval action when the wallet cancels before broadcasting', async () => {
    const internalSpender = getFourMemeContracts(56)?.contract;
    if (!internalSpender) throw new Error('BSC FourMeme contract must be configured for this test');
    const approvalFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_internal_approval_cancelled',
      needApprove: true,
      approval: approvalMetadata(taxedToken, internalSpender),
      approveTx: {
        to: taxedToken.address,
        data: '0x1234',
      },
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
      },
    };
    mockInternalFinalQuote(approvalFinalQuote);
    vi.mocked(requestQuoteFromRegistry).mockImplementation(async (_registry, context, options) => ({
      ...mockQuoteResult(context, options.requestKey),
      sourceId: 'fourmeme',
      routeLabel: 'FourMeme',
      raw: {
        kind: 'fourmeme',
        contracts: { contract: internalSpender },
      },
      internalDetails: {
        kind: 'fourmeme',
        progressRate: 30,
        status: 0,
      },
    }));
    vi.mocked(submitApproveTx).mockRejectedValueOnce({
      code: -32603,
      message: 'Internal JSON-RPC error.',
      data: {
        originalError: {
          code: 4001,
          message: 'Request cancelled by user',
        },
      },
    });
    saveCustomToken(taxedToken);
    storeTokenSelection(56, taxedToken, usdt);
    handlerPoolTypesMock.detect.mockResolvedValue({
      [taxedToken.address.toLowerCase()]: 'fourmeme',
    });
    vi.stubGlobal('fetch', createFetchMock([bnb, usdt, taxedToken]));
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await advanceSelectionOrchestratorFallback();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(0);
    fireEvent.click(screen.getByRole('button', { name: '授权 TAX' }));
    await flushDynamicImports();
    await flushEffects();
    await advanceTimersAndFlush(0);
    expect(submitApproveTx).toHaveBeenCalledOnce();
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(0);

    const approvalButton = screen.getByRole('button', { name: '授权 TAX' }) as HTMLButtonElement;
    expect(approvalButton.disabled).toBe(false);
    expect(screen.queryByRole('button', { name: '授权已提交，等待确认' })).toBeNull();
  });

  it('submits an internal trade after a cancelled precise approval is disabled', async () => {
    const internalSpender = getFourMemeContracts(56)?.contract;
    if (!internalSpender) throw new Error('BSC FourMeme contract must be configured for this test');
    const exactApproval = approvalMetadata(taxedToken, internalSpender);
    exactApproval.mode = 'exact';
    exactApproval.decision.plan.reason = 'exceeds-precision-range';
    exactApproval.decision.plan.currentAllowance = 2n;
    const exactFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_internal_precise_cancelled',
      needApprove: true,
      approval: exactApproval,
      approveTx: {
        to: taxedToken.address,
        data: '0x1234',
      },
      swapTx: {
        to: internalSpender,
        data: '0x5678',
      },
    };
    const unlimitedApproval = approvalMetadata(taxedToken, internalSpender, []);
    unlimitedApproval.decision.plan.currentAllowance = 2n;
    const unlimitedFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_internal_unlimited_satisfied',
      needApprove: false,
      approval: unlimitedApproval,
      swapTx: {
        to: internalSpender,
        data: '0x5678',
      },
    };
    vi.mocked(buildInternalFinalQuote).mockImplementation(async (options) => (
      options.approvalMode === 'exact' ? exactFinalQuote : unlimitedFinalQuote
    ));
    vi.mocked(requestQuoteFromRegistry).mockImplementation(async (_registry, context, options) => ({
      ...mockQuoteResult(context, options.requestKey),
      sourceId: 'fourmeme',
      routeLabel: 'FourMeme',
      raw: {
        kind: 'fourmeme',
        contracts: { contract: internalSpender },
      },
      internalDetails: {
        kind: 'fourmeme',
        progressRate: 30,
        status: 0,
      },
    }));
    vi.mocked(submitApproveTx).mockRejectedValueOnce({
      code: 4001,
      message: 'User rejected the request.',
    });
    saveCustomToken(taxedToken);
    storeTokenSelection(56, taxedToken, usdt);
    handlerPoolTypesMock.detect.mockResolvedValue({
      [taxedToken.address.toLowerCase()]: 'fourmeme',
    });
    vi.stubGlobal('fetch', createFetchMock([bnb, usdt, taxedToken]));
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await advanceSelectionOrchestratorFallback();

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    const preciseApprovalSwitch = await screen.findByRole('switch', { name: '精准授权' });
    fireEvent.click(preciseApprovalSwitch);
    expect(preciseApprovalSwitch.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }));

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(0);
    expect(buildInternalFinalQuote).toHaveBeenCalledWith(expect.objectContaining({ approvalMode: 'exact' }));
    window.dispatchEvent(new Event('blur'));
    fireEvent.click(screen.getByRole('button', { name: /授权 TAX/ }));
    await flushDynamicImports();
    await flushEffects();
    await advanceTimersAndFlush(0);
    expect(submitApproveTx).toHaveBeenCalledOnce();
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(0);
    expect((screen.getByRole('button', { name: /授权 TAX/ }) as HTMLButtonElement).disabled).toBe(false);
    window.dispatchEvent(new Event('focus'));
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    fireEvent.click(screen.getByRole('switch', { name: '精准授权' }));
    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }));
    await flushEffects();
    await advanceTimersAndFlush(0);

    expect((screen.getByLabelText('支付') as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText('接收') as HTMLInputElement).value).toBe('');
    expect(screen.getByRole('button', { name: '输入金额' })).toBeTruthy();
    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(0);

    const tradeButton = screen.getByRole('button', { name: /交易/ }) as HTMLButtonElement;
    expect(tradeButton.disabled).toBe(false);
    fireEvent.click(tradeButton);
    await flushDynamicImports();
    await flushEffects();
    await advanceTimersAndFlush(15_100);

    expect(screen.queryByText('交易准备超时，请重试。')).toBeNull();
    expect(buildInternalFinalQuote).toHaveBeenCalledWith(expect.objectContaining({ approvalMode: 'unlimited' }));
    expect(submitApproveTx).toHaveBeenCalledOnce();
    expect(submitSwapTx).toHaveBeenCalledOnce();
  });

  it('restores the internal trade action when the wallet cancels before broadcasting', async () => {
    const internalSpender = getFourMemeContracts(56)?.contract;
    if (!internalSpender) throw new Error('BSC FourMeme contract must be configured for this test');
    mockInternalFinalQuote(defaultFinalQuote);
    vi.mocked(requestQuoteFromRegistry).mockImplementation(async (_registry, context, options) => ({
      ...mockQuoteResult(context, options.requestKey),
      sourceId: 'fourmeme',
      routeLabel: 'FourMeme',
      raw: {
        kind: 'fourmeme',
        contracts: { contract: internalSpender },
      },
      internalDetails: {
        kind: 'fourmeme',
        progressRate: 30,
        status: 0,
      },
    }));
    vi.mocked(executeAggregateReadPlan).mockImplementation(async (input) => {
      const result = await mockAggregateReadPlan(input);
      for (const [id, item] of Object.entries(result.items)) {
        if (!id.startsWith('allowance.')) continue;
        item.value = 10n ** 30n;
        result.values[id] = 10n ** 30n;
      }
      return result;
    });
    vi.mocked(submitSwapTx).mockRejectedValueOnce({
      code: -32603,
      message: 'Internal JSON-RPC error.',
      data: {
        originalError: {
          code: 4001,
          message: 'Request cancelled by user',
        },
      },
    });
    saveCustomToken(taxedToken);
    storeTokenSelection(56, usdt, taxedToken);
    handlerPoolTypesMock.detect.mockResolvedValue({
      [taxedToken.address.toLowerCase()]: 'fourmeme',
    });
    vi.stubGlobal('fetch', createFetchMock([bnb, usdt, taxedToken]));
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await advanceSelectionOrchestratorFallback();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(0);
    fireEvent.click(screen.getByRole('button', { name: '交易' }));
    await flushDynamicImports();
    await flushEffects();
    await advanceTimersAndFlush(0);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(1_500);
    await advanceTimersAndFlush(0);

    expect(submitSwapTx).toHaveBeenCalledOnce();
    const tradeButton = screen.getByRole('button', { name: '交易' }) as HTMLButtonElement;
    expect(tradeButton.disabled).toBe(false);
    expect(screen.queryByRole('button', { name: '交易提交中' })).toBeNull();
  });

  it('keeps the internal token and raised token on opposite sides during rapid switches', async () => {
    saveCustomToken(taxedToken);
    storeTokenSelection(56, taxedToken, usdt);
    handlerPoolTypesMock.detect.mockResolvedValue({
      [taxedToken.address.toLowerCase()]: 'fourmeme',
    });
    vi.stubGlobal('fetch', createFetchMock([bnb, usdt, taxedToken]));
    const { container } = render(
      <SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />,
    );
    await flushEffects();
    await advanceSelectionOrchestratorFallback();

    expect(container.querySelector('[data-swap-mode]')?.getAttribute('data-swap-mode')).toBe('fourmeme');
    const switchButton = screen.getByRole('button', { name: '切换代币' });
    for (let index = 0; index < 6; index += 1) {
      fireEvent.click(switchButton);
      await flushEffects();
      await flushDynamicImports();
      await flushEffects();
      const symbols = Array.from(container.querySelectorAll('.token-button-symbol'))
        .map((element) => element.textContent);
      expect(symbols).toEqual(index % 2 === 0 ? ['USDT', 'TAX'] : ['TAX', 'USDT']);
    }
  });

  it('disables the recipient address setting while an internal pool is active', async () => {
    storeExpertModeEnabled(true);
    saveCustomToken(taxedToken);
    storeTokenSelection(56, taxedToken, usdt);
    handlerPoolTypesMock.detect.mockResolvedValue({
      [taxedToken.address.toLowerCase()]: 'fourmeme',
    });
    vi.stubGlobal('fetch', createFetchMock([bnb, usdt, taxedToken]));
    const { container } = render(
      <SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />,
    );
    await flushEffects();
    await advanceSelectionOrchestratorFallback();

    expect(container.querySelector('[data-swap-mode]')?.getAttribute('data-swap-mode')).toBe('fourmeme');
    fireEvent.click(screen.getByRole('button', { name: '设置' }));

    const expertModeSwitch = await screen.findByRole('switch', { name: '接收地址' });
    expect((expertModeSwitch as HTMLButtonElement).disabled).toBe(true);
    expect(expertModeSwitch.getAttribute('aria-checked')).toBe('false');
  });

  it('shows independent approval and trade actions when atomic batching is disabled', async () => {
    const routeFiConfig = getRouteFiOnchainConfig(56);
    if (!routeFiConfig.enabled) throw new Error('BSC RouteFi config must be enabled for this test');
    const routeFiSpender = routeFiConfig.contracts.swapExecutor;
    const approvalFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_1',
      needApprove: true,
      approval: approvalMetadata(wbnb, routeFiSpender),
      approveTx: {
        to: '0x2222222222222222222222222222222222222222',
        data: '0x1234',
      },
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
      },
    };
    vi.mocked(buildRouteFiOnchainFinalQuote).mockResolvedValue(approvalFinalQuote);
    writeSwapAllowanceSnapshot({
      chainId: 56,
      account: wallet.account,
      token: wbnb.address,
      spender: routeFiSpender,
      allowance: 0n,
    });
    storeTokenSelection(56, wbnb, usdt);
    const fetcher = createFetchMock([bnb, wbnb, usdt]);
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    fireEvent.click(await screen.findByRole('button', { name: '快速 (1)' }));
    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }));

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceTimersAndFlush(200);

    await advanceSwapRefreshTick();
    expect(screen.getByRole('button', { name: '请先授权' })).toBeTruthy();
    expect(submitApproveTx).not.toHaveBeenCalled();

    expect(document.querySelector('.swap-separated-actions')).toBeTruthy();
    expect(submitApproveTx).not.toHaveBeenCalled();
    expect(submitSwapTx).not.toHaveBeenCalled();
  });

  it('does not turn a stale approve result into a ready swap after the quote context changes', async () => {
    const spender = primeWbnbAllowance();
    const approvalFinalQuote: FinalQuote = {
      finalQuoteId: 'fq_stale_approve',
      needApprove: true,
      approval: approvalMetadata(wbnb, spender),
      approveTx: {
        to: '0x2222222222222222222222222222222222222222',
        data: '0x1234',
      },
      swapTx: {
        to: '0x3333333333333333333333333333333333333333',
        data: '0x5678',
      },
    };
    mockRouteFiFinalQuote(approvalFinalQuote);
    let resolveApprove: ((hash: `0x${string}`) => void) | undefined;
    vi.mocked(submitApproveTx).mockImplementation(
      () => new Promise<`0x${string}`>((resolve) => {
        resolveApprove = resolve;
      }),
    );
    storeTokenSelection(56, wbnb, usdt);
    const fetcher = createFetchMock([bnb, wbnb, usdt]);
    vi.stubGlobal('fetch', fetcher);
    render(<SwapPage chainId={56} wallet={wallet} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();

    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '1' } });
    await advanceTimersAndFlush(200);
    await advanceSwapRefreshTick();
    await waitFor(() => expect(screen.getByText('授权 WBNB')).toBeTruthy());

    fireEvent.click(screen.getByText('授权 WBNB'));
    await flushEffects();
    fireEvent.input(screen.getByLabelText('支付'), { target: { value: '2' } });
    await flushEffects();

    await act(async () => {
      resolveApprove?.('0x1111111111111111111111111111111111111111111111111111111111111111');
    });
    await flushEffects();

    expect(screen.queryByText('确认交易')).toBeNull();
    expect(submitSwapTx).not.toHaveBeenCalled();
  });

  it('opens chart dialog and trade history from swap panel actions', async () => {
    const fetcher = createFetchMock();
    const onOpenHistory = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    render(
      <SwapPage
        chainId={56}
        onWalletChange={() => undefined}
        connectWallet={vi.fn()}
        onOpenHistory={onOpenHistory}
      />,
    );
    await flushEffects();

    expect(screen.queryByText('即时交易代币')).toBeNull();
    expect(fetcher.mock.calls.some(([input]) => String(input).includes('/ohlcv/'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: '打开K线图' }));
    const chartDialog = await screen.findByRole('dialog', { name: 'K线' });
    expect(within(chartDialog).getByText('USDT')).toBeTruthy();
    expect(within(chartDialog).getByText('USD')).toBeTruthy();
    expect(within(chartDialog).queryByRole('button', { name: '切换图表代币' })).toBeNull();
    await waitFor(() =>
      expect(within(chartDialog).getByText('暂未找到该代币的K线数据')).toBeTruthy(),
    );

    fireEvent.click(screen.getByRole('button', { name: '历史记录' }));
    expect(onOpenHistory).toHaveBeenCalledOnce();
  });

  it('loads BSC rankings and keeps the upper common token for quick purchase without submitting', async () => {
    const tokenListRuntime = await import('../../src/ecosystems/evm/features/swap/page/swap-token-list-runtime');
    const refreshTokenList = vi.spyOn(tokenListRuntime, 'refreshIfChanged').mockResolvedValue(initialTokenList(56));
    const rankedUsd1: ActiveStaticTokenRankingItem = {
      address: '0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d',
      logoUrl: '/usd1.png',
      symbol: 'USD1',
      status: 'launched',
      description: 'USD1 ranking entry',
      visible: true,
    };
    tokenRankingRuntimeMock.load.mockResolvedValue([rankedUsd1]);
    storeTokenSelection(56, usdt, usdc);
    vi.stubGlobal('fetch', createFetchMock());
    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    expect(tokenRankingRuntimeMock.load).not.toHaveBeenCalled();
    await advanceTimersAndFlush(1_200);
    await advanceTimersAndFlush(1_600);
    await advanceTimersAndFlush(300);

    await waitFor(() => expect(tokenRankingRuntimeMock.load).toHaveBeenCalledWith(expect.objectContaining({ chainId: 56 })));
    expect(refreshTokenList).toHaveBeenCalledWith(56, expect.any(Array), expect.any(AbortSignal));
    tokenRankingRuntimeMock.load.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /刷新Musk节目单|Refresh Musk lineup/ }));
    await waitFor(() => expect(tokenRankingRuntimeMock.load).toHaveBeenCalledWith(expect.objectContaining({
      chainId: 56,
      refreshPayload: true,
    })));
    fireEvent.click(await screen.findByRole('button', { name: /Buy USD1 now|立即购买 USD1/ }));

    expect(screen.getByRole('button', { name: 'USDT' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'USD1' })).toBeTruthy();
    expect((screen.getByLabelText(/支付|Pay/) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/接收|Receive/) as HTMLInputElement).value).toBe('');
    expect(submitSwapTx).not.toHaveBeenCalled();
    await flushDynamicImports();
    await flushEffects();
  });

  it('restores the last selected tokens after token list loading', async () => {
    const tokenListRuntime = await import('../../src/ecosystems/evm/features/swap/page/swap-token-list-runtime');
    let resolveTokenList: ((tokens: Token[]) => void) | undefined;
    vi.spyOn(tokenListRuntime, 'loadSwapTokenList').mockImplementation(() => new Promise((resolve) => {
      resolveTokenList = resolve;
    }));
    vi.stubGlobal('fetch', createFetchMock());
    storeTokenSelection(56, tokenA, usdt);

    render(<SwapPage chainId={56} onWalletChange={() => undefined} connectWallet={vi.fn()} />);
    await flushEffects();
    await flushDynamicImports();
    expect(resolveTokenList).toBeTypeOf('function');
    expect(window.localStorage.getItem('w.swapTokens.v1:56')).toContain(tokenA.address);

    await act(async () => {
      resolveTokenList?.([...initialTokenList(56), tokenA]);
    });
    await flushEffects();
    await flushDynamicImports();

    expect(screen.getByRole('button', { name: /AAA/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'USDT' })).toBeTruthy();
  });
});
