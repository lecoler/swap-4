import { render, waitFor } from '@testing-library/preact';
import { useState } from 'preact/hooks';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import type { QuoteResult } from '../../src/ecosystems/evm/domains/quotes/quote-source';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import type { UnifiedV7RawQuote } from '../../src/ecosystems/evm/domains/unified/core/types';
import type { UnifiedDynamicSlippageSnapshot } from '../../src/ecosystems/evm/domains/unified/versions/single-plan-v7/dynamic-slippage';
import { BSC_UNIFIED_V7_PROFILE } from '../../src/ecosystems/evm/domains/unified/chains/bsc/profile';
import { UnifiedDynamicSlippageHost } from '../../src/ecosystems/evm/features/swap/page/UnifiedDynamicSlippageHost';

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
  return { presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' },
    sourceId: 'unified-v7',
    requestKey: 'quote-key',
    inputAmount: '100',
    outputAmount: '1000',
    routeLabel: 'Unified',
    routeTokens: [raw.request.tokenIn, raw.request.tokenOut],
    raw,
  };
}

describe('Unified dynamic tax measurement host', () => {
  beforeEach(() => {
    simulationMock.mockReset();
  });

  it('runs the read-only measurement while automatic slippage is disabled', async () => {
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
      const [state, setState] = useState<Parameters<typeof UnifiedDynamicSlippageHost>[0]['state']>({
        status: 'idle',
      });
      return (
        <UnifiedDynamicSlippageHost
          scopeKey="scope"
          state={state}
          enabled
          autoProtectionEnabled={false}
          chainId={56}
          walletChainId={56}
          account={account}
          recipient={account}
          editedSide="pay"
          currentQuoteKey="quote-key"
          executablePreviewKey="quote-key"
          quote={createQuote()}
          inputToken={bnb}
          outputToken={tokenOut}
          balanceReady
          balanceSufficient
          onState={setState}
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
      const [state, setState] = useState<Parameters<typeof UnifiedDynamicSlippageHost>[0]['state']>({
        status: 'idle',
      });
      return (
        <UnifiedDynamicSlippageHost
          scopeKey="scope-receive"
          state={state}
          enabled
          autoProtectionEnabled={false}
          chainId={56}
          walletChainId={56}
          account={account}
          recipient={account}
          editedSide="receive"
          currentQuoteKey="quote-key"
          executablePreviewKey="quote-key"
          quote={createQuote('exactOut')}
          inputToken={bnb}
          outputToken={tokenOut}
          balanceReady
          balanceSufficient
          onState={setState}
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
    let resolveSimulation!: (value: { status: 'ready'; snapshot: UnifiedDynamicSlippageSnapshot }) => void;
    simulationMock.mockImplementationOnce((request) => new Promise((resolve) => {
      resolveSimulation = resolve;
      void request;
    }));
    const onOutput = vi.fn();

    function TransientQuoteHarness(props: { quoteReady: boolean }) {
      const [state, setState] = useState<Parameters<typeof UnifiedDynamicSlippageHost>[0]['state']>({
        status: 'idle',
      });
      return (
        <UnifiedDynamicSlippageHost
          scopeKey="scope"
          state={state}
          enabled
          autoProtectionEnabled={false}
          chainId={56}
          walletChainId={56}
          account={account}
          recipient={account}
          editedSide="pay"
          currentQuoteKey={props.quoteReady ? 'quote-key' : 'quote-key-next'}
          executablePreviewKey="quote-key"
          quote={createQuote()}
          inputToken={bnb}
          outputToken={tokenOut}
          balanceReady
          balanceSufficient
          onState={setState}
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
