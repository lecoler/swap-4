import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile, compilerInput, compilerInputHash } from '../../robinhood/scripts/compile.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const options = { root: path.resolve(ROOT, '..'), directories: ['robinhood', 'shared', 'pgp'].map((d) => path.resolve(ROOT, '..', d)) };
const roots = ['SwapExecutor', 'FixedRouteQuoter', 'PathQuoter', 'TaxSimulator'].map((n) => `robinhood/${n}.sol`)
  .concat(['robinhood/adapters/UniswapV2Adapter.sol', 'pgp/TokenPriceLensPgp.sol', 'pgp/CandidatePoolsPgp.sol']);

// PGP supports Shanghai, but not transient storage or MCOPY. Compile only this
// chain's dependencies; keep the shared Cancun sources and other chains unchanged.
export function pgpCompilerInput(input) {
  const sources = {};
  function include(file) {
    if (sources[file]) return;
    let source = input.sources[file];if (!source) throw Error(`Missing PGP source: ${file}`);
    // Reuse the shared token/pair/factory mocks without importing Cancun-only V4 mocks.
    if (file === 'robinhood/test/Mocks.sol') source = { content: source.content.split('contract MockV4State')[0]
      .replace(/^import .*UniswapV4Adapter.*\r?\n/m, '') };
    sources[file] = { ...source };
    for (const match of source.content.matchAll(/import\s+(?:[^;]*?from\s+)?["']([^"']+)["']\s*;/g)) {
      include(path.posix.normalize(path.posix.join(path.posix.dirname(file), match[1])));
    }
  }
  roots.forEach(include);
  for (const file of Object.keys(input.sources).filter((f) => f.startsWith('pgp/test/'))) include(file);
  for (const file of ['robinhood/SwapExecutor.sol', 'robinhood/PathQuoter.sol', 'robinhood/adapters/AdapterBase.sol']) {
    if (!sources[file].content.includes(' transient ')) throw Error(`PGP storage transformation changed: ${file}`);
    sources[file].content = sources[file].content.replaceAll(' transient ', ' ');
  }
  const file = sources['robinhood/PathQuoter.sol'];
  const original = 'mcopy(add(body,32),add(envelope,36),mload(body))';
  if (!file.content.includes(original)) throw Error('PGP memory-copy transformation changed');
  file.content = file.content.replace(original, 'for { let i:=0 } lt(i,mload(body)) { i:=add(i,32) } { mstore(add(add(body,32),i),mload(add(add(envelope,36),i))) }');
  return { ...input, sources, settings: { ...input.settings, evmVersion: 'shanghai' } };
}
export const pgpSourceHash = async () => compilerInputHash(await compilerInput({ ...options, transformInput: pgpCompilerInput }));
export const compilePgp = (tests = false) => compile({ ...options, tests, transformInput: pgpCompilerInput });
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { artifacts } = await compilePgp();
  const canonical = await compile(options);
  artifacts.CanonicalSwapExecutor = canonical.artifacts.SwapExecutor;
  await fs.mkdir(path.join(ROOT, 'artifacts'), { recursive: true });
  for (const [name, value] of Object.entries(artifacts)) await fs.writeFile(path.join(ROOT, 'artifacts', name + '.json'), JSON.stringify(value, null, 2) + '\n');
  console.log(JSON.stringify(Object.fromEntries(Object.entries(artifacts).map(([n, a]) => [n, a.runtimeBytes]))));
}
