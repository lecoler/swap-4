import { vi } from 'vitest';
import type { SwapQuoteActions } from '../../src/ecosystems/evm/features/swap/page/use-swap-quote-state';

export function mockQuoteActions(overrides: Partial<SwapQuoteActions> = {}): SwapQuoteActions {
  return {
    clear: vi.fn(), inputChanged: vi.fn(), request: vi.fn(), confirm: vi.fn(),
    invalidateExecution: vi.fn(), prepareExecution: vi.fn(), rememberRate: vi.fn(),
    showEstimate: vi.fn(), refreshing: vi.fn(), clearInternalDetails: vi.fn(),
    ...overrides,
  };
}
