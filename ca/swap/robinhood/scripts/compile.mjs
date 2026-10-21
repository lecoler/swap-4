import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import solc from 'solc';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const COMPILER = { version: '0.8.34', evmVersion: 'cancun', optimizerRuns: 200, viaIR: true };
export async function compilerInput({ tests = false, root = ROOT, directories = [ROOT, path.join(ROOT, '..', 'shared')], transformInput } = {}) {
  if (!solc.version().startsWith(`${COMPILER.version}+`)) throw Error('Pinned solc version mismatch');
  const sources = {};
  async function collect(dir) {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      if (entry.isDirectory() && !['scripts', 'artifacts', 'deployments', 'test', 'node_modules'].includes(entry.name)) {
        await collect(path.join(dir, entry.name));
      } else if (entry.isFile() && entry.name.endsWith('.sol')) {
        const key = path.relative(root, path.join(dir, entry.name)).replaceAll('\\', '/');
        // Solidity normalizes imports that cross the source root (test/../../shared -> shared/).
        const sourceKey = key.startsWith('../shared/') ? key.slice(3) : key;
        sources[sourceKey] = { content: await fs.readFile(path.join(dir, entry.name), 'utf8') };
      }
    }
  }
  for (const directory of directories) {
    await collect(directory);
    if (tests && await fs.stat(path.join(directory, 'test')).then(s => s.isDirectory(), () => false)) await collect(path.join(directory, 'test'));
  }
  const input = { language: 'Solidity', sources, settings: {
    optimizer: { enabled: true, runs: COMPILER.optimizerRuns }, viaIR: COMPILER.viaIR,
    evmVersion: COMPILER.evmVersion, metadata: { appendCBOR: false },
    outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object', 'evm.deployedBytecode.immutableReferences', 'storageLayout'], '': ['ast'] } },
  } };
  return transformInput ? transformInput(input) : input;
}
export const compilerInputHash = (input) => createHash('sha256').update(JSON.stringify(input)).digest('hex');
export async function compile(options = {}) {
  const input = await compilerInput(options);
  const output = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = (output.errors ?? []).filter((e) => e.severity === 'error');
  if (errors.length) throw Error(errors.map((e) => e.formattedMessage).join('\n'));
  const artifacts = {};
  const sourceHash = compilerInputHash(input);
  for (const [file, contracts] of Object.entries(output.contracts)) for (const [name, c] of Object.entries(contracts)) {
    if (!c.evm?.bytecode?.object) continue;
    const size = c.evm.deployedBytecode.object.length / 2;
    if (!/(^|\/)test\//.test(file) && (size > 24576 || c.evm.bytecode.object.length / 2 > 49152)) {
      throw Error(`${name}: contract size limit exceeded (${size} runtime bytes)`);
    }
    artifacts[name] = { name, file, abi: c.abi, bytecode: `0x${c.evm.bytecode.object}`,
      runtime: `0x${c.evm.deployedBytecode.object}`, immutableReferences: c.evm.deployedBytecode.immutableReferences,
      storageLayout: c.storageLayout, sourceHash, compiler: { ...COMPILER, evmVersion: input.settings.evmVersion }, runtimeBytes: size };
  }
  return { artifacts, sources: output.sources };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { artifacts } = await compile();
  await fs.mkdir(path.join(ROOT, 'artifacts'), { recursive: true });
  for (const [name, artifact] of Object.entries(artifacts)) {
    await fs.writeFile(path.join(ROOT, 'artifacts', `${name}.json`), JSON.stringify(artifact, null, 2) + '\n');
    console.log(`${name}: ${artifact.runtimeBytes} runtime bytes`);
  }
}
