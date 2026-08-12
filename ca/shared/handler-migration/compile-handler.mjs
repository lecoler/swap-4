import { execFileSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import fs from 'node:fs';

import { getAddress, keccak256 } from 'viem';

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function patchOwner(compiled, ownerAddress) {
  const owner = getAddress(ownerAddress);
  const runtime = Buffer.from(compiled.evm.deployedBytecode.object, 'hex');
  const ownerWord = Buffer.from(owner.slice(2).padStart(64, '0'), 'hex');
  const references = Object.values(
    compiled.evm.deployedBytecode.immutableReferences ?? {},
  ).flat();
  assert(references.length > 0, 'Handler owner immutable reference missing');
  for (const reference of references) {
    assert(reference.length === 32, 'Unexpected Handler immutable length');
    ownerWord.copy(runtime, reference.start);
  }
  return `0x${runtime.toString('hex')}`;
}

export function compileHandlerCandidate(config, { ownerAddress } = {}) {
  const source = fs.readFileSync(config.sourceFile, 'utf8');
  const sourcePath = `ca/${config.slug}/Handler.sol`;
  const settings = {
    optimizer: { enabled: true, runs: config.compiler.optimizerRuns },
    viaIR: config.compiler.viaIR,
    metadata: { appendCBOR: config.compiler.appendCBOR },
    outputSelection: {
      '*': {
        '*': [
          'abi',
          'evm.bytecode.object',
          'evm.deployedBytecode.object',
          'evm.deployedBytecode.immutableReferences',
        ],
      },
    },
  };
  if (config.compiler.evmVersion) settings.evmVersion = config.compiler.evmVersion;
  const input = {
    language: 'Solidity',
    sources: { [sourcePath]: { content: source } },
    settings,
  };
  const output = execFileSync(
    'cmd.exe',
    [
      '/d',
      '/s',
      '/c',
      `pnpm dlx solc@${config.compiler.version} --standard-json`,
    ],
    {
      input: JSON.stringify(input),
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  const parsed = JSON.parse(output.slice(output.indexOf('{')));
  for (const entry of parsed.errors ?? []) {
    if (entry.severity === 'error') {
      throw new Error(entry.formattedMessage ?? entry.message);
    }
  }
  const compiled = parsed.contracts?.[sourcePath]?.Handler;
  assert(compiled, `${config.name} Handler artifact missing`);
  const creation = `0x${compiled.evm.bytecode.object}`;
  const runtimeTemplate = `0x${compiled.evm.deployedBytecode.object}`;
  const runtimeBytes = (runtimeTemplate.length - 2) / 2;
  assert(runtimeBytes > 0, `${config.name} Handler runtime is empty`);
  assert(
    runtimeBytes < 24_576,
    `${config.name} Handler runtime exceeds EIP-170: ${runtimeBytes}`,
  );
  const runtime = ownerAddress ? patchOwner(compiled, ownerAddress) : null;
  return {
    abi: compiled.abi,
    creation,
    creationBytes: (creation.length - 2) / 2,
    creationHash: keccak256(creation),
    runtime,
    runtimeBytes,
    runtimeHash: runtime ? keccak256(runtime) : null,
    runtimeTemplateHash: keccak256(runtimeTemplate),
    sourceSha256: createHash('sha256').update(source).digest('hex'),
    compiler: config.compiler,
  };
}
