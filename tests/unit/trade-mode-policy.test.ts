import '../fixtures/legacy-bsc-profile';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { resolvePreloadApprovalSpender } from '../../src/ecosystems/evm/features/swap/modes/approval-spender';
import { preloadOnchainAllowance } from '../../src/ecosystems/evm/features/swap/page/allowance-preload-runtime';
import { nativeMaxModeForQuoteSource, selectionPolicyForMode } from '../../src/ecosystems/evm/features/swap/modes/standard-mode-policy';
import { submissionNamespacesForChain } from '../../src/ecosystems/evm/features/swap/modes/submission-tracking';

const mocks = vi.hoisted(() => ({ profile: vi.fn(), routefi: vi.fn(), deployment: vi.fn(), allowance: vi.fn() }));
vi.mock('../../src/ecosystems/evm/config/chain-feature-profiles', () => ({ getLoadedEvmFeatureProfiles: mocks.profile }));
vi.mock('../../src/ecosystems/evm/domains/routefi/onchain/config', () => ({ getRouteFiOnchainConfig: mocks.routefi }));
vi.mock('../../src/ecosystems/evm/domains/swap-aggregator/config', () => ({
  getAggregatorDeployment: mocks.deployment,
  getKnownAggregatorDeployment: (chainId: number) => chainId === 4663 ? {} : undefined,
}));
vi.mock('../../src/ecosystems/evm/domains/wallet/swap-allowance-snapshot', () => ({ ensureSwapAllowanceSnapshot: mocks.allowance }));
const executor = '0x1111111111111111111111111111111111111111';
const compatibility = '0x2222222222222222222222222222222222222222';
const owner = '0x3333333333333333333333333333333333333333';
const token = '0x4444444444444444444444444444444444444444';

describe('mode assembly policies', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.profile.mockReturnValue({ unified: { executor, exactOutputCompatibility: { executor: compatibility, modes: ['parent-child', 'internal'] } } });
    mocks.routefi.mockReturnValue({ enabled: true, contracts: { swapExecutor: executor } });
    mocks.deployment.mockReturnValue({ contracts: { SwapExecutor: executor } });
  });

  it('keeps legacy selection tasks and delegates aggregator prequotes to its registered source', () => {
    expect(selectionPolicyForMode('unified')).toEqual({ displayRate: true, prepareTaxRoutes: false, handlerTax: true });
    expect(selectionPolicyForMode('routefi')).toEqual({ displayRate: true, prepareTaxRoutes: true, handlerTax: true });
    for (const mode of ['swap-aggregator', 'swap-aggregator-internal'] as const) {
      expect(selectionPolicyForMode(mode)).toEqual({ displayRate: true, prepareTaxRoutes: false, handlerTax: false,
        selectionSource: 'external:swap-aggregator', routeBasedPrices: true });
    }
    expect(selectionPolicyForMode('evm-v2-child').handlerTax).toBe(true);
    expect(selectionPolicyForMode('flap').handlerTax).toBe(false);
  });

  it.each([['unified-v7', 'unified'], ['external:swap-aggregator', 'swap-aggregator'], ['routefi', 'routefi']])('keeps %s native MAX accounting in its own profile', (source, mode) => {
    expect(nativeMaxModeForQuoteSource(source)).toBe(mode);
  });

  it('retains old Robinhood pending transactions alongside current ones', () => {
    expect(submissionNamespacesForChain(4663)).toEqual(['swap-aggregator', 'routefi']);
    expect(submissionNamespacesForChain(56)).toEqual(['unified']);
    expect(submissionNamespacesForChain(8453)).toEqual(['routefi']);
  });

  it.each([4663, 56, 8453])('preloads the same chain/account/token/spender identity for %s', async (chainId) => {
    await preloadOnchainAllowance({ chainId, owner, token });
    expect(mocks.allowance).toHaveBeenCalledExactlyOnceWith({ chainId, account: owner, token, spender: executor });
  });

  it('preserves Unified compatibility authorization for EO child/internal only', async () => {
    for (const unifiedMode of ['parent-child', 'internal'] as const) {
      expect(await resolvePreloadApprovalSpender({ chainId: 56, unifiedMode, quoteSide: 'exactOut' })).toBe(compatibility);
      expect(await resolvePreloadApprovalSpender({ chainId: 56, unifiedMode, quoteSide: 'exactIn' })).toBe(executor);
    }
    expect(await resolvePreloadApprovalSpender({ chainId: 56, unifiedMode: 'standard', quoteSide: 'exactOut' })).toBe(executor);
  });

  it('does not request allowance for native input or a missing spender', async () => {
    await preloadOnchainAllowance({ chainId: 4663, owner, token: ZERO_ADDRESS });
    expect(mocks.deployment).not.toHaveBeenCalled();
    mocks.deployment.mockReturnValue(undefined);
    await preloadOnchainAllowance({ chainId: 4663, owner, token });
    mocks.routefi.mockReturnValue({ enabled: false });
    await preloadOnchainAllowance({ chainId: 8453, owner, token });
    mocks.profile.mockReturnValue({});
    await preloadOnchainAllowance({ chainId: 56, owner, token });
    expect(mocks.allowance).not.toHaveBeenCalled();
  });
});
