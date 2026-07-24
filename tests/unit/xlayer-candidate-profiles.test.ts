import fs from 'node:fs';
import { getAddress } from 'viem';
import { describe, expect, it } from 'vitest';
import { EVM_CHAIN_DESCRIPTORS } from '../../src/config/evm-chains';
import { SUPPORTED_CHAINS } from '../../src/ecosystems/evm/config/chains';
import { loadEvmChainRegistration } from '../../src/ecosystems/evm/config/chain-registry';
import {
  X_LAYER_CHAIN_ID,
  X_LAYER_HANDLER_ADDRESS,
  X_LAYER_POTATOSWAP_VENUE_KEY,
  X_LAYER_QUICKSWAP_VENUE_KEY,
  X_LAYER_ROUTEFI_QUOTE_ENGINE_ADDRESS,
  X_LAYER_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
  X_LAYER_USDC_ADDRESS,
  X_LAYER_WETH_ADDRESS,
  X_LAYER_WOKB_ADDRESS,
} from '../../src/ecosystems/evm/config/profiles/xlayer/addresses';
import { X_LAYER_GAS_PROFILE } from '../../src/ecosystems/evm/config/profiles/xlayer/gas';
import { X_LAYER_HANDLER_PROFILE } from '../../src/ecosystems/evm/config/profiles/xlayer/handler';
import { X_LAYER_ROUTEFI_PROFILE } from '../../src/ecosystems/evm/config/profiles/xlayer/routefi';
import { X_LAYER_TOKEN_PROFILE } from '../../src/ecosystems/evm/config/profiles/xlayer/tokens';
import {
  buildRouteFiProtocolLabels,
  buildRouteFiRouteLabel,
} from '../../src/ecosystems/evm/domains/routefi/onchain/protocol-label';

describe('X Layer candidate profiles', () => {
  it('keeps reviewed token, RouteFi and Gas parameters isolated in candidate files', () => {
    expect(X_LAYER_TOKEN_PROFILE.commonTokens.map((token) => [
      token.symbol,
      token.address,
      token.decimals,
    ])).toEqual([
      ['OKB', '0x0000000000000000000000000000000000000000', 18],
      ['WOKB', X_LAYER_WOKB_ADDRESS, 18],
      ['USDC', X_LAYER_USDC_ADDRESS, 6],
      ['WETH', X_LAYER_WETH_ADDRESS, 18],
    ]);
    expect(X_LAYER_TOKEN_PROFILE.defaultTokenOutAddress).toBe(
      X_LAYER_USDC_ADDRESS,
    );
    expect(X_LAYER_GAS_PROFILE.presets.map((preset) => [
      preset.key,
      preset.gwei,
    ])).toEqual([
      ['standard', '0.03'],
      ['fast', '0.1'],
      ['instant', '0.5'],
    ]);
    expect(X_LAYER_ROUTEFI_PROFILE.contracts).toEqual({
      quoteEngine: X_LAYER_ROUTEFI_QUOTE_ENGINE_ADDRESS,
      swapExecutor: X_LAYER_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
    });

    for (const address of [
      X_LAYER_WOKB_ADDRESS,
      X_LAYER_USDC_ADDRESS,
      X_LAYER_WETH_ADDRESS,
      X_LAYER_ROUTEFI_QUOTE_ENGINE_ADDRESS,
      X_LAYER_ROUTEFI_SWAP_EXECUTOR_ADDRESS,
      X_LAYER_HANDLER_ADDRESS,
    ]) {
      expect(getAddress(address)).toBe(address);
    }
  });

  it('freezes the funded internal-anchor Handler without opening the production entry', () => {
    expect(X_LAYER_HANDLER_PROFILE).toEqual({
      chainId: X_LAYER_CHAIN_ID,
      address: X_LAYER_HANDLER_ADDRESS,
      schemaVersion: 'xlayer-handler-v1-internal-anchor',
      priceMode: 'internal-anchor',
      poolDetection: false,
      routedTax: true,
      independentTax: false,
      taxSampleWei: 1_000_000_000_000_000n,
    });

    const deployment = JSON.parse(
      fs.readFileSync(
        'ca/xlayer/deployments/x-layer-mainnet.json',
        'utf8',
      ),
    ) as {
      chainId: number;
      handlerAddress: string;
      fundingTxHash: string;
    };
    expect(deployment).toMatchObject({
      chainId: X_LAYER_CHAIN_ID,
      handlerAddress: X_LAYER_HANDLER_ADDRESS,
      fundingTxHash:
        '0xb646bdc216700921d1b49adab133090a96f84cb96b1cfba1da633e541799b05f',
    });
  });

  it('uses X Layer venue metadata for Potato and QuickSwap Algebra', () => {
    const legs = [
      { protocolType: 0, venueKey: X_LAYER_POTATOSWAP_VENUE_KEY },
      { protocolType: 6, venueKey: X_LAYER_QUICKSWAP_VENUE_KEY },
    ];

    expect(
      buildRouteFiProtocolLabels(legs, X_LAYER_ROUTEFI_PROFILE),
    ).toEqual(['PotatoSwap V2', 'QuickSwap Algebra V3']);
    expect(buildRouteFiRouteLabel(legs, X_LAYER_ROUTEFI_PROFILE)).toBe(
      'PotatoSwap V2 -> QuickSwap Algebra V3',
    );
    expect(
      X_LAYER_ROUTEFI_PROFILE.venueMetadata[
        X_LAYER_QUICKSWAP_VENUE_KEY
      ].iconSrc,
    ).toBe('/assets/pools/QuickSwap.avif');
  });

  it('keeps Chain ID 196 out of every production entry gate until atomic enablement', async () => {
    expect(EVM_CHAIN_DESCRIPTORS.some(({ chainId }) => Number(chainId) === X_LAYER_CHAIN_ID)).toBe(false);
    expect(SUPPORTED_CHAINS.some(({ id }) => Number(id) === X_LAYER_CHAIN_ID)).toBe(false);
    const rpcConfig = JSON.parse(
      fs.readFileSync(
        'src/ecosystems/evm/config/rpc-nodes.json',
        'utf8',
      ),
    ) as { chains: Record<string, unknown> };
    expect(rpcConfig.chains[String(X_LAYER_CHAIN_ID)]).toBeUndefined();
    await expect(loadEvmChainRegistration(X_LAYER_CHAIN_ID)).rejects.toThrow(
      'Unsupported selectable EVM chain 196',
    );
  });
});
