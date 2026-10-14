import { beforeAll, vi } from 'vitest';

// Retain legacy engine regression coverage after BSC switches to the aggregator.
// Current production routing is covered separately without this override.
vi.mock('../../src/ecosystems/evm/domains/swap-aggregator/chain-support', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/ecosystems/evm/domains/swap-aggregator/chain-support')>();
  const chains = actual.AGGREGATOR_ENABLED_CHAINS.filter((chainId) => chainId !== 56);
  return { AGGREGATOR_ENABLED_CHAINS: chains, isAggregatorChain: (chainId: number) => chains.includes(chainId) };
});

vi.mock('../../src/ecosystems/evm/config/registrations/bsc', async (importOriginal) => {
  const { BSC_EVM_CHAIN_REGISTRATION: actual } = await importOriginal<typeof import('../../src/ecosystems/evm/config/registrations/bsc')>();
  return { BSC_EVM_CHAIN_REGISTRATION: {
    ...actual,
    core: { ...actual.core, capabilities: { ...actual.core.capabilities, selectionFailurePolicy: 'fallback' } },
    loaders: { ...actual.loaders, tokenPrices: undefined,
      selection: () => import('../../src/ecosystems/evm/features/swap/orchestration/chain-capabilities/bsc-selection-capability')
        .then((module) => module.BSC_SELECTION_CAPABILITY),
    },
  } };
});

// setup.ts preloads core profiles before per-suite mocks are installed.
beforeAll(async () => {
  const profiles = await vi.importActual<typeof import('../../src/ecosystems/evm/config/chain-feature-profiles')>('../../src/ecosystems/evm/config/chain-feature-profiles');
  const { BSC_EVM_CHAIN_REGISTRATION } = await import('../../src/ecosystems/evm/config/registrations/bsc');
  profiles.installEvmChainProfilesForTest(BSC_EVM_CHAIN_REGISTRATION, {});
});
