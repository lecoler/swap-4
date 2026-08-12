import { execFileSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { getAddress, keccak256 } from 'viem';

export const ROBINHOOD_HANDLER_COMPILER = Object.freeze({
  version: '0.8.34',
  optimizerRuns: 200,
  viaIR: true,
  appendCBOR: false,
});

const DEFAULT_CONTRACT_FILE = path.join(
  process.cwd(),
  'ca',
  'robinhood',
  'Handler.sol',
);
const SOURCE_PATH = 'ca/robinhood/Handler.sol';

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

export function patchHandlerOwnerImmutable(compiled, ownerAddress) {
  const owner = getAddress(ownerAddress);
  const bytes = Buffer.from(compiled.evm.deployedBytecode.object, 'hex');
  const encodedOwner = Buffer.from(owner.slice(2).padStart(64, '0'), 'hex');
  const references = Object.values(
    compiled.evm.deployedBytecode.immutableReferences ?? {},
  ).flat();
  assert(references.length > 0, 'Handler owner immutable reference missing');
  for (const reference of references) {
    assert(
      reference.length === 32,
      `Unexpected Handler immutable reference length: ${reference.length}`,
    );
    encodedOwner.copy(bytes, reference.start);
  }
  return `0x${bytes.toString('hex')}`;
}

export function compileRobinhoodHandler({
  contractFile = DEFAULT_CONTRACT_FILE,
  ownerAddress,
} = {}) {
  const source = fs.readFileSync(contractFile, 'utf8');
  const input = {
    language: 'Solidity',
    sources: {
      [SOURCE_PATH]: { content: source },
    },
    settings: {
      optimizer: {
        enabled: true,
        runs: ROBINHOOD_HANDLER_COMPILER.optimizerRuns,
      },
      viaIR: ROBINHOOD_HANDLER_COMPILER.viaIR,
      metadata: {
        appendCBOR: ROBINHOOD_HANDLER_COMPILER.appendCBOR,
      },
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
    },
  };
  const output = execFileSync(
    'cmd.exe',
    [
      '/d',
      '/s',
      '/c',
      `pnpm dlx solc@${ROBINHOOD_HANDLER_COMPILER.version} --standard-json`,
    ],
    {
      input: JSON.stringify(input),
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  const parsed = JSON.parse(output.slice(output.indexOf('{')));
  for (const entry of parsed.errors ?? []) {
    const line = entry.formattedMessage ?? entry.message;
    if (entry.severity === 'error') throw new Error(line);
  }
  const contract = parsed.contracts?.[SOURCE_PATH]?.Handler;
  assert(contract, 'Compiled Robinhood Handler artifact is missing');
  const creation = `0x${contract.evm.bytecode.object}`;
  const runtimeTemplate = `0x${contract.evm.deployedBytecode.object}`;
  const runtimeBytes = (runtimeTemplate.length - 2) / 2;
  assert(runtimeBytes > 0, 'Compiled Robinhood Handler runtime is empty');
  assert(
    runtimeBytes < 24_576,
    `Robinhood Handler runtime exceeds EIP-170: ${runtimeBytes} bytes`,
  );
  const runtime = ownerAddress
    ? patchHandlerOwnerImmutable(contract, ownerAddress)
    : null;
  return {
    abi: contract.abi,
    compiled: contract,
    creation,
    creationBytes: (creation.length - 2) / 2,
    creationHash: keccak256(creation),
    runtime,
    runtimeBytes,
    runtimeHash: runtime ? keccak256(runtime) : null,
    runtimeTemplateHash: keccak256(runtimeTemplate),
    sourceSha256: createHash('sha256').update(source).digest('hex'),
    compiler: ROBINHOOD_HANDLER_COMPILER,
  };
}
