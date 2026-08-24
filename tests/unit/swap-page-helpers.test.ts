import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildKnownHandlerPoolKinds,
  isPricePoolKindsReadyForSwap,
} from '../../src/ecosystems/evm/features/swap/page/swap-tax-token-helpers';
import { buildTokenListSignature } from '../../src/ecosystems/evm/features/swap/page/swap-token-list-runtime';
import { sameTokenAddress } from '../../src/ecosystems/evm/features/swap/page/swap-address-helpers';
import {
  buildInternalModeInitKey,
  isInternalReceiveInputReadonly,
} from '../../src/ecosystems/evm/features/swap/page/swap-internal-mode-state';
import {
  scheduleSelectionOrchestrator,
  scheduleSelectionOrchestratorIdle,
} from '../../src/ecosystems/evm/features/swap/page/selection-idle';
import { SEED_QUOTE_MIN_DELAY_MS } from '../../src/ecosystems/evm/features/swap/page/swap-page-constants';
import type { Token } from '../../src/ecosystems/evm/domains/routefi/types';

const tokenA: Token = {
  chainId: 56,
  address: '0x1111111111111111111111111111111111111111',
  symbol: 'A',
  name: 'Token A',
  decimals: 18,
};

const tokenB: Token = {
  chainId: 56,
  address: '0x2222222222222222222222222222222222222222',
  symbol: 'B',
  name: 'Token B',
  decimals: 18,
};

afterEach(() => {
  vi.useRealTimers();
});

describe('swap page helpers', () => {
  it('keeps known handler pool kinds by lower-case token address', () => {
    const result = buildKnownHandlerPoolKinds([tokenA], undefined, {
      '0x1111111111111111111111111111111111111111': 'routefi',
    });

    expect(result).toEqual({
      '0x1111111111111111111111111111111111111111': 'routefi',
    });
  });

  it('fills missing handler pool kinds as routefi when requested', () => {
    expect(buildKnownHandlerPoolKinds([tokenA], undefined, undefined, true)).toEqual({
      '0x1111111111111111111111111111111111111111': 'routefi',
    });
  });

  it('treats display quote as price pool kind readiness fallback', () => {
    expect(
      isPricePoolKindsReadyForSwap({
        selectionPoolTypeKey: '56:0x1:0x2',
        selectionPoolKindReadyKey: '',
        hasDisplayQuoteResult: true,
      }),
    ).toBe(true);
  });

  it('invalidates token identity when V2 routing metadata changes', () => {
    const routedToken: Token = {
      ...tokenA,
      v2Routing: {
        routerAddress: '0x2222222222222222222222222222222222222222',
        additionalBaseAddresses: ['0x3333333333333333333333333333333333333333'],
        tokenListVersion: 'v2',
      },
    };

    expect(buildTokenListSignature([routedToken])).not.toBe(buildTokenListSignature([tokenA]));
  });

  it('compares token addresses case-insensitively', () => {
    expect(
      sameTokenAddress('0xAa000000000000000000000000000000000000Aa', '0xaa000000000000000000000000000000000000aa'),
    ).toBe(true);
  });

  it('does not initialize an internal mode with a stale token direction', () => {
    const buyMatch = {
      kind: 'fourmeme' as const,
      mainTokenAddress: tokenA.address,
      raisedTokenAddress: tokenB.address,
      isSell: false,
    };

    expect(buildInternalModeInitKey({
      chainId: 56,
      mode: 'fourmeme',
      match: buyMatch,
      tokenIn: tokenB,
      tokenOut: tokenA,
    })).not.toBe('');
    expect(buildInternalModeInitKey({
      chainId: 56,
      mode: 'fourmeme',
      match: buyMatch,
      tokenIn: tokenA,
      tokenOut: tokenB,
    })).toBe('');
  });

  it('keeps receive input read-only for exact-input-only internal routes', () => {
    expect(isInternalReceiveInputReadonly('flap')).toBe(true);
    expect(isInternalReceiveInputReadonly('cheese')).toBe(true);
    expect(isInternalReceiveInputReadonly('fourmeme', 'fourmeme-native-bridge')).toBe(true);
    expect(isInternalReceiveInputReadonly('fourmeme', 'raised-direct')).toBe(false);
    expect(isInternalReceiveInputReadonly('fourmeme', 'raised-direct', true)).toBe(true);
    expect(isInternalReceiveInputReadonly('openfour', 'raised-direct', true)).toBe(true);
    expect(isInternalReceiveInputReadonly('flap', undefined, false, true)).toBe(false);
    expect(isInternalReceiveInputReadonly('cheese', undefined, true, true)).toBe(false);
  });

  it('delays selection orchestrator until first screen idle min delay passes', async () => {
    vi.useFakeTimers();
    const callback = vi.fn();
    const restoreIdle = window.requestIdleCallback;
    const restoreCancel = window.cancelIdleCallback;
    Object.defineProperty(window, 'requestIdleCallback', {
      configurable: true,
      value: (cb: IdleRequestCallback) => {
        window.setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 50 }), 0);
        return 1;
      },
    });
    Object.defineProperty(window, 'cancelIdleCallback', { configurable: true, value: vi.fn() });

    const cancel = scheduleSelectionOrchestratorIdle(callback);
    await vi.advanceTimersByTimeAsync(0);
    expect(callback).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(SEED_QUOTE_MIN_DELAY_MS - 1);
    expect(callback).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(callback).toHaveBeenCalledOnce();

    cancel();
    Object.defineProperty(window, 'requestIdleCallback', { configurable: true, value: restoreIdle });
    Object.defineProperty(window, 'cancelIdleCallback', { configurable: true, value: restoreCancel });
  });

  it('runs an interactive selection orchestrator without the first-screen delay', async () => {
    vi.useFakeTimers();
    const callback = vi.fn();

    const cancel = scheduleSelectionOrchestrator(callback, true);
    expect(callback).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(0);
    expect(callback).toHaveBeenCalledOnce();

    cancel();
  });
});
