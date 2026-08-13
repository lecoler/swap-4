import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UseSwapSubmitInput } from '../../src/ecosystems/evm/features/swap/page/swap-submit-runtime';
import { waitForExistingSubmitReadiness } from '../../src/ecosystems/evm/features/swap/page/swap-submit-readiness';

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

  it('waits for account protection only for the swap intent', async () => {
    vi.useFakeTimers();
    const input = {
      submitIntent: 'swap',
      accountProtectionRequired: true,
      accountProtectionReady: false,
      payAmount: '1',
      payBalance: '2',
      setStatus: vi.fn(),
      setError: vi.fn(),
    } as unknown as UseSwapSubmitInput;
    const waiting = waitForExistingSubmitReadiness(() => input, Date.now() + 1_000);
    input.accountProtectionReady = true;
    input.accountProtectionExpiresAt = Date.now() + 1_000;
    await vi.advanceTimersByTimeAsync(16);
    await expect(waiting).resolves.toBe(true);

    input.submitIntent = 'approve';
    input.accountProtectionReady = false;
    await expect(waitForExistingSubmitReadiness(() => input, Date.now() + 1_000)).resolves.toBe(true);
  });
});
