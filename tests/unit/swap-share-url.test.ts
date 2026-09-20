import { beforeEach, describe, expect, it } from 'vitest';
import {
  readSwapSharePair,
  replaceSwapPairUrl,
  replaceSwapNetworkUrl,
  solanaSwapNetwork,
  swapNetworkForEvmChain,
  swapNetworkFromPath,
} from '../../src/app/swap-share-url';
import { ZERO_ADDRESS } from '../../src/ecosystems/evm/config/chains';
import { resolveEvmSwapSharePair } from '../../src/ecosystems/evm/features/swap/page/swap-share-selection';
import { initialTokenList } from '../../src/ecosystems/evm/features/swap/page/swap-selection-helpers';
import { SOL_NATIVE_TOKEN_ID, USDT_MINT, WSOL_MINT } from '../../src/ecosystems/solana/domains/config';
import { getSolanaCommonTokens } from '../../src/ecosystems/solana/domains/token-list';
import { resolveSolanaSwapSharePair } from '../../src/ecosystems/solana/pages/solana-share-selection';

describe('Swap share links', () => {
  beforeEach(() => window.history.replaceState(null, '', '/'));

  it('recognizes only registered chain paths and distinguishes an absent pair from one native side', () => {
    expect(swapNetworkFromPath('/bsc')?.networkKind).toBe('evm');
    expect(swapNetworkFromPath('/solana/')?.networkKind).toBe('solana');
    expect(swapNetworkFromPath('/unknown')).toBeUndefined();
    expect(readSwapSharePair('/bsc', '')).toEqual({ kind: 'absent' });
    expect(readSwapSharePair('/bsc', '?o=0x1111111111111111111111111111111111111111')).toEqual({
      kind: 'pair', input: undefined, output: '0x1111111111111111111111111111111111111111',
    });
    expect(readSwapSharePair('/bsc', '?i=&o=0x1111111111111111111111111111111111111111')).toEqual({ kind: 'invalid' });
    expect(readSwapSharePair('/bsc', '?i=one&i=two')).toEqual({ kind: 'invalid' });
  });

  it('omits the native side and keeps unrelated parameters while changing the selected pair', () => {
    const bsc = swapNetworkForEvmChain(56)!;
    window.history.replaceState(null, '', '/swap?source=ranking&i=old&o=old');
    replaceSwapPairUrl(bsc, ZERO_ADDRESS, '0x1111111111111111111111111111111111111111', ZERO_ADDRESS);
    expect(`${window.location.pathname}${window.location.search}`).toBe(
      '/bsc?source=ranking&o=0x1111111111111111111111111111111111111111',
    );
    replaceSwapNetworkUrl(solanaSwapNetwork());
    expect(`${window.location.pathname}${window.location.search}`).toBe('/solana?source=ranking');
  });

  it('restores an EVM native pair from the current chain catalog', async () => {
    const tokens = initialTokenList(56);
    const output = tokens.find((token) => token.address.toLowerCase() !== ZERO_ADDRESS)!;
    const resolved = await resolveEvmSwapSharePair(56, { kind: 'pair', output: output.address }, tokens);
    expect(resolved.tokenIn.address.toLowerCase()).toBe(ZERO_ADDRESS);
    expect(resolved.tokenOut.address).toBe(output.address);
    await expect(resolveEvmSwapSharePair(56, { kind: 'pair' }, tokens)).rejects.toThrow();
  });

  it('keeps native SOL distinct from its wrapped mint', async () => {
    const tokens = getSolanaCommonTokens();
    const native = await resolveSolanaSwapSharePair({ kind: 'pair', output: USDT_MINT }, tokens);
    expect(native.payToken.mint).toBe(SOL_NATIVE_TOKEN_ID);
    const wrapped = await resolveSolanaSwapSharePair({ kind: 'pair', input: WSOL_MINT }, tokens);
    expect(wrapped.payToken.mint).toBe(WSOL_MINT);
    expect(wrapped.receiveToken.mint).toBe(SOL_NATIVE_TOKEN_ID);
    await expect(resolveSolanaSwapSharePair({ kind: 'pair' }, tokens)).rejects.toThrow();
  });
});
