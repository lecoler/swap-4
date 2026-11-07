import { describe, expect, it, vi } from 'vitest';
import { SOL_NATIVE_TOKEN_ID, SOLANA_CHAIN_ID, SOLANA_TOKEN_2022_PROGRAM, USDC_MINT, USDT_MINT, WSOL_MINT } from '../../src/ecosystems/solana/domains/config';
import {
  getSolanaCommonTokens,
  getSolanaTokenList,
  mergeSolanaTokens,
} from '../../src/ecosystems/solana/domains/token-list';
import {
  fetchSolanaTokenMetadata,
  validateSolanaTokenImport,
} from '../../src/ecosystems/solana/domains/token-import';
import {
  readSolanaCustomTokens,
} from '../../src/ecosystems/solana/domains/custom-tokens';
import { writeSolanaCustomTokens } from '../../src/ecosystems/solana/domains/custom-token-writer';
import {
  applySolanaTokenPairSelection,
  resolveStoredSolanaTokenSelection,
  restoreSolanaTokenPair,
  storeSolanaTokenSelection,
} from '../../src/ecosystems/solana/domains/token-selection';
import { sortSolanaTokenSelectorRows } from '../../src/ecosystems/solana/domains/token-selector-model';
import { isSolanaToken2022MintLite, readSolanaMintProgramOwnerLite } from '../../src/ecosystems/solana/domains/mint-program';
import type { SolanaToken } from '../../src/ecosystems/solana/domains/types';

const imported: SolanaToken = {
  id: 'ImportMint1111111111111111111111111111111111',
  mint: 'ImportMint1111111111111111111111111111111111',
  symbol: 'IMP',
  name: 'Imported',
  decimals: 6,
  imported: true,
  importedAt: 10,
};
const nvidiaXStockMint = 'Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh';

describe('solana tokens', () => {
  it('provides common SOL/WSOL/USDT/USDC tokens', () => {
    expect(getSolanaCommonTokens().map((token) => token.symbol)).toEqual(['SOL', 'WSOL', 'USDT', 'USDC']);
    expect(getSolanaCommonTokens().map((token) => token.mint)).toEqual([SOL_NATIVE_TOKEN_ID, WSOL_MINT, USDT_MINT, USDC_MINT]);
    expect(getSolanaCommonTokens().map((token) => token.logoUrl)).toEqual([
      '/assets/shared/sol.webp',
      '/assets/shared/sol.webp',
      '/assets/shared/usdt.png',
      '/assets/shared/usdc.webp',
    ]);
  });

  it('maps metadata address/logoURI fields to mint/logoUrl', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      address: USDT_MINT,
      symbol: 'USDT',
      name: 'Tether USD',
      decimals: 6,
      logoURI: 'https://cdn.test/usdt.png',
    })));

    await expect(fetchSolanaTokenMetadata(USDT_MINT, fetcher)).resolves.toMatchObject({
      mint: USDT_MINT,
      logoUrl: 'https://cdn.test/usdt.png',
    });
    expect(fetcher).toHaveBeenCalledWith(`https://api.muskswap.ai/solana/token?address=${USDT_MINT}`);
  });

  it('maps proxied token array metadata to the displayed token symbol', async () => {
    const fetcher = async () => new Response(JSON.stringify({
      tokens: [
        {
          address: USDT_MINT,
          symbol: 'USDT',
          name: 'USDT',
          decimals: 6,
          logoURI: 'https://static.musk-cdn.com/static/-1/usdt.png',
        },
      ],
    }));

    await expect(fetchSolanaTokenMetadata(USDT_MINT, fetcher)).resolves.toMatchObject({
      mint: USDT_MINT,
      symbol: 'USDT',
      name: 'USDT',
      decimals: 6,
      logoUrl: 'https://static.musk-cdn.com/static/-1/usdt.png',
    });
  });

  it('imports Pancake metadata data wrappers with Token-2022 program verification', async () => {
    const mint = 'GdY4Z6pYUcr3HFrABV5FEZay3J4GnjN1Uzsw6Dvxpump';
    const metadata = async () => Response.json({ success: true, data: {
      address: mint, symbol: 'coin', name: 'coin', decimals: 6,
      logoURI: 'https://ipfs.io/ipfs/metadata-fixture', programId: SOLANA_TOKEN_2022_PROGRAM,
    } });
    const program = async () => Response.json({ result: { value: { owner: SOLANA_TOKEN_2022_PROGRAM } } });
    await expect(fetchSolanaTokenMetadata(mint, metadata, program)).resolves.toMatchObject({
      mint, symbol: 'coin', decimals: 6, isToken2022: true, logoUrl: 'https://ipfs.io/ipfs/metadata-fixture',
    });
  });

  it('marks imported Token2022 metadata using the mint program owner', async () => {
    const metadataFetcher = async () => new Response(JSON.stringify({
      tokens: [{
        address: nvidiaXStockMint,
        symbol: 'NVDAx',
        name: 'NVIDIA xStock',
        decimals: 8,
      }],
    }));
    const tokenProgramFetcher = async () => new Response(JSON.stringify({
      jsonrpc: '2.0',
      result: {
        value: {
          owner: SOLANA_TOKEN_2022_PROGRAM,
        },
      },
    }));

    await expect(fetchSolanaTokenMetadata(
      nvidiaXStockMint,
      metadataFetcher,
      tokenProgramFetcher,
    )).resolves.toMatchObject({
      mint: nvidiaXStockMint,
      symbol: 'NVDAx',
      isToken2022: true,
    });
  });

  it('rejects empty token metadata responses instead of falling back to a mint prefix symbol', async () => {
    const fetcher = async () => new Response(JSON.stringify({ tokens: [] }));

    await expect(fetchSolanaTokenMetadata(USDT_MINT, fetcher)).rejects.toThrow(/Invalid Solana token metadata response/);
  });

  it('reports proxy failures instead of importing an empty token', async () => {
    await expect(fetchSolanaTokenMetadata(USDT_MINT, async () => new Response('{}', { status: 404 })))
      .rejects.toThrow('Failed to fetch Solana token metadata: 404');
  });

  it('merges common, imported, placeholder, and metadata tokens without duplicates', () => {
    const metadataToken = { ...imported, symbol: 'META' };
    const list = getSolanaTokenList([imported], [metadataToken, { ...metadataToken, mint: USDC_MINT }]);

    expect(list.find((token) => token.symbol === 'SOL')).toBeTruthy();
    expect(list.filter((token) => token.mint === imported.mint)).toHaveLength(1);
    expect(list.filter((token) => token.mint === USDC_MINT)).toHaveLength(1);
    expect(mergeSolanaTokens(getSolanaCommonTokens(), [{ ...getSolanaCommonTokens()[2], imported: true }])).toHaveLength(4);
  });

  it('shares confirmed program metadata without replacing listed names with duplicate custom names', () => {
    const listed = { ...imported, symbol: 'LISTED', name: 'Listed name', imported: undefined };
    const custom = { ...imported, symbol: 'CUSTOM', isToken2022: true };
    expect(getSolanaTokenList([custom], [], [listed]).find((token) => token.mint === imported.mint))
      .toMatchObject({ symbol: 'LISTED', name: 'Listed name', isToken2022: true });
    expect(getSolanaTokenList([custom], [{ ...listed, isToken2022: false }], [listed])
      .find((token) => token.mint === imported.mint)).toMatchObject({ symbol: 'LISTED', isToken2022: false });
    expect(getSolanaTokenList([{ ...custom, mint: USDC_MINT }], [{ ...custom, mint: USDC_MINT }])
      .find((token) => token.mint === USDC_MINT)).toMatchObject({ symbol: 'USDC', isToken2022: false });
  });

  it.each([null, {}, { owner: '11111111111111111111111111111111' }])('does not cache unavailable/non-token mint ownership as legacy: %j', async (value) => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ result: { value } })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ result: { value: { owner: SOLANA_TOKEN_2022_PROGRAM } } })));
    vi.stubGlobal('fetch', fetcher);
    // Each case uses a distinct valid mint so successful cache entries stay isolated.
    const mint = value === null ? '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgZGH'
      : 'owner' in value ? 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN' : nvidiaXStockMint;
    try {
      await expect(isSolanaToken2022MintLite(mint)).rejects.toThrow('token program is unavailable');
      await expect(isSolanaToken2022MintLite(mint)).resolves.toBe(true);
      await expect(isSolanaToken2022MintLite(mint)).resolves.toBe(true);
      expect(fetcher).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('sorts selector rows like BSC and pins the selected token first', () => {
    const [sol, wsol, usdt, usdc] = getSolanaCommonTokens();
    const customOld = { ...imported, importedAt: 1 };
    const customNew = { ...imported, mint: 'New111111111111111111111111111111111111111', id: 'New111111111111111111111111111111111111111', symbol: 'NEW', importedAt: 20 };
    const sorted = sortSolanaTokenSelectorRows([sol, customOld, usdc, customNew, usdt, wsol], customOld, {
      [usdc.mint]: { raw: 10n, formatted: '10' },
      [usdt.mint]: { raw: 20n, formatted: '20' },
    });

    expect(sorted.map((token) => token.symbol)).toEqual(['IMP', 'USDT', 'USDC', 'NEW', 'SOL', 'WSOL']);
  });

  it('persists custom tokens by Solana wallet and chain id without touching EVM keys', async () => {
    localStorage.clear();
    localStorage.setItem('w.customTokens.v1', JSON.stringify({ 56: [{ symbol: 'EVM' }] }));
    await writeSolanaCustomTokens(localStorage, 'wallet-a', [imported]);

    expect(readSolanaCustomTokens(localStorage, 'wallet-a')).toHaveLength(1);
    expect(readSolanaCustomTokens(localStorage, 'wallet-b')).toEqual([]);
    expect(localStorage.getItem('w.solana.customTokens.v1')).toContain(`${SOLANA_CHAIN_ID}:wallet-a`);
    expect(localStorage.getItem('w.customTokens.v1')).toContain('EVM');
  });

  it('rejects invalid imports and native SOL sentinel as a custom SPL mint', () => {
    expect(validateSolanaTokenImport(WSOL_MINT)).toBe(WSOL_MINT);
    expect(() => validateSolanaTokenImport(SOL_NATIVE_TOKEN_ID)).toThrow(/Native SOL/);
    expect(() => validateSolanaTokenImport('0x1111111111111111111111111111111111111111')).toThrow(/Invalid Solana mint/);
  });

  it('restores and swaps SOL/USDT token pair selections', () => {
    const tokens = getSolanaCommonTokens();
    const restored = restoreSolanaTokenPair(tokens);
    expect(restored.payToken?.symbol).toBe('SOL');
    expect(restored.receiveToken?.symbol).toBe('USDT');

    const swapped = applySolanaTokenPairSelection(restored, 'pay', restored.receiveToken!);
    expect(swapped.payToken?.symbol).toBe('USDT');
    expect(swapped.receiveToken?.symbol).toBe('SOL');
  });

  it('restores the stored Solana token pair and falls back when stored tokens are missing', () => {
    localStorage.clear();
    const [sol, wsol, usdt, usdc] = getSolanaCommonTokens();

    storeSolanaTokenSelection(usdc, wsol, localStorage, 'wallet-a');

    const restored = resolveStoredSolanaTokenSelection([sol, wsol, usdt, usdc], localStorage, 'wallet-a');
    expect(restored.payToken?.symbol).toBe('USDC');
    expect(restored.receiveToken?.symbol).toBe('WSOL');

    const fallback = resolveStoredSolanaTokenSelection([sol, usdt], localStorage, 'wallet-a');
    expect(fallback.payToken?.symbol).toBe('SOL');
    expect(fallback.receiveToken?.symbol).toBe('USDT');
  });

  it('keeps Solana token selection scoped by wallet with a global fallback', () => {
    localStorage.clear();
    const [sol, wsol, usdt, usdc] = getSolanaCommonTokens();

    storeSolanaTokenSelection(usdt, usdc, localStorage);
    storeSolanaTokenSelection(usdc, wsol, localStorage, 'wallet-a');

    expect(resolveStoredSolanaTokenSelection([sol, wsol, usdt, usdc], localStorage, 'wallet-a').payToken?.symbol).toBe('USDC');
    expect(resolveStoredSolanaTokenSelection([sol, wsol, usdt, usdc], localStorage, 'wallet-b').payToken?.symbol).toBe('USDT');
  });

  it('keeps native SOL and WSOL as distinct selectable tokens', () => {
    const [sol, wsol, usdt] = getSolanaCommonTokens();
    const selected = applySolanaTokenPairSelection({ payToken: sol, receiveToken: usdt }, 'receive', wsol);

    expect(selected.payToken?.symbol).toBe('SOL');
    expect(selected.receiveToken?.symbol).toBe('WSOL');
  });

  it('reads mint program owner and detects Token2022 mints', async () => {
    const fetcher = (async () => new Response(JSON.stringify({ result: { value: { owner: SOLANA_TOKEN_2022_PROGRAM } } }))) as typeof fetch;

    await expect(readSolanaMintProgramOwnerLite('11111111111111111111111111111111', fetcher)).resolves.toBe(SOLANA_TOKEN_2022_PROGRAM);
    await expect(isSolanaToken2022MintLite('11111111111111111111111111111111', fetcher)).resolves.toBe(true);
  });
});
