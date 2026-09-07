import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Token } from '../../src/ecosystems/evm/domains/trading/types';
import { preparePostApprovalOnchainSubmit } from '../../src/ecosystems/evm/features/swap/page/swap-onchain-submit-readiness';
import { buildExpectedSwapSubmitQuoteKey } from '../../src/ecosystems/evm/features/swap/page/swap-submit-quote-key';
import type { UseSwapSubmitInput } from '../../src/ecosystems/evm/features/swap/page/swap-submit-runtime';
import { waitForExistingSubmitReadiness } from '../../src/ecosystems/evm/features/swap/page/swap-submit-readiness';

const bnb: Token = {
  chainId: 56,
  address: '0x0000000000000000000000000000000000000000',
  symbol: 'BNB',
  decimals: 18,
};

const usdt: Token = {
  chainId: 56,
  address: '0x55d398326f99059ff775485246999027b3197955',
  symbol: 'USDT',
  decimals: 18,
};

const nvdab: Token = {
  chainId: 56,
  address: '0x02Fca66C1D1aFB4E2A7884261eB00F63598a7436',
  symbol: 'NVDAB',
  decimals: 18,
};

const customToken: Token = {
  chainId: 56,
  address: '0x41B54f779e2CEb7Fd85D5d57Be8C133c2C607777',
  symbol: 'TITAN',
  decimals: 18,
};

afterEach(() => {
  vi.useRealTimers();
});

describe('waitForExistingSubmitReadiness', () => {
  it('waits for already-started readiness without starting any read itself', async () => {
    vi.useFakeTimers();
    const input = {
      balanceReady: false,
      allowanceReady: false,
      capabilityReady: false,
      gasPriceReady: false,
      setStatus: vi.fn(),
      setError: vi.fn(),
    } as unknown as UseSwapSubmitInput;

    const waiting = waitForExistingSubmitReadiness(() => input, Date.now() + 1_000);
    input.balanceReady = true;
    input.allowanceReady = true;
    input.capabilityReady = true;
    input.gasPriceReady = true;
    await vi.advanceTimersByTimeAsync(16);

    await expect(waiting).resolves.toBe(true);
    expect(input.setStatus).not.toHaveBeenCalled();
    expect(input.setError).not.toHaveBeenCalled();
  });

  it('fails explicitly when the shared submit deadline expires', async () => {
    vi.useFakeTimers();
    const input = {
      balanceReady: false,
      setStatus: vi.fn(),
      setError: vi.fn(),
    } as unknown as UseSwapSubmitInput;

    const waiting = waitForExistingSubmitReadiness(() => input, Date.now() + 32);
    await vi.advanceTimersByTimeAsync(48);

    await expect(waiting).resolves.toBe(false);
    expect(input.setStatus).toHaveBeenCalledWith('previewReady');
    expect(input.setError).toHaveBeenCalledTimes(1);
  });

  it('stops before transaction building when the resolved balance is insufficient', async () => {
    vi.useFakeTimers();
    const input = {
      payAmount: '1',
      payBalance: undefined,
      balanceReady: false,
      setStatus: vi.fn(),
      setError: vi.fn(),
    } as unknown as UseSwapSubmitInput;

    const waiting = waitForExistingSubmitReadiness(() => input, Date.now() + 1_000);
    input.payBalance = '0';
    input.balanceReady = true;
    await vi.advanceTimersByTimeAsync(16);

    await expect(waiting).resolves.toBe(false);
    expect(input.setStatus).toHaveBeenCalledWith('previewReady');
    expect(input.setError).toHaveBeenCalledWith('');
  });

  it('waits only until account protection has one usable snapshot for the swap intent', async () => {
    vi.useFakeTimers();
    const latestAccountAwareOutputIdentityRef = { current: 'new-account-output' };
    const input = {
      submitIntent: 'swap',
      accountProtectionRequired: true,
      accountProtectionReady: false,
      accountProtectionIdentity: 'stale-account-output',
      latestAccountAwareOutputIdentityRef,
      payAmount: '1',
      payBalance: '2',
      setStatus: vi.fn(),
      setError: vi.fn(),
    } as unknown as UseSwapSubmitInput;
    const waiting = waitForExistingSubmitReadiness(() => input, Date.now() + 1_000);
    let settled = false;
    void waiting.then(() => {
      settled = true;
    });
    input.accountProtectionReady = true;
    await vi.advanceTimersByTimeAsync(16);
    expect(settled).toBe(false);

    input.accountProtectionIdentity = latestAccountAwareOutputIdentityRef.current;
    await vi.advanceTimersByTimeAsync(16);
    await expect(waiting).resolves.toBe(true);

    input.submitIntent = 'approve';
    input.accountProtectionReady = false;
    await expect(waitForExistingSubmitReadiness(() => input, Date.now() + 1_000)).resolves.toBe(true);
  });
});

describe('preparePostApprovalOnchainSubmit', () => {
  it('uses the BSC Unified one-sided hot-token fee policy during submit readiness', () => {
    const input = {
      chainId: 56,
      editedSide: 'pay',
      payAmount: '0.001',
      receiveAmount: '1',
      slippageBps: 100,
      tokenIn: nvdab,
      tokenOut: customToken,
    } as const;

    expect(buildExpectedSwapSubmitQuoteKey(input)).not.toBe('');
  });

  it('keeps a confirmed refreshed quote while the allowance decision rebuilds', async () => {
    vi.useFakeTimers();
    const input = {
      activeSwapMode: 'routefi',
      chainId: 56,
      editedSide: 'pay',
      payAmount: '1',
      receiveAmount: '2',
      slippageBps: 100,
      tokenIn: usdt,
      tokenOut: bnb,
      wallet: {} as UseSwapSubmitInput['wallet'],
      currentQuoteKey: '',
      executablePreviewKey: '',
      preview: undefined,
      quoteResult: undefined,
      allowanceReady: false,
      finalQuote: undefined,
      setStatus: vi.fn(),
      setError: vi.fn(),
      requestExecutableQuoteRefresh: vi.fn(),
    } as unknown as UseSwapSubmitInput;
    const quoteKey = buildExpectedSwapSubmitQuoteKey(input);
    input.requestExecutableQuoteRefresh = vi.fn(() => {
      input.currentQuoteKey = quoteKey;
      input.executablePreviewKey = quoteKey;
      input.preview = { previewQuoteId: 'post-approval', quoteSide: 'EXACT_INPUT' };
      input.quoteResult = { presentation: { market: 'ordinary', executionKind: 'onchain', revision: 'fixture' }, sourceId: 'routefi', requestKey: quoteKey } as UseSwapSubmitInput['quoteResult'];
    });

    const waiting = preparePostApprovalOnchainSubmit(() => input, Date.now() + 96);
    await vi.advanceTimersByTimeAsync(16);

    input.currentQuoteKey = '';
    input.executablePreviewKey = '';
    input.preview = undefined;
    input.quoteResult = undefined;
    input.allowanceReady = true;
    input.finalQuote = {
      finalQuoteId: 'post-approval-ready',
      needApprove: false,
      swapTx: { to: usdt.address, data: '0x1234' },
    };
    await vi.advanceTimersByTimeAsync(96);

    await expect(waiting).resolves.toBe(true);
    expect(input.requestExecutableQuoteRefresh).toHaveBeenCalledOnce();
    expect(input.setError).not.toHaveBeenCalled();
  });
});
