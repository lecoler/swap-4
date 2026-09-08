import { render, waitFor } from '@testing-library/preact';
import { useEffect } from 'preact/hooks';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import type { QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import type { UnifiedV7RawQuote } from '../../src/ecosystems/evm/domains/unified/core/types';
import type { UnifiedDynamicSlippageSnapshot } from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/dynamic-slippage';
import { BSC_UNIFIED_V7_PROFILE } from '../../src/ecosystems/evm/domains/unified/chains/bsc/profile';
import { useTradeProtection } from '../../src/ecosystems/evm/features/swap/modes/use-trade-protection';
import { protection } from '../../src/ecosystems/evm/features/swap/modes/unified/protection';
import type { TradeProtectionInput, TradeProtectionView } from '../../src/ecosystems/evm/features/swap/modes/protection';

const simulationMock = vi.hoisted(() => vi.fn());

vi.mock(
  '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/dynamic-slippage-simulation',
  () => ({ simulateUnifiedDynamicSlippage: simulationMock }),
);

const account = '0x1111111111111111111111111111111111111111' as const;
const tokenOutAddress = '0x2222222222222222222222222222222222222222' as const;
const routeHash = `0x${'a'.repeat(64)}` as const;
const planHash = `0x${'b'.repeat(64)}` as const;

const bnb: Token = {
  chainId: 56,
  address: ZERO_ADDRESS,
  symbol: 'BNB',
  decimals: 18,
};

const tokenOut: Token = {
  chainId: 56,
  address: tokenOutAddress,
  symbol: 'OUT',
  decimals: 18,
};

function createQuote(quoteSide: 'exactIn' | 'exactOut' = 'exactIn'): QuoteResult {
  const executionPlan = {
    expectedUserAmountOut: 1_000n,
    mainRoute: {
      routeHash,
      legs: [{
        protocolType: 1,
        venueKey: `0x${'0'.repeat(64)}`,
        adapter: '0x3333333333333333333333333333333333333333',
        tokenIn: BSC_UNIFIED_V7_PROFILE.wrappedNative,
        tokenOut: tokenOutAddress,
        pool: '0x4444444444444444444444444444444444444444',
        fee: 2_500,
        adapterData: '0x',
        poolHops: 1,
      }],
    },
  };
  const raw = {
    kind: 'unified-single-plan-v7',
    profileRevision: BSC_UNIFIED_V7_PROFILE.profileRevision,
    abiAdapterRevision: BSC_UNIFIED_V7_PROFILE.abiAdapterRevision,
    mode: 'standard',
    quoteSide,
    quoteFacade: BSC_UNIFIED_V7_PROFILE.quoteFacade,
    executor: BSC_UNIFIED_V7_PROFILE.executor,
    request: quoteSide === 'exactIn'
      ? {
        tokenIn: BSC_UNIFIED_V7_PROFILE.wrappedNative,
        tokenOut: tokenOutAddress,
        amountIn: 100n,
        slippageBps: 100,
      }
      : {
        tokenIn: BSC_UNIFIED_V7_PROFILE.wrappedNative,
        tokenOut: tokenOutAddress,
        amountOut: 1_000n,
        slippageBps: 100,
      },
    plan: quoteSide === 'exactIn'
      ? executionPlan
      : {
        executionPlan,
        requiredAmountIn: 100n,
        maxAmountIn: 110n,
        planHash,
      },
    executionPlan,
    config: { chainId: 56 },
  } as unknown as UnifiedV7RawQuote;
  return {
    presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' },
    sourceId: 'unified-v7',
    requestKey: 'quote-key',
    inputAmount: '100',
    outputAmount: '1000',
    routeLabel: 'Unified',
    routeTokens: [raw.request.tokenIn, raw.request.tokenOut],
    raw,
  };
}

function MeasurementView(props: TradeProtectionInput & { onOutput: (view: TradeProtectionView) => void; }) {
  const view = useTradeProtection(protection, props);
  useEffect(() => props.onOutput(view), [view.resolutionKey, props.onOutput]);
  return null;
}

describe('Unified mode protection adapter', () => {
  beforeEach(() => {
    simulationMock.mockReset();
  });

  it('does not require internal measurements before submission and retains the ordinary policy', () => {
    const quote = createQuote();
    expect(protection.measurementRequiredForSubmit?.(quote)).toBe(true);
    const internal = { ...quote, raw: { ...quote.raw as UnifiedV7RawQuote, mode: 'internal' as const } };
    expect(protection.measurementRequiredForSubmit?.(internal)).toBe(false);
  });

  it('runs the read-only measurement independently of automatic slippage and readiness', async () => {
    simulationMock.mockImplementationOnce(async (request) => ({
      status: 'ready',
      snapshot: {
        schemaVersion: 1,
        identity: request.identity,
        scopeKey: request.scopeKey,
        chainId: 56,
        account,
        quoteFacade: BSC_UNIFIED_V7_PROFILE.quoteFacade,
        executor: BSC_UNIFIED_V7_PROFILE.executor,
        tokenIn: BSC_UNIFIED_V7_PROFILE.wrappedNative,
        tokenOut: tokenOutAddress,
        amountIn: '100',
        routeHash,
        recipient: account,
        profileRevision: BSC_UNIFIED_V7_PROFILE.profileRevision,
        abiAdapterRevision: BSC_UNIFIED_V7_PROFILE.abiAdapterRevision,
        allowanceContextKey: `56:${account}:native`,
        allowanceRevision: 0,
        diagnosticPlanHash: planHash,
        quotedAmountOut: '1000',
        simulatedAmountOut: '900',
        dynamicDeductionBps: 1_000,
        marketBufferBps: 100,
        accountAutoSlippageBps: 1_100,
        createdAt: Date.now(),
        expiresAt: Date.now() + 15_000,
      },
    }));
    const onOutput = vi.fn();

    function ManualMeasurementHarness() {
      return (
        <MeasurementView
          enabled
          chainId={56}
          walletChainId={56}
          account={account}
          recipient={account}
          payAmount="0.0000000000000001"
          receiveAmount="0.000000000000001"
          editedSide="pay"
          currentQuoteKey="quote-key"
          executablePreviewKey="quote-key"
          quote={createQuote()}
          inputToken={bnb}
          outputToken={tokenOut}
          balanceReady
          balanceSufficient
          onOutput={onOutput}
        />
      );
    }

    render(<ManualMeasurementHarness />);

    await waitFor(() => expect(simulationMock).toHaveBeenCalledOnce());
    await waitFor(() => expect(onOutput).toHaveBeenLastCalledWith(
      expect.objectContaining({ resolution: expect.objectContaining({ status: 'ready' }) }),
    ));
  });

  it('runs the read-only measurement when the user edits the receive input', async () => {
    simulationMock.mockImplementationOnce(async (request) => ({
      status: 'ready',
      snapshot: {
        schemaVersion: 1,
        identity: request.identity,
        scopeKey: request.scopeKey,
        chainId: 56,
        account,
        quoteFacade: BSC_UNIFIED_V7_PROFILE.quoteFacade,
        executor: BSC_UNIFIED_V7_PROFILE.executor,
        tokenIn: BSC_UNIFIED_V7_PROFILE.wrappedNative,
        tokenOut: tokenOutAddress,
        amountIn: '100',
        routeHash,
        recipient: account,
        profileRevision: BSC_UNIFIED_V7_PROFILE.profileRevision,
        abiAdapterRevision: BSC_UNIFIED_V7_PROFILE.abiAdapterRevision,
        allowanceContextKey: `56:${account}:native`,
        allowanceRevision: 0,
        diagnosticPlanHash: planHash,
        quotedAmountOut: '1000',
        simulatedAmountOut: '900',
        dynamicDeductionBps: 1_000,
        marketBufferBps: 100,
        accountAutoSlippageBps: 1_100,
        createdAt: Date.now(),
        expiresAt: Date.now() + 15_000,
      },
    }));
    const onOutput = vi.fn();

    function ReceiveMeasurementHarness() {
      return (
        <MeasurementView
          enabled
          chainId={56}
          walletChainId={56}
          account={account}
          recipient={account}
          payAmount="0.0000000000000001"
          receiveAmount="0.000000000000001"
          editedSide="receive"
          currentQuoteKey="quote-key"
          executablePreviewKey="quote-key"
          quote={createQuote('exactOut')}
          inputToken={bnb}
          outputToken={tokenOut}
          balanceReady
          balanceSufficient
          onOutput={onOutput}
        />
      );
    }

    render(<ReceiveMeasurementHarness />);

    await waitFor(() => expect(simulationMock).toHaveBeenCalledOnce());
    await waitFor(() => expect(onOutput).toHaveBeenLastCalledWith(
      expect.objectContaining({ resolution: expect.objectContaining({ status: 'ready' }) }),
    ));
  });

  it('keeps an in-flight measurement through a transient executable-quote mismatch', async () => {
    let resolveSimulation!: (value: { status: 'ready'; snapshot: UnifiedDynamicSlippageSnapshot; }) => void;
    simulationMock.mockImplementationOnce((request) => new Promise((resolve) => {
      resolveSimulation = resolve;
      void request;
    }));
    const onOutput = vi.fn();

    function TransientQuoteHarness(props: { quoteReady: boolean; }) {
      return (
        <MeasurementView
          enabled
          chainId={56}
          walletChainId={56}
          account={account}
          recipient={account}
          payAmount="0.0000000000000001"
          receiveAmount="0.000000000000001"
          editedSide="pay"
          currentQuoteKey={props.quoteReady ? 'quote-key' : 'quote-key-next'}
          executablePreviewKey="quote-key"
          quote={createQuote()}
          inputToken={bnb}
          outputToken={tokenOut}
          balanceReady
          balanceSufficient
          onOutput={onOutput}
        />
      );
    }

    const { rerender } = render(<TransientQuoteHarness quoteReady />);
    await waitFor(() => expect(simulationMock).toHaveBeenCalledOnce());
    const request = simulationMock.mock.calls[0]?.[0];

    rerender(<TransientQuoteHarness quoteReady={false} />);
    resolveSimulation({
      status: 'ready',
      snapshot: {
        schemaVersion: 1,
        identity: request.identity,
        scopeKey: request.scopeKey,
        chainId: 56,
        account,
        quoteFacade: BSC_UNIFIED_V7_PROFILE.quoteFacade,
        executor: BSC_UNIFIED_V7_PROFILE.executor,
        tokenIn: BSC_UNIFIED_V7_PROFILE.wrappedNative,
        tokenOut: tokenOutAddress,
        amountIn: '100',
        routeHash,
        recipient: account,
        profileRevision: BSC_UNIFIED_V7_PROFILE.profileRevision,
        abiAdapterRevision: BSC_UNIFIED_V7_PROFILE.abiAdapterRevision,
        allowanceContextKey: `56:${account}:native`,
        allowanceRevision: 0,
        diagnosticPlanHash: planHash,
        quotedAmountOut: '1000',
        simulatedAmountOut: '900',
        dynamicDeductionBps: 1_000,
        marketBufferBps: 100,
        accountAutoSlippageBps: 1_100,
        createdAt: Date.now(),
        expiresAt: Date.now() + 15_000,
      },
    });

    await waitFor(() => expect(onOutput).toHaveBeenLastCalledWith(
      expect.objectContaining({ resolution: expect.objectContaining({ status: 'ready' }) }),
    ));
    expect(simulationMock).toHaveBeenCalledOnce();
  });
});
