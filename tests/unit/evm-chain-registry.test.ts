import { existsSync, readFileSync } from 'node:fs';
import { dirname, extname, relative, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { EVM_CHAIN_DESCRIPTORS } from '../../src/config/evm-chains';
import { loadEvmChainRegistration } from '../../src/ecosystems/evm/config/chain-registry';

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
  it('loads BSC and Base registrations independently with their actual capabilities', async () => {
    const [bsc, base] = await Promise.all([
      loadEvmChainRegistration(56),
      loadEvmChainRegistration(8453),
    ]);

    expect(bsc).toEqual({
      core: {
        descriptor: EVM_CHAIN_DESCRIPTORS[0],
        capabilities: {
          routeFi: true,
          handler: 'legacy',
          poolDetection: true,
          internalPools: ['fourmeme', 'flap', 'openfour'],
          marketFallback: 'strict-pair',
        },
      },
      loaders: {
        handler: expect.any(Function),
        selection: expect.any(Function),
      },
    });
    expect(base).toEqual({
      core: {
        descriptor: EVM_CHAIN_DESCRIPTORS[1],
        capabilities: {
          routeFi: true,
          handler: 'route-aware',
          poolDetection: false,
          internalPools: [],
          marketFallback: 'highest-volume',
        },
      },
      loaders: {
        handler: expect.any(Function),
        selection: expect.any(Function),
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
  });

  it('rejects unknown and non-selectable chains without a BSC fallback', async () => {
    await expect(loadEvmChainRegistration(1)).rejects.toThrow('Unsupported selectable EVM chain 1');
    await expect(loadEvmChainRegistration(97)).rejects.toThrow('Unsupported selectable EVM chain 97');
  });

  it('keeps profile evaluation free from viem and heavy feature configuration', () => {
    const entries = [
      'src/ecosystems/evm/config/chain-registry.ts',
      'src/ecosystems/evm/config/registrations/bsc.ts',
      'src/ecosystems/evm/config/registrations/base.ts',
    ];
    const forbiddenPath = /(?:\/abi(?:\/|\.|-)|\/client(?:\/|\.|-)|rpc-nodes|common-tokens|\/features\/liquidity\/config\/)/;

    for (const entry of entries) {
      const graph = buildStaticDependencyGraph(entry);
      expect([...graph.externalSpecifiers], entry).not.toContain('viem');
      expect(normalizedProjectPaths(graph.files).filter((filePath) => forbiddenPath.test(filePath)), entry).toEqual([]);
    }
  });

  it('does not cross-load chain-specific static dependencies', () => {
    const bscFiles = normalizedProjectPaths(
      buildStaticDependencyGraph('src/ecosystems/evm/config/registrations/bsc.ts').files,
    );
    const baseFiles = normalizedProjectPaths(
      buildStaticDependencyGraph('src/ecosystems/evm/config/registrations/base.ts').files,
    );

    expect(
      baseFiles.filter((filePath) => (
        /\/registrations\/bsc\.ts$/.test(filePath)
        || /handler-(?:detect|pool-types)/.test(filePath)
        || /\/domains\/quotes\/internal\//.test(filePath)
        || /\/features\/liquidity\/config\/(?:pancake|fstswap)\.ts$/.test(filePath)
      )),
    ).toEqual([]);
    expect(
      bscFiles.filter((filePath) => (
        /\/registrations\/base\.ts$/.test(filePath)
        || /route-aware/.test(filePath)
        || /\/domains\/market\//.test(filePath)
      )),
    ).toEqual([]);
  });

  it('keeps the Base selection capability free from BSC detection and internal-pool modules', () => {
    const baseSelectionFiles = normalizedProjectPaths(
      buildStaticDependencyGraph(
        'src/ecosystems/evm/features/swap/orchestration/chain-capabilities/base-selection-capability.ts',
      ).files,
    );
    const bscSelectionFiles = normalizedProjectPaths(
      buildStaticDependencyGraph(
        'src/ecosystems/evm/features/swap/orchestration/chain-capabilities/bsc-selection-capability.ts',
      ).files,
    );

    expect(
      baseSelectionFiles.filter((filePath) => (
        /handler-(?:detect|pool-types)/.test(filePath)
        || /\/domains\/quotes\/internal\//.test(filePath)
        || /internal-raised-tokens/.test(filePath)
        || /\/features\/liquidity\/config\/(?:pancake|fstswap)\.ts$/.test(filePath)
      )),
    ).toEqual([]);
    expect(bscSelectionFiles.some((filePath) => /handler-pool-types\.ts$/.test(filePath))).toBe(true);
  });
});
