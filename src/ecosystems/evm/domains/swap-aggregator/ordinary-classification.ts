import { ZERO_ADDRESS as zero } from '../../config/chain-addresses';
import type { Address, Hex } from 'viem';
import type { Classification } from './market-types';

// Same NotMatched result as MarketLens.classify(token, []). No chain lookup is needed.
export function ordinaryClassification(token: Address): Classification {
  const hash = `0x${'0'.repeat(64)}` as Hex;
  return { schemaVersion: 1, readStatus: 0, validFields: 1n, token, platformId: hash, launchStage: 0, rawStatus: 0n,
    executionProtocol: 0, quoteToken: zero, canBuy: false, canSell: false, supportsRecipient: false, diagnostics: hash,
    pool: { protocol: 0, factory: zero, pool: zero, manager: zero, stateView: zero,
      key: { currency0: zero, currency1: zero, fee: 0, tickSpacing: 0, hooks: zero } },
    marketRef: { chainId: 0n, token: zero, source: { reader: zero, version: 0, registry: zero, config: '0x' },
      sourceRevision: hash, marketId: hash, stage: 0, protocol: 0, market: zero } };
}
