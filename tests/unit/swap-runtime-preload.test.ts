import { describe, expect, it } from 'vitest';
import { preloadSelectionOrchestratorRuntime } from '../../src/ecosystems/evm/features/swap/page/use-selection-orchestrator-effect';

describe('swap runtime preload', () => {
  it('deduplicates selection dynamic imports', async () => {
    const firstSelection = preloadSelectionOrchestratorRuntime();
    const secondSelection = preloadSelectionOrchestratorRuntime();

    expect(secondSelection).toBe(firstSelection);
    await firstSelection;
  });
});
