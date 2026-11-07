import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile, compilerInput, compilerInputHash } from '../../robinhood/scripts/compile.mjs';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const optionsFor = (options) => ({ ...options, root: path.resolve(ROOT, '..'), directories: ['robinhood', 'shared', 'bsc'].map((d) => path.resolve(ROOT, '..', d)),
  transformInput(input) {
    input.settings.remappings = ['SwapTypes.sol=robinhood/SwapTypes.sol'];
    return options.transformInput ? options.transformInput(input) : input;
  } });
export function compileBsc(options = {}) {
  return compile(optionsFor(options));
}
export async function bscSourceHashes() { return Promise.all([false, true].map(async (tests) => compilerInputHash(await compilerInput(optionsFor({ tests }))))); }
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { artifacts } = await compileBsc({ tests: process.argv.includes('--tests') });
  await fs.mkdir(path.join(ROOT, 'artifacts'), { recursive: true });
  for (const [name, artifact] of Object.entries(artifacts)) await fs.writeFile(path.join(ROOT, 'artifacts', name + '.json'), JSON.stringify(artifact, null, 2) + '\n');
  console.log(JSON.stringify(Object.fromEntries(Object.entries(artifacts).map(([k, v]) => [k, v.runtimeBytes]))));
}
