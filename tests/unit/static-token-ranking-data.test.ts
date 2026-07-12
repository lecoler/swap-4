import { describe, expect, it } from 'vitest';
import {
  parseTokenRankingPayload,
  selectVisibleTokenRankings,
} from '../../src/shared/static-data';

const VERSION = '2026-07-12.ranking-test.1';
const EVM_ADDRESS = '0x55d398326f99059ff775485246999027b3197955';
const SOLANA_ADDRESS = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';

function entry(chainId: number) {
  const hash = 'a'.repeat(64);
  return {
    version: VERSION,
    hash,
    url: `/data/token-ranking/${chainId}.${hash}.json`,
  };
}

function rankingItem(address = EVM_ADDRESS) {
  return {
    address,
    logoUrl: `/data/token-icons/56/${'b'.repeat(64)}.png`,
    symbol: 'USDT',
    status: 'launched' as const,
    description: 'Tether USD test ranking entry.',
    visible: true,
    isInternal: false,
    twitterUrls: ['https://x.com/tether_to'],
    telegramUrls: ['https://t.me/MuskSwapFinance'],
    qqGroups: ['1041887629'],
    otherUrls: ['https://example.com/token'],
  };
}

function rankingPayload(items = [rankingItem()]) {
  return {
    schemaVersion: 1 as const,
    chainId: 56,
    version: VERSION,
    updatedAt: '2026-07-12T12:00:00Z',
    items,
  };
}

describe('static token ranking data', () => {
  it('strictly validates token ranking v1 fields', () => {
    expect(parseTokenRankingPayload(rankingPayload(), { chainId: 56, entry: entry(56) }))
      .toEqual(rankingPayload());

    expect(() => parseTokenRankingPayload({
      ...rankingPayload(),
      items: [{ ...rankingItem(), unknown: true }],
    }, { chainId: 56, entry: entry(56) })).toThrow('rankingItem.unknown is not allowed');
    expect(() => parseTokenRankingPayload({
      ...rankingPayload(),
      items: [{ ...rankingItem(), status: 'unknown' }],
    }, { chainId: 56, entry: entry(56) })).toThrow('rankingItem.status is invalid');
    expect(() => parseTokenRankingPayload({
      ...rankingPayload(),
      items: [{ ...rankingItem(), telegramUrls: ['http://t.me/unsafe'] }],
    }, { chainId: 56, entry: entry(56) })).toThrow('rankingItem.telegramUrls is invalid');
    expect(() => parseTokenRankingPayload({
      ...rankingPayload(),
      items: [rankingItem(), rankingItem(`0x${EVM_ADDRESS.slice(2).toUpperCase()}`)],
    }, { chainId: 56, entry: entry(56) })).toThrow('duplicate addresses');
  });

  it('validates Solana mints and chain-scoped logo paths', () => {
    const payload = {
      ...rankingPayload(),
      chainId: -1,
      items: [{
        ...rankingItem(SOLANA_ADDRESS),
        logoUrl: `/data/token-icons/-1/${'c'.repeat(64)}.png`,
      }],
    };

    expect(parseTokenRankingPayload(payload, { chainId: -1, entry: entry(-1) }).items[0]?.address)
      .toBe(SOLANA_ADDRESS);
    expect(() => parseTokenRankingPayload({
      ...payload,
      items: [{ ...payload.items[0], logoUrl: `/data/token-icons/56/${'c'.repeat(64)}.png` }],
    }, { chainId: -1, entry: entry(-1) })).toThrow('rankingItem.logoUrl is invalid');
  });

  it('selects visible linked tokens in source order and resolves logo URLs', () => {
    const hidden = { ...rankingItem('0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d'), symbol: 'USDC', visible: false };
    const missing = { ...rankingItem('0x8d0d000ee44948fc98c9b98a4fa4921476f08b0d'), symbol: 'USD1' };
    const payload = parseTokenRankingPayload(
      rankingPayload([rankingItem(), hidden, missing]),
      { chainId: 56, entry: entry(56) },
    );

    const selected = selectVisibleTokenRankings(payload, {
      visibleTokenAddresses: new Set([EVM_ADDRESS.toUpperCase()]),
      baseUrl: '/testResources',
      origin: 'https://app.example',
    });

    expect(selected).toEqual([expect.objectContaining({
      symbol: 'USDT',
      logoUrl: `https://app.example/testResources/data/token-icons/56/${'b'.repeat(64)}.png`,
    })]);
  });
});
