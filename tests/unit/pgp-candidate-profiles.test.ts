import { decodeFunctionData, getAddress } from 'viem';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { isSelectableEvmChainId } from '../../src/config/networks';
import { getChainAsset } from '../../src/ecosystems/evm/assets/asset-manifest';
import { getTokenAsset } from '../../src/ecosystems/evm/assets/token-asset-manifest';
import { loadEvmChainRegistration } from '../../src/ecosystems/evm/config/chain-registry';
import { installEvmChainProfilesForTest } from '../../src/ecosystems/evm/config/chain-feature-profiles';
import {
  PGP_BTCD_ADDRESS,
  PGP_CHAIN_ID,
  PGP_FIST_ADDRESS,
  PGP_HANDLER_ADDRESS,
  PGP_MULTICALL3_ADDRESS,
  PGP_ROUTEFI_QUOTE_ENGINE_ADDRESS,
  PGP_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
  PGP_V2_FACTORY_ADDRESS,
  PGP_V2_ROUTER_ADDRESS,
  PGP_WPGA_ADDRESS,
  PGP_WPGA_FIST_PAIR_ADDRESS,
} from '../../src/ecosystems/evm/config/profiles/pgp/addresses';
import { PGP_GAS_PROFILE } from '../../src/ecosystems/evm/config/profiles/pgp/gas';
import { PGP_HANDLER_PROFILE } from '../../src/ecosystems/evm/config/profiles/pgp/handler';
import { PGP_LIQUIDITY_PROFILE } from '../../src/ecosystems/evm/config/profiles/pgp/liquidity';
import { PGP_ROUTEFI_PROFILE } from '../../src/ecosystems/evm/config/profiles/pgp/routefi';
import { PGP_TOKEN_PROFILE } from '../../src/ecosystems/evm/config/profiles/pgp/tokens';
import { PGP_EVM_CHAIN_REGISTRATION } from '../../src/ecosystems/evm/config/registrations/pgp';
import { getChain, ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { getRpcNodeConfig } from '../../src/ecosystems/evm/config/node';
import { V2LiquidityAdapter } from '../../src/ecosystems/evm/features/liquidity/adapters/v2/v2-adapter-base';
import { v2RouterAbi } from '../../src/ecosystems/evm/features/liquidity/adapters/v2/v2-abis';

const configuredAddresses = [
  PGP_WPGA_ADDRESS,
  PGP_FIST_ADDRESS,
  PGP_BTCD_ADDRESS,
  PGP_ROUTEFI_QUOTE_ENGINE_ADDRESS,
  PGP_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
  PGP_V2_FACTORY_ADDRESS,
  PGP_V2_ROUTER_ADDRESS,
  PGP_WPGA_FIST_PAIR_ADDRESS,
  PGP_MULTICALL3_ADDRESS,
  PGP_HANDLER_ADDRESS,
] as const;
const PGP_CHAIN = getChain(PGP_CHAIN_ID);
const PGP_DESCRIPTOR = PGP_EVM_CHAIN_REGISTRATION.core.descriptor;

describe('PGP production profiles', () => {
  beforeAll(() => {
    installEvmChainProfilesForTest(PGP_EVM_CHAIN_REGISTRATION, {
      gas: PGP_GAS_PROFILE,
      tokens: PGP_TOKEN_PROFILE,
      routeFi: PGP_ROUTEFI_PROFILE,
      handlerProfile: PGP_HANDLER_PROFILE,
      liquidity: PGP_LIQUIDITY_PROFILE,
    });
  });

  it('keeps every production address complete and checksummed', () => {
    for (const address of configuredAddresses) {
      expect(address).toHaveLength(42);
      expect(getAddress(address)).toBe(address);
    }
  });

  it('freezes chain facts and the approved local image split', () => {
    expect(PGP_DESCRIPTOR).toEqual({
      chainId: 860621,
      key: 'pgp',
      name: 'PGP',
      iconSrc: '/assets/chains/pga.webp',
    });
    expect(PGP_CHAIN).toMatchObject({
      id: 860621,
      geckoNetwork: null,
      expectedBlockTimeMs: 3_000,
      supportsEip1559: false,
      transactionType: 'legacy',
      blockExplorerUrl: 'https://pgp.elastos.io',
      blockExplorerIconSrc: '/assets/chains/pgp.svg',
      multicall3Address: PGP_MULTICALL3_ADDRESS,
    });
    expect(getChainAsset(PGP_CHAIN_ID).src).toBe('/assets/chains/pga.webp');
    expect(getTokenAsset(PGP_CHAIN_ID, ZERO_ADDRESS).src).toBe('/assets/chains/pga.webp');
    expect(getTokenAsset(PGP_CHAIN_ID, PGP_WPGA_ADDRESS).src).toBe('/assets/chains/pga.webp');
  });

  it('keeps unsupported market features disabled and stable-anchor price capability explicit', () => {
    const expectedCapabilities = {
      routeFi: true,
      handler: 'internal-anchor',
      poolDetection: true,
      selectionFailurePolicy: 'block',
      riskDetection: false,
      kline: false,
      currentPrice: true,
    } as const;
    expect(PGP_EVM_CHAIN_REGISTRATION.core.capabilities).toMatchObject(
      expectedCapabilities,
    );
    expect(PGP_EVM_CHAIN_REGISTRATION.loaders.tokenPrices).toBeTypeOf('function');
  });

  it('freezes tokens, RouteFi approval target, legacy gas, and PGPSwap fee semantics', () => {
    expect(PGP_TOKEN_PROFILE.commonTokens.map((token) => token.symbol)).toEqual([
      'PGA',
      'WPGA',
      'FIST',
      'BTCD',
    ]);
    expect(PGP_TOKEN_PROFILE.defaultTokenOutAddress).toBe(PGP_FIST_ADDRESS);
    expect(PGP_ROUTEFI_PROFILE.contracts).toEqual({
      quoteEngine: PGP_ROUTEFI_QUOTE_ENGINE_ADDRESS,
      swapExecutor: PGP_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
    });
    expect(PGP_GAS_PROFILE.presets).toEqual([]);
    expect(PGP_LIQUIDITY_PROFILE).toMatchObject({
      chainId: 860621,
      estimateContractGasBeforeSubmit: true,
      dexConfigs: [
        {
          dexType: 'pgpswap-v2',
          factory: PGP_V2_FACTORY_ADDRESS,
          router: PGP_V2_ROUTER_ADDRESS,
          wrappedNative: PGP_WPGA_ADDRESS,
          swapFeeBps: 30,
        },
      ],
    });
  });

  it('enables descriptor, Registry, funded Handler, and three production RPCs atomically', async () => {
    expect(isSelectableEvmChainId(PGP_CHAIN_ID)).toBe(true);
    expect(getRpcNodeConfig(PGP_CHAIN_ID).httpNodes).toEqual([
      expect.objectContaining({
        url: 'https://pgpnode.pgachain.org',
        verifiedChainId: PGP_CHAIN_ID,
        batchSupported: true,
        disabled: false,
      }),
      expect.objectContaining({
        url: 'https://api.elastos.io/pg',
        verifiedChainId: PGP_CHAIN_ID,
        batchSupported: true,
        disabled: false,
      }),
      expect.objectContaining({
        url: 'https://newpgp.battlechicken.cn',
        verifiedChainId: PGP_CHAIN_ID,
        batchSupported: true,
        disabled: false,
      }),
    ]);
    await expect(loadEvmChainRegistration(PGP_CHAIN_ID)).resolves.toBe(
      PGP_EVM_CHAIN_REGISTRATION,
    );
    await expect(
      PGP_EVM_CHAIN_REGISTRATION.loaders.handlerProfile(),
    ).resolves.toBe(PGP_HANDLER_PROFILE);
    expect(PGP_HANDLER_PROFILE).toEqual({
      chainId: PGP_CHAIN_ID,
      address: PGP_HANDLER_ADDRESS,
      schemaVersion: 'pgp-handler-v2-scientific-price',
      priceMode: 'internal-anchor',
      priceFormat: 'usd-scientific-v2',
      poolDetection: false,
      routedTax: true,
      independentTax: false,
      taxSampleWei: 10_000_000_000_000_000_000n,
    });
  });

  it('uses Factory getPair for Native PGA normalization and never derives a pair locally', async () => {
    const readContract = vi.fn(async () => ZERO_ADDRESS);
    const config = PGP_LIQUIDITY_PROFILE.dexConfigs[0];
    const adapter = new V2LiquidityAdapter({
      config,
      client: {
        call: vi.fn(),
        readContract: readContract as never,
      },
    });
    const pga = PGP_TOKEN_PROFILE.commonTokens[0];
    const fist = PGP_TOKEN_PROFILE.commonTokens[2];

    await expect(
      adapter.getPool({
        chainId: PGP_CHAIN_ID,
        dexType: 'pgpswap-v2',
        tokenA: pga,
        tokenB: fist,
      }),
    ).resolves.toEqual({ status: 'missing' });
    expect(readContract).toHaveBeenCalledWith(expect.objectContaining({
      address: PGP_V2_FACTORY_ADDRESS,
      functionName: 'getPair',
      args: [PGP_WPGA_ADDRESS.toLowerCase(), PGP_FIST_ADDRESS.toLowerCase()],
    }));
  });

  it('builds Native add liquidity only against the verified PGPSwap Router', async () => {
    const config = PGP_LIQUIDITY_PROFILE.dexConfigs[0];
    const adapter = new V2LiquidityAdapter({
      config,
      client: {
        call: vi.fn(),
        readContract: vi.fn() as never,
      },
      now: () => 1_700_000_000_000,
    });
    const transaction = await adapter.buildAddLiquidityTx({
      chainId: PGP_CHAIN_ID,
      dexType: 'pgpswap-v2',
      tokenA: PGP_TOKEN_PROFILE.commonTokens[0],
      tokenB: PGP_TOKEN_PROFILE.commonTokens[2],
      account: '0x1111111111111111111111111111111111111111',
      amountA: '1',
      amountB: '1',
      slippageBps: 100,
    });
    const decoded = decodeFunctionData({ abi: v2RouterAbi, data: transaction.data });

    expect(transaction.to).toBe(PGP_V2_ROUTER_ADDRESS);
    expect(decoded.functionName).toBe('addLiquidityETH');
    expect(decoded.args?.[0]).toBe(PGP_FIST_ADDRESS);
  });
});
