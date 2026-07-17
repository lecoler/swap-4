import { getAddress } from 'viem';
import { describe, expect, it } from 'vitest';
import {
  BSC_HANDLER_ADDRESS,
  BSC_HANDLER_CHAIN_ID,
  getHandlerAddress,
  getHandlerRouteFiContracts,
  HANDLER_TAX_MIN_OUT,
  HANDLER_TAX_SAMPLE_WEI,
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

  it('exposes Handler only on BSC', () => {
    expect(isHandlerSupportedChain(56)).toBe(true);
    expect(isHandlerSupportedChain(1)).toBe(false);
    expect(getHandlerAddress(56)).toBe(BSC_HANDLER_ADDRESS);
    expect(getHandlerAddress(1)).toBeUndefined();
    expect(getHandlerRouteFiContracts(56)).toEqual({
      quoteEngine: '0x6B95E50F280E60bd7B8547DAc0777C75DcF388E0',
      swapExecutor: '0xCdC4ed21b5C3E9E9524C886501fA323EA1726eD6',
    });
    expect(getHandlerRouteFiContracts(1)).toBeUndefined();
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
