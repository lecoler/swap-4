import { getAddress } from 'viem';
import { describe, expect, it } from 'vitest';
import {
  getHandlerAddress,
  handlerAllowsUnscopedIndependentTax,
  getHandlerCapabilities,
  getHandlerIndependentTaxProtocolTypes,
  getHandlerRouteFiContracts,
  getHandlerTaxSampleWei,
  getV2RoutingHandlerAddress,
  getV2RoutingHandlerConfig,
  HANDLER_TAX_MIN_OUT,
  handlerSupportsIndependentTax,
  handlerSupportsIndependentTaxProtocols,
  handlerSupportsPoolDetection,
  handlerSupportsInternalAnchorPrice,
  handlerUsesScientificPrice,
  handlerSupportsV2Routing,
  isHandlerSupportedChain,
} from '../../src/ecosystems/evm/domains/handler/handler-config';
import { createHandlerPublicClient } from '../../src/ecosystems/evm/domains/handler/handler-client';

describe('handler config', () => {
  it('keeps the deployed BSC Handler address checksummed and complete', () => {
    const address = getHandlerAddress(56);
    expect(address).toBe('0x0BD9D995703c0a28C355435Fe8daBbC6603b79E8');
    expect(address).toHaveLength(42);
    expect(getAddress(address!)).toBe(address);
  });

  it('keeps the deployed Base Handler address checksummed and complete', () => {
    const address = getHandlerAddress(8453);
    expect(address).toBe('0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042');
    expect(address).toHaveLength(42);
    expect(getAddress(address!)).toBe(address);
  });

  it('keeps the deployed Ethereum Handler address checksummed and complete', () => {
    const address = getHandlerAddress(1);
    expect(address).toBe('0xE1710aFa506B405F99A8c6800087a63aab00148D');
    expect(address).toHaveLength(42);
    expect(getAddress(address!)).toBe(address);
  });

  it('keeps the deployed Arbitrum Handler address checksummed and complete', () => {
    const address = getHandlerAddress(42161);
    expect(address).toBe('0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3');
    expect(address).toHaveLength(42);
    expect(getAddress(address!)).toBe(address);
  });

  it('keeps the funded PGP Handler address checksummed and complete', () => {
    const address = getHandlerAddress(860621);
    expect(address).toBe('0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3');
    expect(address).toHaveLength(42);
    expect(getAddress(address!)).toBe(address);
  });

  it('keeps the funded X Layer Handler address checksummed and complete', () => {
    const address = getHandlerAddress(196);
    expect(address).toBe('0xd8E86f547dfD20328536F80db59aAE73D800037E');
    expect(address).toHaveLength(42);
    expect(getAddress(address!)).toBe(address);
  });

  it('keeps the deployed Robinhood Handler address checksummed and complete', () => {
    const address = getHandlerAddress(4663);
    expect(address).toBe('0x75F3b572816b0f3519E8f10243a3eF2c4d2D39d1');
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
    expect(isHandlerSupportedChain(4663)).toBe(true);
    expect(getHandlerAddress(56)).toBe('0x0BD9D995703c0a28C355435Fe8daBbC6603b79E8');
    expect(getHandlerAddress(8453)).toBe('0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042');
    expect(getHandlerAddress(1)).toBe('0xE1710aFa506B405F99A8c6800087a63aab00148D');
    expect(getHandlerAddress(42161)).toBe('0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3');
    expect(getHandlerAddress(860621)).toBe('0x44A47a0e5Ddc5CDCBaC4Dbdd3259C3381D4E76f3');
    expect(getHandlerAddress(196)).toBe('0xd8E86f547dfD20328536F80db59aAE73D800037E');
    expect(getHandlerAddress(4663)).toBe('0x75F3b572816b0f3519E8f10243a3eF2c4d2D39d1');
    expect(getHandlerRouteFiContracts(56)).toEqual({
      quoteEngine: '0x2c4d3753396133b928115d3f77E5E616bCB93eAa',
      swapExecutor: '0x7DFF5d775C1cAf95797F465fc09E1982F87a59e9',
    });
    expect(getHandlerRouteFiContracts(8453)).toEqual({
      quoteEngine: '0xfE9A402B9684f0B1899CCc47C9A064B2D09CefD1',
      swapExecutor: '0xF497cD44341ECeb9127d5B63cf0823e34A7724F0',
    });
    expect(getHandlerRouteFiContracts(1)).toEqual({
      quoteEngine: '0x8d0E9B200739D102EdDfcBA77cb1d702ed8D1032',
      swapExecutor: '0xE017950655792c18DA965De44394BB19eDa3d309',
    });
    expect(getHandlerRouteFiContracts(42161)).toEqual({
      quoteEngine: '0xdC7c03c7B00441564b47C59e1d2381e7f3E9B417',
      swapExecutor: '0xa8215C372E9647834F6Ef22C33D5F58BBf97bC59',
    });
    expect(getHandlerRouteFiContracts(860621)).toEqual({
      quoteEngine: '0x297322d895026FAEf94f3C0d2581685cBA470a8A',
      swapExecutor: '0x4e5F22A5f904DA446113D6F489169fc488F523D4',
    });
    expect(getHandlerRouteFiContracts(196)).toEqual({
      quoteEngine: '0x0Cbc299fa9Df8A955119484dDCcDaA8139662A59',
      swapExecutor: '0xA9924b503955c82e665415c03Fd8BE4D0B4efB37',
    });
    expect(getHandlerRouteFiContracts(4663)).toEqual({
      quoteEngine: '0xB283e38BD52551e9875ECFa29C6DfBA9c2E9a433',
      swapExecutor: '0x3a8f6D20505b8E6fA57b30270eBd6dBD0764E46f',
    });
  });

  it('uses chain-specific prefunded tax samples and capabilities', () => {
    expect(getHandlerTaxSampleWei(56)).toBe(1_000_000_000_000_000n);
    expect(getHandlerTaxSampleWei(8453)).toBe(100_000_000_000_000n);
    expect(getHandlerTaxSampleWei(1)).toBe(100_000_000_000_000n);
    expect(getHandlerTaxSampleWei(42161)).toBe(100_000_000_000_000n);
    expect(getHandlerTaxSampleWei(860621)).toBe(10_000_000_000_000_000_000n);
    expect(getHandlerTaxSampleWei(196)).toBe(1_000_000_000_000_000n);
    expect(getHandlerTaxSampleWei(4663)).toBe(100_000_000_000_000n);
    expect(HANDLER_TAX_MIN_OUT).toBe(1n);
    expect(getHandlerCapabilities(56)?.schemaVersion).toBe('bsc-handler-v2-scientific-price');
    expect(handlerUsesScientificPrice(56)).toBe(true);
    expect(getHandlerCapabilities(8453)?.schemaVersion).toBe('base-handler-v3-scientific-price');
    expect(handlerSupportsInternalAnchorPrice(8453)).toBe(true);
    expect(handlerUsesScientificPrice(8453)).toBe(true);
    expect(handlerSupportsPoolDetection(8453)).toBe(false);
    expect(handlerSupportsIndependentTax(8453)).toBe(false);
    expect(getHandlerCapabilities(1)?.schemaVersion).toBe('ethereum-handler-v3-scientific-price');
    expect(handlerSupportsInternalAnchorPrice(1)).toBe(true);
    expect(handlerUsesScientificPrice(1)).toBe(true);
    expect(handlerSupportsPoolDetection(1)).toBe(false);
    expect(handlerSupportsIndependentTax(1)).toBe(false);
    expect(getHandlerCapabilities(42161)?.schemaVersion).toBe('arbitrum-handler-v2-scientific-price');
    expect(handlerSupportsInternalAnchorPrice(42161)).toBe(true);
    expect(handlerUsesScientificPrice(42161)).toBe(true);
    expect(handlerSupportsPoolDetection(42161)).toBe(false);
    expect(handlerSupportsIndependentTax(42161)).toBe(false);
    expect(getHandlerCapabilities(860621)?.schemaVersion).toBe('pgp-handler-v2-scientific-price');
    expect(handlerSupportsInternalAnchorPrice(860621)).toBe(true);
    expect(handlerUsesScientificPrice(860621)).toBe(true);
    expect(handlerSupportsPoolDetection(860621)).toBe(false);
    expect(handlerSupportsIndependentTax(860621)).toBe(false);
    expect(getHandlerCapabilities(196)?.schemaVersion).toBe('xlayer-handler-v2-scientific-price');
    expect(handlerSupportsInternalAnchorPrice(196)).toBe(true);
    expect(handlerUsesScientificPrice(196)).toBe(true);
    expect(handlerSupportsPoolDetection(196)).toBe(false);
    expect(handlerSupportsIndependentTax(196)).toBe(false);
    expect(getHandlerCapabilities(4663)?.schemaVersion).toBe(
      'robinhood-handler-v2-scientific-price',
    );
    expect(handlerSupportsInternalAnchorPrice(4663)).toBe(true);
    expect(handlerUsesScientificPrice(4663)).toBe(true);
    expect(handlerSupportsPoolDetection(4663)).toBe(false);
    expect(handlerSupportsIndependentTax(4663)).toBe(true);
    expect(getHandlerIndependentTaxProtocolTypes(4663)).toEqual([4]);
    expect(handlerSupportsIndependentTaxProtocols(4663, [4])).toBe(true);
    expect(handlerSupportsIndependentTaxProtocols(4663, [2])).toBe(false);
    expect(handlerSupportsIndependentTaxProtocols(4663, [2, 4])).toBe(false);
    expect(handlerAllowsUnscopedIndependentTax(4663)).toBe(false);
    expect(getHandlerIndependentTaxProtocolTypes(56)).toEqual([2, 4]);
    expect(handlerSupportsIndependentTaxProtocols(56, [2, 4])).toBe(true);
    expect(handlerAllowsUnscopedIndependentTax(56)).toBe(true);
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
    expect(createHandlerPublicClient(4663).chain?.id).toBe(4663);
    expect(() => createHandlerPublicClient(97)).toThrow('Handler is not configured for chain 97');
  });
});
