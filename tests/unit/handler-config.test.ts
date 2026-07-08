import { getAddress } from 'viem';
import { describe, expect, it } from 'vitest';
import {
  BSC_HANDLER_ADDRESS,
  BSC_HANDLER_CHAIN_ID,
  getHandlerAddress,
  HANDLER_TAX_MIN_OUT,
  HANDLER_TAX_SAMPLE_WEI,
  isHandlerSupportedChain,
} from '../../src/ecosystems/evm/domains/handler/handler-config';
import { createHandlerPublicClient } from '../../src/ecosystems/evm/domains/handler/handler-client';

describe('handler config', () => {
  it('keeps the deployed BSC Handler address checksummed and complete', () => {
    expect(BSC_HANDLER_CHAIN_ID).toBe(56);
    expect(BSC_HANDLER_ADDRESS).toBe('0x74e2E2B6e9213031Ee5f47aBB2c0828Eb3597042');
    expect(BSC_HANDLER_ADDRESS).toHaveLength(42);
    expect(getAddress(BSC_HANDLER_ADDRESS)).toBe(BSC_HANDLER_ADDRESS);
  });

  it('exposes Handler only on BSC', () => {
    expect(isHandlerSupportedChain(56)).toBe(true);
    expect(isHandlerSupportedChain(1)).toBe(false);
    expect(getHandlerAddress(56)).toBe(BSC_HANDLER_ADDRESS);
    expect(getHandlerAddress(1)).toBeUndefined();
  });

  it('uses the prefunded tax sample amount and loose minOut required by the contract docs', () => {
    expect(HANDLER_TAX_SAMPLE_WEI).toBe(1_000_000_000_000_000n);
    expect(HANDLER_TAX_MIN_OUT).toBe(1n);
  });

  it('creates a BSC public client with multicall batching enabled', () => {
    const client = createHandlerPublicClient();

    expect(client.chain?.id).toBe(56);
    expect(client.batch?.multicall).toBeTruthy();
  });

  it('rejects unsupported chains before any Handler request is built', () => {
    expect(() => createHandlerPublicClient(1)).toThrow('Handler is not configured for chain 1');
  });
});
