import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile, compilerInput, compilerInputHash } from '../../robinhood/scripts/compile.mjs';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const options = { root: path.resolve(ROOT, '..'), directories: ['robinhood', 'shared', 'xlayer'].map((d) => path.resolve(ROOT, '..', d)) };
export const xlayerSourceHash = async () => compilerInputHash(await compilerInput(options));
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { artifacts } = await compile(options);
  await fs.mkdir(path.join(ROOT, 'artifacts'), { recursive: true });
  for (const [name, artifact] of Object.entries(artifacts)) await fs.writeFile(path.join(ROOT, 'artifacts', name + '.json'), JSON.stringify(artifact, null, 2) + '\n');
  console.log(JSON.stringify(Object.fromEntries(Object.entries(artifacts).map(([k, v]) => [k, v.runtimeBytes]))));
}
