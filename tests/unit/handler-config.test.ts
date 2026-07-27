import { getAddress } from 'viem';
import { describe, expect, it } from 'vitest';
import {
  getHandlerAddress,
  getHandlerCapabilities,
  getHandlerRouteFiContracts,
  getHandlerTaxSampleWei,
  getV2RoutingHandlerAddress,
  getV2RoutingHandlerConfig,
  HANDLER_TAX_MIN_OUT,
  handlerSupportsIndependentTax,
  handlerSupportsPoolDetection,
  handlerSupportsInternalAnchorPrice,
  handlerSupportsV2Routing,
  isHandlerSupportedChain,
} from '../../src/ecosystems/evm/domains/handler/handler-config';
import { createHandlerPublicClient } from '../../src/ecosystems/evm/domains/handler/handler-client';

describe('handler config', () => {
  it('keeps the deployed BSC Handler address checksummed and complete', () => {
    const address = getHandlerAddress(56);
    expect(address).toBe('0x8D0cB8a0d169f0f5425d882Ede7bA230B5927A48');
    expect(address).toHaveLength(42);
    expect(getAddress(address!)).toBe(address);
  });

  it('keeps the deployed Base Handler address checksummed and complete', () => {
    const address = getHandlerAddress(8453);
    expect(address).toBe('0x8b163a5Da98d09e1eD2B4dB24740b4815f2aA155');
    expect(address).toHaveLength(42);
    expect(getAddress(address!)).toBe(address);
  });

  it('keeps the deployed Ethereum Handler address checksummed and complete', () => {
    const address = getHandlerAddress(1);
    expect(address).toBe('0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042');
    expect(address).toHaveLength(42);
    expect(getAddress(address!)).toBe(address);
  });

  it('keeps the deployed Arbitrum Handler address checksummed and complete', () => {
    const address = getHandlerAddress(42161);
    expect(address).toBe('0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17');
    expect(address).toHaveLength(42);
    expect(getAddress(address!)).toBe(address);
  });

  it('keeps the funded PGP Handler address checksummed and complete', () => {
    const address = getHandlerAddress(860621);
    expect(address).toBe('0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17');
    expect(address).toHaveLength(42);
    expect(getAddress(address!)).toBe(address);
  });

  it('keeps the funded X Layer Handler address checksummed and complete', () => {
    const address = getHandlerAddress(196);
    expect(address).toBe('0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17');
    expect(address).toHaveLength(42);
    expect(getAddress(address!)).toBe(address);
  });

  it('exposes chain-specific Handler addresses and RouteFi contracts', () => {
    expect(isHandlerSupportedChain(56)).toBe(true);
    expect(isHandlerSupportedChain(8453)).toBe(true);
    expect(isHandlerSupportedChain(1)).toBe(true);
    expect(isHandlerSupportedChain(42161)).toBe(true);
    expect(isHandlerSupportedChain(860621)).toBe(true);
    expect(isHandlerSupportedChain(196)).toBe(true);
    expect(getHandlerAddress(56)).toBe('0x8D0cB8a0d169f0f5425d882Ede7bA230B5927A48');
    expect(getHandlerAddress(8453)).toBe('0x8b163a5Da98d09e1eD2B4dB24740b4815f2aA155');
    expect(getHandlerAddress(1)).toBe('0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042');
    expect(getHandlerAddress(42161)).toBe('0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17');
    expect(getHandlerAddress(860621)).toBe('0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17');
    expect(getHandlerAddress(196)).toBe('0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17');
    expect(getHandlerRouteFiContracts(56)).toEqual({
      quoteEngine: '0x704E7698a6E50C896ED1b320dE1d9eFb14C81e95',
      swapExecutor: '0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6',
    });
    expect(getHandlerRouteFiContracts(8453)).toEqual({
      quoteEngine: '0xad063692b5BfcB2482008af0736Fc3479622E5c8',
      swapExecutor: '0x351D9bD045917cF41DC9BEbb14fdB0cE9b76e4c3',
    });
    expect(getHandlerRouteFiContracts(1)).toEqual({
      quoteEngine: '0xdC7c03c7B00441564b47C59e1d2381e7f3E9B417',
      swapExecutor: '0xA0307F12D66F114465fFAE0De33041E22587812B',
    });
    expect(getHandlerRouteFiContracts(42161)).toEqual({
      quoteEngine: '0x7Df448A6b2633F58c0F47EF54eF186A8ca184D9c',
      swapExecutor: '0x4fF8077C12DAF666555C5f7d0a2f2BbC13F88a36',
    });
    expect(getHandlerRouteFiContracts(860621)).toEqual({
      quoteEngine: '0x432A4BA28D7330317423A7F6f908557b6cFFDF1b',
      swapExecutor: '0xa08a53d67AD7e5Ede12EE0De8c583D567dF4779e',
    });
    expect(getHandlerRouteFiContracts(196)).toEqual({
      quoteEngine: '0x63b97Dd0166818ca02105D61700D006d6dA64279',
      swapExecutor: '0xADf8b491D43E0Fce4596927427c51d263D4B61cb',
    });
  });

  it('uses chain-specific prefunded tax samples and capabilities', () => {
    expect(getHandlerTaxSampleWei(56)).toBe(1_000_000_000_000_000n);
    expect(getHandlerTaxSampleWei(8453)).toBe(100_000_000_000_000n);
    expect(getHandlerTaxSampleWei(1)).toBe(100_000_000_000_000n);
    expect(getHandlerTaxSampleWei(42161)).toBe(100_000_000_000_000n);
    expect(getHandlerTaxSampleWei(860621)).toBe(10_000_000_000_000_000_000n);
    expect(getHandlerTaxSampleWei(196)).toBe(1_000_000_000_000_000n);
    expect(HANDLER_TAX_MIN_OUT).toBe(1n);
    expect(getHandlerCapabilities(8453)?.schemaVersion).toBe('base-handler-v2-internal-anchor');
    expect(handlerSupportsInternalAnchorPrice(8453)).toBe(true);
    expect(handlerSupportsPoolDetection(8453)).toBe(false);
    expect(handlerSupportsIndependentTax(8453)).toBe(false);
    expect(getHandlerCapabilities(1)?.schemaVersion).toBe('ethereum-handler-v2-internal-anchor');
    expect(handlerSupportsInternalAnchorPrice(1)).toBe(true);
    expect(handlerSupportsPoolDetection(1)).toBe(false);
    expect(handlerSupportsIndependentTax(1)).toBe(false);
    expect(getHandlerCapabilities(42161)?.schemaVersion).toBe('arbitrum-handler-v1-internal-anchor');
    expect(handlerSupportsInternalAnchorPrice(42161)).toBe(true);
    expect(handlerSupportsPoolDetection(42161)).toBe(false);
    expect(handlerSupportsIndependentTax(42161)).toBe(false);
    expect(getHandlerCapabilities(860621)?.schemaVersion).toBe('pgp-handler-v1-stable-anchor');
    expect(handlerSupportsInternalAnchorPrice(860621)).toBe(true);
    expect(handlerSupportsPoolDetection(860621)).toBe(false);
    expect(handlerSupportsIndependentTax(860621)).toBe(false);
    expect(getHandlerCapabilities(196)?.schemaVersion).toBe('xlayer-handler-v1-internal-anchor');
    expect(handlerSupportsInternalAnchorPrice(196)).toBe(true);
    expect(handlerSupportsPoolDetection(196)).toBe(false);
    expect(handlerSupportsIndependentTax(196)).toBe(false);
  });

  it('keeps deployed V2 routing Handler availability chain-specific', () => {
    expect(getV2RoutingHandlerConfig(56)).toEqual({
      status: 'deployed',
      address: '0xa270A777C2E834719b3311f929eDA4160F4AA7F8',
      abiVersion: 'v2-routing-v1',
      cacheSchemaVersion: 2,
    });
    expect(getV2RoutingHandlerAddress(56)).toBe(
      '0xa270A777C2E834719b3311f929eDA4160F4AA7F8',
    );
    expect(handlerSupportsV2Routing(56)).toBe(true);
    expect(getV2RoutingHandlerConfig(8453)).toBeUndefined();
    expect(handlerSupportsV2Routing(8453)).toBe(false);
  });

  it('creates a BSC public client with multicall batching enabled', () => {
    const client = createHandlerPublicClient(56);

    expect(client.chain?.id).toBe(56);
    expect(client.batch?.multicall).toBeTruthy();
  });

  it('creates every non-BSC Handler client and rejects unsupported chains', () => {
    expect(createHandlerPublicClient(8453).chain?.id).toBe(8453);
    expect(createHandlerPublicClient(1).chain?.id).toBe(1);
    expect(createHandlerPublicClient(42161).chain?.id).toBe(42161);
    expect(createHandlerPublicClient(860621).chain?.id).toBe(860621);
    expect(createHandlerPublicClient(196).chain?.id).toBe(196);
    expect(() => createHandlerPublicClient(97)).toThrow('Handler is not configured for chain 97');
  });
});
