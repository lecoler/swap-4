import fs from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { NAMES } from '../robinhood/scripts/validate-chain.mjs';
import { TAX_SAMPLE } from './evm-deployment.mjs';
import { AGGREGATOR_ABI_REVISION_PREFIX } from '../../../src/ecosystems/evm/domains/swap-aggregator/abi/version.ts';

export async function verifyFrontendAbi(artifacts) {
  const files = { SwapExecutor: 'SwapExecutor', CandidatePools: 'CandidatePools', FixedRouteQuoter: 'FixedRouteQuoter', PathQuoter: 'PathQuoter' };
  const clean = (value) => Array.isArray(value) ? value.map(clean) : value && typeof value === 'object'
    ? Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'internalType').map(([key, v]) => [key, clean(v)])) : value;
  for (const [name, file] of Object.entries(files)) {
    const module = await import(`../../../src/ecosystems/evm/domains/swap-aggregator/abi/${file}.ts`);
    const expected = Object.values(module).find(Array.isArray);
    for (const entry of expected.filter((e) => e.type === 'function')) {
      const match = artifacts[name].abi.find((e) => e.type === 'function' && e.name === entry.name);
      if (JSON.stringify(clean(entry)) !== JSON.stringify(clean(match))) throw Error(`Frontend ABI mismatch: ${name}.${entry.name}`);
    }
  }
}

export async function generateFrontend(profile) {
  const { chainId, slug, artifacts: loadArtifacts } = profile, prefix = slug.toUpperCase();
  const file = new URL('deployments/' + slug + '-production-v1.json', profile.directory);
  const manifest = JSON.parse(await fs.readFile(file, 'utf8'));
  const artifacts = await loadArtifacts();
  await verifyFrontendAbi(artifacts);
  if (manifest.chainId !== chainId || manifest.status !== 'complete' || !manifest.verifiedAt
    || manifest.sourceHash !== artifacts.SwapExecutor.sourceHash
    || Object.values(manifest.deployments).some((record) => record.status !== 'confirmed')) throw Error('Verified deployment required');
  const contracts = (names) => Object.fromEntries(names.map((name) => [name, manifest.contracts[name]]));
  const core = { chainId, revision: manifest.revision, abiRevision: AGGREGATOR_ABI_REVISION_PREFIX, contracts: contracts(NAMES), poolSnapshots: true, snapshotPages: true, identitySnapshots: true };
  const market = { chainId, executor: core.contracts.SwapExecutor, revision: `${manifest.revision}-markets`,
    contracts: contracts(['MarketLens', 'PoolClassifier', 'TokenPriceLens']) };
  const poolAbi = JSON.stringify(artifacts.TokenPriceLens.abi);
  if (poolAbi.includes('"name":"parameters"')) market.poolParameters = true;
  profile.frontend?.({ core, market, contracts: manifest.contracts });
  const tax = { chainId, revision: `${manifest.revision}-tax`, address: manifest.contracts.TaxSimulator,
    executor: core.contracts.SwapExecutor, quoter: core.contracts.FixedRouteQuoter, nativeSampleAmount: TAX_SAMPLE.toString() };
  const source = `// Generated from verified ca/swap/${slug}/deployments/${slug}-production-v1.json.
import type { AggregatorDeployment } from '../types';
import type { MarketDeployment } from '../market-types';
import type { TaxSimulatorDeployment } from '../tax-simulator-config';

export const ${prefix}_AGGREGATOR_DEPLOYMENT: AggregatorDeployment = ${JSON.stringify(core, null, 2)};
export const ${prefix}_MARKET_DEPLOYMENT: MarketDeployment = ${JSON.stringify(market, null, 2)};
export const ${prefix}_TAX_SIMULATOR_DEPLOYMENT: TaxSimulatorDeployment = ${JSON.stringify(tax, null, 2)};
`;
  const target = new URL('../../../src/ecosystems/evm/domains/swap-aggregator/deployments/' + slug + '.ts', import.meta.url);
  await fs.writeFile(target, source);
  execFileSync(process.execPath, [fileURLToPath(new URL('../../../node_modules/eslint/bin/eslint.js', import.meta.url)),
    fileURLToPath(target), '--fix', '--quiet'], { stdio: 'inherit' });
  console.log(slug + ' verified deployment mappings generated.');

}
