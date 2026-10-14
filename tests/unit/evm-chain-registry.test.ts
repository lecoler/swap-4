import { existsSync, readFileSync } from 'node:fs';
import { dirname, extname, relative, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { EVM_CHAIN_DESCRIPTORS } from '../../src/config/evm-chains';
import {
  loadEvmChainRegistration,
  preloadEvmChainProfileChunk,
} from '../../src/ecosystems/evm/config/chain-registry';

interface StaticDependencyGraph {
  files: Set<string>;
  externalSpecifiers: Set<string>;
}

function isTypeOnlyImport(node: ts.ImportDeclaration): boolean {
  const clause = node.importClause;
  if (!clause) return false;
  if (clause.isTypeOnly) return true;
  if (clause.name || !clause.namedBindings || ts.isNamespaceImport(clause.namedBindings)) return false;
  return clause.namedBindings.elements.every((element) => element.isTypeOnly);
}

function isTypeOnlyExport(node: ts.ExportDeclaration): boolean {
  if (node.isTypeOnly) return true;
  return Boolean(
    node.exportClause
    && ts.isNamedExports(node.exportClause)
    && node.exportClause.elements.every((element) => element.isTypeOnly),
  );
}

function getRuntimeStaticSpecifiers(filePath: string): string[] {
  const source = ts.createSourceFile(
    filePath,
    readFileSync(filePath, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  return source.statements.flatMap((statement) => {
    if (ts.isImportDeclaration(statement) && !isTypeOnlyImport(statement)) {
      return ts.isStringLiteral(statement.moduleSpecifier) ? [statement.moduleSpecifier.text] : [];
    }
    if (ts.isExportDeclaration(statement) && statement.moduleSpecifier && !isTypeOnlyExport(statement)) {
      return ts.isStringLiteral(statement.moduleSpecifier) ? [statement.moduleSpecifier.text] : [];
    }
    return [];
  });
}

function resolveRelativeModule(fromFile: string, specifier: string): string {
  const unresolved = resolve(dirname(fromFile), specifier);
  const withoutJsExtension = unresolved.replace(/\.js$/, '');
  const candidates = extname(unresolved)
    ? [unresolved, withoutJsExtension, `${withoutJsExtension}.ts`, `${withoutJsExtension}.tsx`]
    : [
        `${unresolved}.ts`,
        `${unresolved}.tsx`,
        resolve(unresolved, 'index.ts'),
        resolve(unresolved, 'index.tsx'),
      ];
  const resolvedFile = candidates.find((candidate) => existsSync(candidate));
  if (!resolvedFile) throw new Error(`Cannot resolve ${specifier} from ${fromFile}`);
  return resolvedFile;
}

function buildStaticDependencyGraph(entryPath: string): StaticDependencyGraph {
  const graph: StaticDependencyGraph = {
    files: new Set(),
    externalSpecifiers: new Set(),
  };
  const pending = [resolve(process.cwd(), entryPath)];

  while (pending.length) {
    const filePath = pending.pop();
    if (!filePath || graph.files.has(filePath)) continue;
    graph.files.add(filePath);
    for (const specifier of getRuntimeStaticSpecifiers(filePath)) {
      if (!specifier.startsWith('.')) {
        graph.externalSpecifiers.add(specifier);
        continue;
      }
      pending.push(resolveRelativeModule(filePath, specifier));
    }
  }
  return graph;
}

function normalizedProjectPaths(files: Set<string>): string[] {
  return [...files].map((filePath) => relative(process.cwd(), filePath).replace(/\\/g, '/'));
}

describe('lazy typed EVM chain registry', () => {
  it('loads all production EVM registrations independently with their actual capabilities', async () => {
    const [bsc, base, ethereum, arbitrum, pgp, xlayer, robinhood] = await Promise.all([
      loadEvmChainRegistration(56),
      loadEvmChainRegistration(8453),
      loadEvmChainRegistration(1),
      loadEvmChainRegistration(42161),
      loadEvmChainRegistration(860621),
      loadEvmChainRegistration(196),
      loadEvmChainRegistration(4663),
    ]);

    expect(bsc).toMatchObject({
      core: {
        descriptor: EVM_CHAIN_DESCRIPTORS[0],
        nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
        wrappedNative: {
          symbol: 'WBNB',
          address: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
          decimals: 18,
        },
        rpcPolicy: { endpointSource: 'rpc-json' },
        capabilities: {
          routeFi: true,
          handler: 'legacy',
          poolDetection: true,
          internalPools: ['fourmeme', 'flap', 'openfour', 'cheese'],
          marketFallback: 'strict-pair',
        },
      },
      loaders: {
        gas: expect.any(Function),
        handlerProfile: expect.any(Function),
        handlerStrategy: expect.any(Function),
        liquidity: expect.any(Function),
        routeFi: expect.any(Function),
        selection: expect.any(Function),
        tokens: expect.any(Function),
      },
    });
    expect(base).toMatchObject({
      core: {
        descriptor: EVM_CHAIN_DESCRIPTORS[1],
        nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
        wrappedNative: {
          symbol: 'WETH',
          address: '0x4200000000000000000000000000000000000006',
          decimals: 18,
        },
        rpcPolicy: { endpointSource: 'rpc-json' },
        capabilities: {
          routeFi: true,
          handler: 'internal-anchor',
          poolDetection: true,
          internalPools: [],
          marketFallback: 'highest-volume',
        },
      },
      loaders: {
        gas: expect.any(Function),
        handlerProfile: expect.any(Function),
        handlerStrategy: expect.any(Function),
        liquidity: expect.any(Function),
        routeFi: expect.any(Function),
        selection: expect.any(Function),
        tokens: expect.any(Function),
      },
    });
    expect(ethereum).toMatchObject({
      core: {
        descriptor: EVM_CHAIN_DESCRIPTORS[2],
        nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
        wrappedNative: {
          symbol: 'WETH',
          address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
          decimals: 18,
        },
        rpcPolicy: { endpointSource: 'rpc-json' },
        capabilities: {
          routeFi: true,
          handler: 'internal-anchor',
          poolDetection: true,
          selectionFailurePolicy: 'block',
          internalPools: [],
          marketFallback: 'highest-volume',
        },
      },
      loaders: {
        gas: expect.any(Function),
        handlerProfile: expect.any(Function),
        handlerStrategy: expect.any(Function),
        liquidity: expect.any(Function),
        routeFi: expect.any(Function),
        selection: expect.any(Function),
        tokens: expect.any(Function),
      },
    });
    expect(arbitrum).toMatchObject({
      core: {
        descriptor: EVM_CHAIN_DESCRIPTORS[3],
        nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
        expectedBlockTimeMs: 250,
        wrappedNative: {
          symbol: 'WETH',
          address: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
          decimals: 18,
        },
        rpcPolicy: { endpointSource: 'rpc-json' },
        capabilities: {
          routeFi: true,
          handler: 'internal-anchor',
          poolDetection: true,
          internalPools: [],
          marketFallback: 'highest-volume',
        },
      },
      loaders: {
        gas: expect.any(Function),
        handlerProfile: expect.any(Function),
        handlerStrategy: expect.any(Function),
        liquidity: expect.any(Function),
        routeFi: expect.any(Function),
        selection: expect.any(Function),
        tokens: expect.any(Function),
      },
    });
    expect(pgp).toMatchObject({
      core: {
        descriptor: EVM_CHAIN_DESCRIPTORS[4],
        nativeCurrency: { name: 'PGA', symbol: 'PGA', decimals: 18 },
        expectedBlockTimeMs: 3_000,
        wrappedNative: {
          symbol: 'WPGA',
          address: '0x1369a5f999618607bB0bb92892Ef69e2233F88f8',
          decimals: 18,
        },
        rpcPolicy: { endpointSource: 'rpc-json' },
        capabilities: {
          routeFi: true,
          handler: 'internal-anchor',
          poolDetection: true,
          selectionFailurePolicy: 'block',
          internalPools: [],
          marketFallback: 'strict-pair',
          riskDetection: false,
          kline: false,
          currentPrice: true,
        },
      },
      loaders: {
        gas: expect.any(Function),
        handlerProfile: expect.any(Function),
        handlerStrategy: expect.any(Function),
        liquidity: expect.any(Function),
        routeFi: expect.any(Function),
        selection: expect.any(Function),
        tokens: expect.any(Function),
      },
    });
    expect(xlayer).toMatchObject({
      core: {
        descriptor: EVM_CHAIN_DESCRIPTORS[5],
        nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
        expectedBlockTimeMs: 1_000,
        wrappedNative: {
          symbol: 'WOKB',
          address: '0xe538905cf8410324e03A5A23C1c177a474D59b2b',
          decimals: 18,
        },
        rpcPolicy: { endpointSource: 'rpc-json' },
        capabilities: {
          routeFi: true,
          handler: 'internal-anchor',
          poolDetection: true,
          selectionFailurePolicy: 'block',
          internalPools: [],
          marketFallback: 'strict-pair',
          riskDetection: true,
          kline: true,
          currentPrice: true,
        },
      },
      loaders: {
        gas: expect.any(Function),
        handlerProfile: expect.any(Function),
        handlerStrategy: expect.any(Function),
        liquidity: expect.any(Function),
        routeFi: expect.any(Function),
        selection: expect.any(Function),
        tokens: expect.any(Function),
        tokenPrices: expect.any(Function),
      },
    });
    expect(robinhood).toMatchObject({
      core: {
        descriptor: EVM_CHAIN_DESCRIPTORS[6],
        nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
        expectedBlockTimeMs: 100,
        wrappedNative: {
          symbol: 'WETH',
          address: '0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73',
          decimals: 18,
        },
        rpcPolicy: { endpointSource: 'rpc-json' },
        capabilities: {
          routeFi: true,
          handler: 'internal-anchor',
          poolDetection: true,
          selectionFailurePolicy: 'block',
          internalPools: [],
          marketFallback: 'highest-volume',
          riskDetection: true,
          kline: true,
          currentPrice: true,
        },
      },
      loaders: {
        gas: expect.any(Function),
        handlerProfile: expect.any(Function),
        handlerStrategy: expect.any(Function),
        liquidity: expect.any(Function),
        routeFi: expect.any(Function),
        selection: expect.any(Function),
        tokens: expect.any(Function),
        tokenPrices: expect.any(Function),
      },
    });
    await expect(bsc.loaders.selection()).resolves.toMatchObject({
      buildPoolSelectionPlan: expect.any(Function),
      resolvePoolSelection: expect.any(Function),
    });
    await expect(base.loaders.selection()).resolves.toMatchObject({
      buildPoolSelectionPlan: expect.any(Function),
      resolvePoolSelection: expect.any(Function),
    });
    await expect(ethereum.loaders.selection()).resolves.toMatchObject({
      buildPoolSelectionPlan: expect.any(Function),
      resolvePoolSelection: expect.any(Function),
    });
    await expect(arbitrum.loaders.selection()).resolves.toMatchObject({
      buildPoolSelectionPlan: expect.any(Function),
      resolvePoolSelection: expect.any(Function),
    });
    await expect(pgp.loaders.selection()).resolves.toMatchObject({
      buildPoolSelectionPlan: expect.any(Function),
      resolvePoolSelection: expect.any(Function),
    });
    await expect(xlayer.loaders.selection()).resolves.toMatchObject({
      buildPoolSelectionPlan: expect.any(Function),
      resolvePoolSelection: expect.any(Function),
    });
    await expect(robinhood.loaders.selection()).resolves.toMatchObject({
      buildPoolSelectionPlan: expect.any(Function),
      resolvePoolSelection: expect.any(Function),
    });
  });

  it('rejects unknown and non-selectable chains without a BSC fallback', async () => {
    await expect(loadEvmChainRegistration(97)).rejects.toThrow('Unsupported selectable EVM chain 97');
    await expect(preloadEvmChainProfileChunk(97)).rejects.toThrow('Unsupported selectable EVM chain 97');
  });

  it('preloads only selectable chain profile chunks', async () => {
    await expect(Promise.all([
      preloadEvmChainProfileChunk(56),
      preloadEvmChainProfileChunk(8453),
      preloadEvmChainProfileChunk(1),
      preloadEvmChainProfileChunk(42161),
      preloadEvmChainProfileChunk(860621),
      preloadEvmChainProfileChunk(196),
      preloadEvmChainProfileChunk(4663),
    ])).resolves.toHaveLength(7);
  });

  it('keeps profile evaluation free from viem and heavy feature configuration', () => {
    const entries = [
      'src/ecosystems/evm/config/chain-registry.ts',
      'src/ecosystems/evm/config/chain-feature-profiles.ts',
      'src/ecosystems/evm/config/registrations/bsc.ts',
      'src/ecosystems/evm/config/registrations/base.ts',
      'src/ecosystems/evm/config/registrations/ethereum.ts',
      'src/ecosystems/evm/config/registrations/arbitrum.ts',
      'src/ecosystems/evm/config/registrations/pgp.ts',
      'src/ecosystems/evm/config/registrations/xlayer.ts',
      'src/ecosystems/evm/config/registrations/robinhood.ts',
    ];
    const forbiddenPath = /(?:\/abi(?:\/|\.|-)|\/client(?:\/|\.|-)|rpc-nodes|common-tokens|\/config\/profiles\/|\/features\/liquidity\/config\/)/;

    for (const entry of entries) {
      const graph = buildStaticDependencyGraph(entry);
      expect([...graph.externalSpecifiers], entry).not.toContain('viem');
      expect(normalizedProjectPaths(graph.files).filter((filePath) => forbiddenPath.test(filePath)), entry).toEqual([]);
    }
  });

  it('keeps each feature profile evaluation current-chain-only and runtime-free', () => {
    const profileEntries = [
      'src/ecosystems/evm/config/profiles/bsc/gas.ts',
      'src/ecosystems/evm/config/profiles/bsc/tokens.ts',
      'src/ecosystems/evm/config/profiles/bsc/routefi.ts',
      'src/ecosystems/evm/config/profiles/bsc/handler.ts',
      'src/ecosystems/evm/config/profiles/bsc/liquidity.ts',
      'src/ecosystems/evm/config/profiles/base/gas.ts',
      'src/ecosystems/evm/config/profiles/base/tokens.ts',
      'src/ecosystems/evm/config/profiles/base/routefi.ts',
      'src/ecosystems/evm/config/profiles/base/handler.ts',
      'src/ecosystems/evm/config/profiles/base/liquidity.ts',
      'src/ecosystems/evm/config/profiles/ethereum/gas.ts',
      'src/ecosystems/evm/config/profiles/ethereum/tokens.ts',
      'src/ecosystems/evm/config/profiles/ethereum/routefi.ts',
      'src/ecosystems/evm/config/profiles/ethereum/handler.ts',
      'src/ecosystems/evm/config/profiles/ethereum/liquidity.ts',
      'src/ecosystems/evm/config/profiles/arbitrum/gas.ts',
      'src/ecosystems/evm/config/profiles/arbitrum/tokens.ts',
      'src/ecosystems/evm/config/profiles/arbitrum/routefi.ts',
      'src/ecosystems/evm/config/profiles/arbitrum/handler.ts',
      'src/ecosystems/evm/config/profiles/arbitrum/liquidity.ts',
      'src/ecosystems/evm/config/profiles/pgp/gas.ts',
      'src/ecosystems/evm/config/profiles/pgp/tokens.ts',
      'src/ecosystems/evm/config/profiles/pgp/routefi.ts',
      'src/ecosystems/evm/config/profiles/pgp/handler.ts',
      'src/ecosystems/evm/config/profiles/pgp/liquidity.ts',
      'src/ecosystems/evm/config/profiles/xlayer/gas.ts',
      'src/ecosystems/evm/config/profiles/xlayer/tokens.ts',
      'src/ecosystems/evm/config/profiles/xlayer/routefi.ts',
      'src/ecosystems/evm/config/profiles/xlayer/handler.ts',
      'src/ecosystems/evm/config/profiles/xlayer/liquidity.ts',
      'src/ecosystems/evm/config/profiles/robinhood/gas.ts',
      'src/ecosystems/evm/config/profiles/robinhood/tokens.ts',
      'src/ecosystems/evm/config/profiles/robinhood/routefi.ts',
      'src/ecosystems/evm/config/profiles/robinhood/handler.ts',
      'src/ecosystems/evm/config/profiles/robinhood/liquidity.ts',
    ];
    const chainProfileNames = [
      'bsc',
      'base',
      'ethereum',
      'arbitrum',
      'pgp',
      'xlayer',
      'robinhood',
    ];

    for (const entry of profileEntries) {
      const graph = buildStaticDependencyGraph(entry);
      const files = normalizedProjectPaths(graph.files);
      expect([...graph.externalSpecifiers], entry).not.toContain('viem');
      expect(files.filter((filePath) => /\/abi(?:\/|\.|-)|\/client(?:\/|\.|-)|rpc-nodes/.test(filePath)), entry).toEqual([]);
      const currentChain = chainProfileNames.find((chainName) => entry.includes(`/profiles/${chainName}/`));
      expect(currentChain, entry).toBeDefined();
      for (const otherChain of chainProfileNames.filter((chainName) => chainName !== currentChain)) {
        expect(
          files.filter((filePath) => filePath.includes(`/profiles/${otherChain}/`)),
          `${entry} must not statically load ${otherChain}`,
        ).toEqual([]);
      }
    }
  });

  it('keeps the BSC Unified quote and submit entrypoints independent from legacy RouteFi runtime state', () => {
    const entries = [
      'src/ecosystems/evm/domains/unified/versions/single-plan-v7/quote-source.ts',
      'src/ecosystems/evm/features/swap/page/unified-selection-display-rate.ts',
      'src/ecosystems/evm/features/swap/modes/unified/submit.ts',
    ];
    const forbiddenRuntimeFiles = [
      '/domains/routefi/onchain/config.ts',
      '/domains/routefi/onchain/quote-rpc-client.ts',
      '/domains/routefi/onchain/submit-precheck.ts',
      '/domains/routefi/onchain/batch-submit.ts',
      '/domains/routefi/onchain/submit-tracking.ts',
      '/domains/quotes/cache/routefi-route-cache.ts',
    ];

    for (const entry of entries) {
      const files = normalizedProjectPaths(buildStaticDependencyGraph(entry).files);
      for (const forbiddenFile of forbiddenRuntimeFiles) {
        expect(files.some((filePath) => filePath.endsWith(forbiddenFile)), `${entry} -> ${forbiddenFile}`).toBe(false);
      }
    }
  });

  it('keeps all chain profiles outside the production registry static graph', () => {
    const registryFiles = normalizedProjectPaths(
      buildStaticDependencyGraph('src/ecosystems/evm/config/chain-registry.ts').files,
    );

    expect(
      registryFiles.filter((filePath) => filePath.includes('/config/profiles/')),
    ).toEqual([]);
  });

  it('does not cross-load chain-specific static dependencies', () => {
    const bscFiles = normalizedProjectPaths(
      buildStaticDependencyGraph('src/ecosystems/evm/config/registrations/bsc.ts').files,
    );
    const baseFiles = normalizedProjectPaths(
      buildStaticDependencyGraph('src/ecosystems/evm/config/registrations/base.ts').files,
    );
    const ethereumFiles = normalizedProjectPaths(
      buildStaticDependencyGraph('src/ecosystems/evm/config/registrations/ethereum.ts').files,
    );
    const arbitrumFiles = normalizedProjectPaths(
      buildStaticDependencyGraph('src/ecosystems/evm/config/registrations/arbitrum.ts').files,
    );
    const pgpFiles = normalizedProjectPaths(
      buildStaticDependencyGraph('src/ecosystems/evm/config/registrations/pgp.ts').files,
    );
    const xlayerFiles = normalizedProjectPaths(
      buildStaticDependencyGraph('src/ecosystems/evm/config/registrations/xlayer.ts').files,
    );
    const robinhoodFiles = normalizedProjectPaths(
      buildStaticDependencyGraph('src/ecosystems/evm/config/registrations/robinhood.ts').files,
    );

    expect(
      baseFiles.filter((filePath) => (
        /\/registrations\/(?:bsc|ethereum|arbitrum|pgp|xlayer|robinhood)\.ts$/.test(filePath)
        || /handler-(?:detect|pool-types)/.test(filePath)
        || /\/domains\/quotes\/internal\//.test(filePath)
        || /\/features\/liquidity\/config\/(?:pancake|fstswap)\.ts$/.test(filePath)
      )),
    ).toEqual([]);
    expect(
      bscFiles.filter((filePath) => (
        /\/registrations\/(?:base|ethereum|arbitrum|pgp|xlayer|robinhood)\.ts$/.test(filePath)
        || /internal-anchor/.test(filePath)
        || /\/domains\/market\//.test(filePath)
      )),
    ).toEqual([]);
    expect(
      ethereumFiles.filter((filePath) => (
        /\/registrations\/(?:bsc|base|arbitrum|pgp|xlayer|robinhood)\.ts$/.test(filePath)
        || /handler-(?:detect|pool-types)/.test(filePath)
        || /\/domains\/quotes\/internal\//.test(filePath)
        || /\/features\/liquidity\/config\/(?:pancake|fstswap)\.ts$/.test(filePath)
      )),
    ).toEqual([]);
    expect(
      arbitrumFiles.filter((filePath) => (
        /\/registrations\/(?:bsc|base|ethereum|pgp|xlayer|robinhood)\.ts$/.test(filePath)
        || /handler-(?:detect|pool-types)/.test(filePath)
        || /\/domains\/quotes\/internal\//.test(filePath)
        || /\/features\/liquidity\/config\/(?:pancake|fstswap)\.ts$/.test(filePath)
      )),
    ).toEqual([]);
    expect(
      pgpFiles.filter((filePath) => (
        /\/registrations\/(?:bsc|base|ethereum|arbitrum|xlayer|robinhood)\.ts$/.test(filePath)
        || /handler-(?:detect|pool-types)/.test(filePath)
        || /\/domains\/quotes\/internal\//.test(filePath)
        || /\/features\/liquidity\/config\/(?:pancake|fstswap)\.ts$/.test(filePath)
      )),
    ).toEqual([]);
    expect(
      xlayerFiles.filter((filePath) => (
        /\/registrations\/(?:bsc|base|ethereum|arbitrum|pgp|robinhood)\.ts$/.test(filePath)
        || /handler-(?:detect|pool-types)/.test(filePath)
        || /\/domains\/quotes\/internal\//.test(filePath)
        || /\/features\/liquidity\/config\/(?:pancake|fstswap)\.ts$/.test(filePath)
      )),
    ).toEqual([]);
    expect(
      robinhoodFiles.filter((filePath) => (
        /\/registrations\/(?:bsc|base|ethereum|arbitrum|pgp|xlayer)\.ts$/.test(filePath)
        || /handler-(?:detect|pool-types)/.test(filePath)
        || /\/domains\/quotes\/internal\//.test(filePath)
        || /\/features\/liquidity\/config\/(?:pancake|fstswap)\.ts$/.test(filePath)
      )),
    ).toEqual([]);
  });

  it('keeps the shared RouteFi-only selection capability free from BSC detection and internal-pool modules', () => {
    const routeFiOnlySelectionFiles = normalizedProjectPaths(
      buildStaticDependencyGraph(
        'src/ecosystems/evm/features/swap/orchestration/chain-capabilities/routefi-only-selection-capability.ts',
      ).files,
    );
    const bscSelectionFiles = normalizedProjectPaths(
      buildStaticDependencyGraph(
        'src/ecosystems/evm/features/swap/orchestration/chain-capabilities/bsc-selection-capability.ts',
      ).files,
    );

    expect(
      routeFiOnlySelectionFiles.filter((filePath) => (
        /handler-(?:detect|pool-types)/.test(filePath)
        || /\/domains\/quotes\/internal\//.test(filePath)
        || /internal-raised-tokens/.test(filePath)
        || /\/features\/liquidity\/config\/(?:pancake|fstswap)\.ts$/.test(filePath)
      )),
    ).toEqual([]);
    expect(bscSelectionFiles.some((filePath) => /handler-pool-types\.ts$/.test(filePath))).toBe(true);
  });
});
