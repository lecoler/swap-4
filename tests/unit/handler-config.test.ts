import { getAddress } from 'viem';
import { describe, expect, it } from 'vitest';
import {
  BASE_HANDLER_ADDRESS,
  BASE_HANDLER_CHAIN_ID,
  BASE_HANDLER_TAX_SAMPLE_WEI,
  BSC_HANDLER_ADDRESS,
  BSC_HANDLER_CHAIN_ID,
  getHandlerAddress,
  getHandlerCapabilities,
  getHandlerRouteFiContracts,
  getHandlerTaxSampleWei,
  HANDLER_TAX_MIN_OUT,
  HANDLER_TAX_SAMPLE_WEI,
  handlerSupportsIndependentTax,
  handlerSupportsPoolDetection,
  handlerSupportsRouteAwarePrice,
  isHandlerSupportedChain,
} from '../../src/ecosystems/evm/domains/handler/handler-config';
import { createHandlerPublicClient } from '../../src/ecosystems/evm/domains/handler/handler-client';

describe('handler config', () => {
  it('keeps the deployed BSC Handler address checksummed and complete', () => {
    expect(BSC_HANDLER_CHAIN_ID).toBe(56);
    expect(BSC_HANDLER_ADDRESS).toBe('0x8D0cB8a0d169f0f5425d882Ede7bA230B5927A48');
    expect(BSC_HANDLER_ADDRESS).toHaveLength(42);
    expect(getAddress(BSC_HANDLER_ADDRESS)).toBe(BSC_HANDLER_ADDRESS);
  });

  it('keeps the deployed Base Handler address checksummed and complete', () => {
    expect(BASE_HANDLER_CHAIN_ID).toBe(8453);
    expect(BASE_HANDLER_ADDRESS).toBe('0xF8E8bbb159D552Af62A1085Ae18F90d70F7c8D17');
    expect(BASE_HANDLER_ADDRESS).toHaveLength(42);
    expect(getAddress(BASE_HANDLER_ADDRESS)).toBe(BASE_HANDLER_ADDRESS);
  });

  it('exposes chain-specific Handler addresses and RouteFi contracts', () => {
    expect(isHandlerSupportedChain(56)).toBe(true);
    expect(isHandlerSupportedChain(8453)).toBe(true);
    expect(isHandlerSupportedChain(1)).toBe(false);
    expect(getHandlerAddress(56)).toBe(BSC_HANDLER_ADDRESS);
    expect(getHandlerAddress(8453)).toBe(BASE_HANDLER_ADDRESS);
    expect(getHandlerAddress(1)).toBeUndefined();
    expect(getHandlerRouteFiContracts(56)).toEqual({
      quoteEngine: '0x704E7698a6E50C896ED1b320dE1d9eFb14C81e95',
      swapExecutor: '0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6',
    });
    expect(getHandlerRouteFiContracts(8453)).toEqual({
      quoteEngine: '0xad063692b5BfcB2482008af0736Fc3479622E5c8',
      swapExecutor: '0x351D9bD045917cF41DC9BEbb14fdB0cE9b76e4c3',
    });
    expect(getHandlerRouteFiContracts(1)).toBeUndefined();
  });

  it('uses chain-specific prefunded tax samples and capabilities', () => {
    expect(HANDLER_TAX_SAMPLE_WEI).toBe(1_000_000_000_000_000n);
    expect(BASE_HANDLER_TAX_SAMPLE_WEI).toBe(100_000_000_000_000n);
    expect(getHandlerTaxSampleWei(56)).toBe(HANDLER_TAX_SAMPLE_WEI);
    expect(getHandlerTaxSampleWei(8453)).toBe(BASE_HANDLER_TAX_SAMPLE_WEI);
    expect(HANDLER_TAX_MIN_OUT).toBe(1n);
    expect(getHandlerCapabilities(8453)?.schemaVersion).toBe('base-handler-v1');
    expect(handlerSupportsRouteAwarePrice(8453)).toBe(true);
    expect(handlerSupportsPoolDetection(8453)).toBe(false);
    expect(handlerSupportsIndependentTax(8453)).toBe(false);
  });

  it('creates a BSC public client with multicall batching enabled', () => {
    const client = createHandlerPublicClient();

    expect(client.chain?.id).toBe(56);
    expect(client.batch?.multicall).toBeTruthy();
  });

  it('creates a Base public client and rejects unsupported chains', () => {
    expect(createHandlerPublicClient(8453).chain?.id).toBe(8453);
    expect(() => createHandlerPublicClient(1)).toThrow('Handler is not configured for chain 1');
  });
});
