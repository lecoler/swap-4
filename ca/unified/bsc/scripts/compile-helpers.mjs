import { execFileSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { getAddress, keccak256 } from 'viem';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTRACT_NAMES = ['PoolClassifierV1', 'TokenPriceLensV1', 'UnifiedTaxSimulatorV1'];
const SOURCE_NAMES = [...CONTRACT_NAMES.map((name) => `${name}.sol`), 'UnifiedV7Types.sol'];
export const COMPILER = Object.freeze({ version: '0.8.34', optimizerRuns: 200, viaIR: true, appendCBOR: false });

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function patchImmutables(runtimeHex, references, values) {
  const runtime = Buffer.from(runtimeHex, 'hex');
  for (const [id, locations] of Object.entries(references ?? {})) {
    const value = values[id];
    assert(value, `Missing immutable value for id ${id}`);
    const word = Buffer.from(getAddress(value).slice(2).padStart(64, '0'), 'hex');
    for (const location of locations) {
      assert(location.length === 32, `Unexpected immutable length ${location.length}`);
      word.copy(runtime, location.start);
    }
  }
  return `0x${runtime.toString('hex')}`;
}

export async function compileHelpers({ ownerAddress } = {}) {
  const sources = {};
  for (const name of SOURCE_NAMES) {
    sources[`ca/unified/bsc/${name}`] = { content: await readFile(path.join(ROOT, name), 'utf8') };
  }
  const input = {
    language: 'Solidity',
    sources,
    settings: {
      optimizer: { enabled: true, runs: COMPILER.optimizerRuns },
      viaIR: COMPILER.viaIR,
      metadata: { appendCBOR: COMPILER.appendCBOR },
      outputSelection: {
        '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object', 'evm.deployedBytecode.immutableReferences'] },
      },
    },
  };
  const stdout = execFileSync('cmd.exe', ['/d', '/s', '/c', `pnpm dlx solc@${COMPILER.version} --standard-json`], {
    input: JSON.stringify(input), encoding: 'utf8', maxBuffer: 96 * 1024 * 1024,
  });
  const output = JSON.parse(stdout.slice(stdout.indexOf('{')));
  for (const entry of output.errors ?? []) {
    if (entry.severity === 'error') throw new Error(entry.formattedMessage ?? entry.message);
  }
  const artifacts = {};
  for (const name of CONTRACT_NAMES) {
    const compiled = output.contracts?.[`ca/unified/bsc/${name}.sol`]?.[name];
    assert(compiled, `${name} artifact missing`);
    const creation = `0x${compiled.evm.bytecode.object}`;
    const runtimeTemplate = `0x${compiled.evm.deployedBytecode.object}`;
    const creationBytes = (creation.length - 2) / 2;
    const runtimeBytes = (runtimeTemplate.length - 2) / 2;
    assert(creationBytes <= 49_152, `${name} exceeds EIP-3860: ${creationBytes}`);
    assert(runtimeBytes < 24_576, `${name} exceeds EIP-170: ${runtimeBytes}`);
    let runtime = runtimeTemplate;
    const immutableReferences = compiled.evm.deployedBytecode.immutableReferences ?? {};
    if (Object.keys(immutableReferences).length > 0) {
      assert(ownerAddress, `${name} requires ownerAddress for final runtime hash`);
      const values = Object.fromEntries(Object.keys(immutableReferences).map((id) => [id, ownerAddress]));
      runtime = patchImmutables(compiled.evm.deployedBytecode.object, immutableReferences, values);
    }
    artifacts[name] = {
      contractName: name,
      abi: compiled.abi,
      creation,
      creationBytes,
      creationHash: keccak256(creation),
      runtime,
      runtimeBytes,
      runtimeHash: keccak256(runtime),
      runtimeTemplateHash: keccak256(runtimeTemplate),
      immutableReferences,
      sourceSha256: createHash('sha256').update(sources[`ca/unified/bsc/${name}.sol`].content).digest('hex'),
      compiler: COMPILER,
    };
  }
  return artifacts;
}

async function main() {
  const ownerIndex = process.argv.indexOf('--owner');
  const ownerAddress = ownerIndex >= 0 ? process.argv[ownerIndex + 1] : undefined;
  const artifacts = await compileHelpers({ ownerAddress });
  const outputDir = path.join(ROOT, 'artifacts');
  await mkdir(outputDir, { recursive: true });
  for (const [name, artifact] of Object.entries(artifacts)) {
    await writeFile(path.join(outputDir, `${name}.json`), `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
  }
  process.stdout.write(`${JSON.stringify({
    ok: true,
    contracts: Object.fromEntries(Object.entries(artifacts).map(([name, artifact]) => [name, {
      creationBytes: artifact.creationBytes,
      runtimeBytes: artifact.runtimeBytes,
      creationHash: artifact.creationHash,
      runtimeHash: artifact.runtimeHash,
    }])),
  }, null, 2)}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error('[compile-bsc-unified-helpers] failed');
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
