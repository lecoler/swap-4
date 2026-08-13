/* global process */

import path from 'node:path';

import { defineChain } from 'viem';

const ROOT = process.cwd();

function chain(input) {
  const chainDefinition = defineChain({
    id: input.chainId,
    name: input.name,
    nativeCurrency: {
      name: input.nativeSymbol,
      symbol: input.nativeSymbol,
      decimals: 18,
    },
    rpcUrls: { default: { http: [input.rpcUrl] } },
  });
  return Object.freeze({
    ...input,
    chain: chainDefinition,
    sourceFile: path.join(ROOT, 'ca', input.slug, 'Handler.sol'),
    migrationFile: path.join(
      ROOT,
      'ca',
      input.slug,
      'migrations',
      'handler-price-v2-mainnet.json',
    ),
    compiler: Object.freeze({
      version: '0.8.34',
      optimizerRuns: 200,
      viaIR: true,
      appendCBOR: false,
      evmVersion: input.evmVersion ?? null,
    }),
  });
}

const CONFIGS = Object.freeze({
  bsc: chain({
    slug: 'bsc',
    name: 'BSC',
    chainId: 56,
    migrationId: 'bsc-handler-cheese-v1',
    nativeSymbol: 'BNB',
    rpcUrl: 'https://bsc-dataseed.binance.org',
    withdrawFunction: 'withdrawAllBNB',
    withdrawalGasLimit: 40_000n,
    fee: Object.freeze({ type: 'legacy', gasPrice: 100_000_000n }),
  }),
  base: chain({
    slug: 'base',
    name: 'Base',
    chainId: 8453,
    nativeSymbol: 'ETH',
    rpcUrl: 'https://mainnet.base.org',
    withdrawFunction: 'withdrawAllNative',
    withdrawalGasLimit: 40_000n,
    priceProbe: Object.freeze({
      quoteEngine: '0xfE9A402B9684f0B1899CCc47C9A064B2D09CefD1',
      token: '0x4200000000000000000000000000000000000006',
    }),
    fee: Object.freeze({
      type: 'eip1559',
      maxFeePerGas: 100_000_000n,
      maxPriorityFeePerGas: 1_000_000n,
    }),
  }),
  ethereum: chain({
    slug: 'ethereum',
    name: 'Ethereum',
    chainId: 1,
    nativeSymbol: 'ETH',
    rpcUrl: 'https://ethereum-rpc.publicnode.com',
    deploymentGasCeiling: 8_000_000n,
    withdrawFunction: 'withdrawAllNative',
    withdrawalGasLimit: 40_000n,
    fee: Object.freeze({
      type: 'eip1559',
      maxFeePerGas: 500_000_000n,
      maxPriorityFeePerGas: 10_000_000n,
    }),
  }),
  arbitrum: chain({
    slug: 'arbitrum',
    name: 'Arbitrum One',
    chainId: 42161,
    nativeSymbol: 'ETH',
    rpcUrl: 'https://arb1.arbitrum.io/rpc',
    fundingGasLimit: 30_000n,
    withdrawFunction: 'withdrawAllNative',
    withdrawalGasLimit: 40_000n,
    fee: Object.freeze({
      type: 'eip1559',
      maxFeePerGas: 100_000_000n,
      maxPriorityFeePerGas: 0n,
    }),
  }),
  pgp: chain({
    slug: 'pgp',
    name: 'PGP',
    chainId: 860621,
    nativeSymbol: 'PGA',
    rpcUrl: 'https://pgpnode.pgachain.org',
    withdrawFunction: 'withdrawAllNative',
    withdrawalGasLimit: 40_000n,
    fetchOptions: Object.freeze({
      headers: Object.freeze({ origin: 'https://app.muskswap.club' }),
    }),
    evmVersion: 'paris',
    fee: Object.freeze({ type: 'legacy', gasPrice: 30_000_000_000n }),
  }),
  xlayer: chain({
    slug: 'xlayer',
    name: 'X Layer',
    chainId: 196,
    nativeSymbol: 'OKB',
    rpcUrl: 'https://rpc.xlayer.tech',
    withdrawFunction: 'withdrawAllNative',
    withdrawalGasLimit: 40_000n,
    fee: Object.freeze({
      type: 'eip1559',
      maxFeePerGas: 100_000_000n,
      maxPriorityFeePerGas: 1n,
    }),
  }),
});

export const HANDLER_MIGRATION_CHAIN_SLUGS = Object.freeze(
  Object.keys(CONFIGS),
);

export function getHandlerMigrationChain(slug) {
  const config = CONFIGS[slug];
  if (!config) {
    throw new Error(
      `Unsupported Handler migration chain: ${slug ?? '(missing)'}`,
    );
  }
  return config;
}
