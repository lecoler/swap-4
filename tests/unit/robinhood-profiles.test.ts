import { getAddress } from 'viem';
import { beforeAll, describe, expect, it } from 'vitest';
import deployment from '../../ca/robinhood/deployments/robinhood-mainnet.json';
import { getChainAsset } from '../../src/ecosystems/evm/assets/asset-manifest';
import { getTokenAsset } from '../../src/ecosystems/evm/assets/token-asset-manifest';
import { installEvmChainProfilesForTest } from '../../src/ecosystems/evm/config/chain-feature-profiles';
import { getChain, getChainRefreshIntervalMs, ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { getRpcNodeConfig } from '../../src/ecosystems/evm/config/node';
import {
  ROBINHOOD_CHAIN_ID,
  ROBINHOOD_HANDLER_ADDRESS,
  ROBINHOOD_ROUTEFI_QUOTE_ENGINE_ADDRESS,
  ROBINHOOD_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
  ROBINHOOD_UNISWAP_V2_FACTORY_ADDRESS,
  ROBINHOOD_UNISWAP_V2_ROUTER_ADDRESS,
  ROBINHOOD_UNISWAP_V3_FACTORY_ADDRESS,
  ROBINHOOD_UNISWAP_V3_POSITION_MANAGER_ADDRESS,
  ROBINHOOD_UNISWAP_V3_ROUTER_ADDRESS,
  ROBINHOOD_USDG_ADDRESS,
  ROBINHOOD_WETH_ADDRESS,
} from '../../src/ecosystems/evm/config/profiles/robinhood/addresses';
import { ROBINHOOD_GAS_PROFILE } from '../../src/ecosystems/evm/config/profiles/robinhood/gas';
import { ROBINHOOD_HANDLER_PROFILE } from '../../src/ecosystems/evm/config/profiles/robinhood/handler';
import { ROBINHOOD_LIQUIDITY_PROFILE } from '../../src/ecosystems/evm/config/profiles/robinhood/liquidity';
import { ROBINHOOD_ROUTEFI_PROFILE } from '../../src/ecosystems/evm/config/profiles/robinhood/routefi';
import { ROBINHOOD_TOKEN_PROFILE } from '../../src/ecosystems/evm/config/profiles/robinhood/tokens';
import { ROBINHOOD_EVM_CHAIN_REGISTRATION } from '../../src/ecosystems/evm/config/registrations/robinhood';
import { loadApprovalSpenderRegistry } from '../../src/ecosystems/evm/domains/wallet/approval-spender-registry';
import { getGasSpeedOptions } from '../../src/ecosystems/evm/domains/wallet/gas-speed';

const expectedAddresses = [
  ROBINHOOD_WETH_ADDRESS,
  ROBINHOOD_USDG_ADDRESS,
  ROBINHOOD_ROUTEFI_QUOTE_ENGINE_ADDRESS,
  ROBINHOOD_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
  ROBINHOOD_HANDLER_ADDRESS,
  ROBINHOOD_UNISWAP_V2_FACTORY_ADDRESS,
  ROBINHOOD_UNISWAP_V2_ROUTER_ADDRESS,
  ROBINHOOD_UNISWAP_V3_FACTORY_ADDRESS,
  ROBINHOOD_UNISWAP_V3_ROUTER_ADDRESS,
  ROBINHOOD_UNISWAP_V3_POSITION_MANAGER_ADDRESS,
] as const;

describe('Robinhood production profiles', () => {
  beforeAll(() => {
    installEvmChainProfilesForTest(ROBINHOOD_EVM_CHAIN_REGISTRATION, {
      gas: ROBINHOOD_GAS_PROFILE,
      tokens: ROBINHOOD_TOKEN_PROFILE,
      routeFi: ROBINHOOD_ROUTEFI_PROFILE,
      handlerProfile: ROBINHOOD_HANDLER_PROFILE,
      liquidity: ROBINHOOD_LIQUIDITY_PROFILE,
    });
  });

  it('keeps every configured address complete and checksummed', () => {
    for (const address of expectedAddresses) {
      expect(address).toHaveLength(42);
      expect(getAddress(address)).toBe(address);
    }
  });

  it('freezes UI chain facts, default pair, assets and one-second refresh floor', () => {
    expect(ROBINHOOD_EVM_CHAIN_REGISTRATION.core).toMatchObject({
      descriptor: {
        chainId: ROBINHOOD_CHAIN_ID,
        key: 'robinhood',
        name: 'Robinhood',
        iconSrc: '/assets/chains/robinhood.webp',
      },
      expectedBlockTimeMs: 100,
      explorer: {
        url: 'https://robinhoodchain.blockscout.com',
        iconSrc: '/assets/chains/robinhood.webp',
      },
    });
    expect(getChain(ROBINHOOD_CHAIN_ID)).toMatchObject({
      name: 'Robinhood',
      geckoNetwork: 'robinhood',
      expectedBlockTimeMs: 100,
      blockExplorerUrl: 'https://robinhoodchain.blockscout.com',
    });
    expect(getChainRefreshIntervalMs(ROBINHOOD_CHAIN_ID)).toBe(1_000);
    expect(ROBINHOOD_TOKEN_PROFILE.commonTokens.map((token) => token.symbol)).toEqual([
      'ETH',
      'WETH',
      'USDG',
    ]);
    expect(ROBINHOOD_TOKEN_PROFILE.commonTokens.map((token) => token.logoUrl)).toEqual([
      '/assets/shared/ethereum.png',
      '/assets/shared/ethereum.png',
      '/assets/tokens/4663/usdg.webp',
    ]);
    expect(ROBINHOOD_TOKEN_PROFILE.defaultTokenOutAddress).toBe(ROBINHOOD_USDG_ADDRESS);
    expect(getChainAsset(ROBINHOOD_CHAIN_ID)).toEqual({
      label: 'Robinhood',
      src: '/assets/chains/robinhood.webp',
    });
    expect(getTokenAsset(ROBINHOOD_CHAIN_ID, ZERO_ADDRESS).src).toBe(
      '/assets/shared/ethereum.png',
    );
    expect(getTokenAsset(ROBINHOOD_CHAIN_ID, ROBINHOOD_WETH_ADDRESS).src).toBe(
      '/assets/shared/ethereum.png',
    );
    expect(getTokenAsset(ROBINHOOD_CHAIN_ID, ROBINHOOD_USDG_ADDRESS).src).toBe(
      '/assets/tokens/4663/usdg.webp',
    );
  });

  it('uses one RouteFi spender and the deployed scoped-V4 Handler', async () => {
    expect(ROBINHOOD_ROUTEFI_PROFILE.contracts).toEqual({
      quoteEngine: ROBINHOOD_ROUTEFI_QUOTE_ENGINE_ADDRESS,
      swapExecutor: ROBINHOOD_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
    });
    expect(ROBINHOOD_HANDLER_PROFILE).toEqual({
      chainId: ROBINHOOD_CHAIN_ID,
      address: ROBINHOOD_HANDLER_ADDRESS,
      schemaVersion: 'robinhood-handler-v1-internal-anchor',
      priceMode: 'internal-anchor',
      poolDetection: false,
      routedTax: true,
      independentTax: true,
      independentTaxProtocolTypes: [4],
      allowUnscopedIndependentTax: false,
      taxSampleWei: 100_000_000_000_000n,
    });
    expect(deployment).toEqual({
      schemaVersion: 1,
      chainId: ROBINHOOD_CHAIN_ID,
      handlerAddress: ROBINHOOD_HANDLER_ADDRESS,
      deploymentTxHash:
        '0x6b8c2d26afaca0aaae1eb8d7beacebd15a465c2c60fd5c0756739bebdcbc27a5',
      fundingTxHash:
        '0xae7b431a7a53a23c5a6b85b8f58c44595722f9836770bfb8404eb7c90b71045d',
      funding: {
        kind: 'routefi-exact-output',
        initiator: '0x489988D19a52A5a2f450F057F4ADEc9028a70edA',
        requestedAmountWei: '300000000000000',
        receivedAmountWei: '300000173103631',
      },
    });

    const spenders = await loadApprovalSpenderRegistry(ROBINHOOD_CHAIN_ID);
    const swapSpenders = spenders.filter((spender) =>
      spender.roles.some((role) => role.scope === 'swap'),
    );
    expect(swapSpenders).toEqual([
      expect.objectContaining({
        address: ROBINHOOD_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
        roles: expect.arrayContaining([
          expect.objectContaining({ kind: 'routefi-swap-executor' }),
        ]),
      }),
    ]);
  });

  it('provides three fixed gas speeds with the latest base-fee safety floor', () => {
    expect(ROBINHOOD_GAS_PROFILE).toEqual({
      chainId: ROBINHOOD_CHAIN_ID,
      fixedPriceMinimum: 'latest-block-base-fee',
      presets: [
        { key: 'standard', labelKey: 'Medium speed', gwei: '0.05' },
        { key: 'fast', labelKey: 'Fast speed', gwei: '0.1' },
        { key: 'instant', labelKey: 'Instant', gwei: '0.3' },
      ],
    });

    const options = getGasSpeedOptions(ROBINHOOD_CHAIN_ID, '33000000', '32000000');
    expect(options.map((option) => option.key)).toEqual([
      'default',
      'standard',
      'fast',
      'instant',
    ]);
    expect(options.map((option) => option.valueGwei)).toEqual([
      '0.033',
      '0.05',
      '0.1',
      '0.3',
    ]);
    expect(options.map((option) => option.gasPriceWei)).toEqual([
      '33000000',
      '50000000',
      '100000000',
      '300000000',
    ]);

    const elevatedMinimum = getGasSpeedOptions(
      ROBINHOOD_CHAIN_ID,
      '80000000',
      '75000000',
    );
    expect(elevatedMinimum.map((option) => [option.key, option.disabled])).toEqual([
      ['default', undefined],
      ['standard', true],
      ['fast', false],
      ['instant', false],
    ]);
  });

  it('reuses standard Uniswap V2/V3 liquidity with all requested V3 fees', () => {
    expect(ROBINHOOD_LIQUIDITY_PROFILE.estimateContractGasBeforeSubmit).toBe(true);
    expect(ROBINHOOD_LIQUIDITY_PROFILE.dexConfigs.map((config) => config.dexType)).toEqual([
      'uniswap-v2',
      'uniswap-v3',
    ]);
    expect(ROBINHOOD_LIQUIDITY_PROFILE.dexConfigs[1]?.feeTiers).toEqual([
      { fee: 100, label: '0.01%', tickSpacing: 1 },
      { fee: 500, label: '0.05%', tickSpacing: 10 },
      { fee: 3000, label: '0.3%', tickSpacing: 60 },
      { fee: 10000, label: '1%', tickSpacing: 200 },
    ]);
  });

  it('keeps both HTTP nodes and WSS endpoint chain-verified', () => {
    const rpc = getRpcNodeConfig(ROBINHOOD_CHAIN_ID);
    expect(rpc.probeIntervalMs).toBe(100);
    expect(rpc.httpNodes.map((node) => ({
      id: node.id,
      verifiedChainId: node.verifiedChainId,
      batchSupported: node.batchSupported,
      disabled: node.disabled,
    }))).toEqual([
      { id: 'h4663-913c', verifiedChainId: 4663, batchSupported: true, disabled: false },
      { id: 'h4663-rpc', verifiedChainId: 4663, batchSupported: true, disabled: false },
    ]);
    expect(rpc.wssNodes!.map((node) => ({
      id: node.id,
      verifiedChainId: node.verifiedChainId,
      disabled: node.disabled,
    }))).toEqual([
      { id: 's4663-913c', verifiedChainId: 4663, disabled: false },
    ]);
  });
});
