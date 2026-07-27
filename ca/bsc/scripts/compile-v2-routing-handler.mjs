import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { keccak256 } from 'viem';

const ROOT = process.cwd();
const REPOSITORY_SOURCE_PATH = 'ca/bsc/V2RoutingHandler.sol';
const ARTIFACT_SOURCE_NAME = 'V2RoutingHandler.sol';
const SOURCE_FILE = path.join(ROOT, REPOSITORY_SOURCE_PATH);
const DEPLOYMENT_FILE = path.join(
  ROOT,
  'ca/bsc/deployments/bsc-v2-routing-handler-mainnet.json',
);
const EXPECTED_METHODS = [
  'getV2TokenUsdPrices((address,(address,uint8),(address,uint8)[])[])',
  'quoteBestV2Route((uint8,address,address,address,address,uint256,uint16,bool,bool,address[]))',
  'quoteV2Path((uint8,address,uint256,uint16,address[]))',
];

function compileV2RoutingHandler() {
  const input = {
    language: 'Solidity',
    sources: {
      [ARTIFACT_SOURCE_NAME]: {
        content: fs.readFileSync(SOURCE_FILE, 'utf8'),
      },
    },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      viaIR: true,
      outputSelection: {
        '*': {
          '': ['ast'],
          '*': [
            'abi',
            'metadata',
            'storageLayout',
            'evm.bytecode',
            'evm.deployedBytecode',
            'evm.methodIdentifiers',
          ],
        },
      },
    },
  };
  const output = execFileSync(
    'cmd.exe',
    ['/d', '/s', '/c', 'pnpm dlx solc@0.8.34 --standard-json'],
    {
      input: JSON.stringify(input),
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  const jsonStart = output.indexOf('{');
  if (jsonStart < 0) throw new Error('solc did not return standard JSON');
  const parsed = JSON.parse(output.slice(jsonStart));
  for (const entry of parsed.errors ?? []) {
    const message = entry.formattedMessage ?? entry.message;
    if (entry.severity === 'error') throw new Error(message);
    console.warn(message);
  }
  const artifact =
    parsed.contracts?.[ARTIFACT_SOURCE_NAME]?.V2RoutingHandler;
  if (!artifact) throw new Error('V2RoutingHandler artifact is missing');
  return artifact;
}

function validateArtifact(artifact) {
  const methods = Object.keys(artifact.evm.methodIdentifiers).sort();
  const expected = [...EXPECTED_METHODS].sort();
  if (JSON.stringify(methods) !== JSON.stringify(expected)) {
    throw new Error(
      `unexpected external ABI: ${JSON.stringify(artifact.evm.methodIdentifiers)}`,
    );
  }
  const runtimeBytes = artifact.evm.deployedBytecode.object.length / 2;
  if (runtimeBytes > 23_500) {
    throw new Error(
      `V2RoutingHandler runtime ${runtimeBytes} bytes exceeds the 23,500-byte release gate`,
    );
  }
  if (runtimeBytes >= 24_576) {
    throw new Error(
      `V2RoutingHandler runtime ${runtimeBytes} bytes exceeds EIP-170`,
    );
  }
  const result = {
    abi: artifact.abi,
    creationBytecode: `0x${artifact.evm.bytecode.object}`,
    deployedBytecode: `0x${artifact.evm.deployedBytecode.object}`,
    methodIdentifiers: artifact.evm.methodIdentifiers,
    creationBytes: artifact.evm.bytecode.object.length / 2,
    runtimeBytes,
    metadata: artifact.metadata,
  };
  if (
    fs.existsSync(DEPLOYMENT_FILE)
    && process.env.SKIP_V2_DEPLOYMENT_RECORD_CHECK !== '1'
  ) {
    const deployment = JSON.parse(fs.readFileSync(DEPLOYMENT_FILE, 'utf8'));
    const sourceSha256 = createHash('sha256')
      .update(fs.readFileSync(SOURCE_FILE))
      .digest('hex');
    const abiSha256 = createHash('sha256')
      .update(JSON.stringify(artifact.abi))
      .digest('hex');
    const mismatches = [
      ['sourcePath', deployment.sourcePath, REPOSITORY_SOURCE_PATH],
      [
        'artifactSourceName',
        deployment.artifactSourceName,
        ARTIFACT_SOURCE_NAME,
      ],
      ['contractName', deployment.contractName, 'V2RoutingHandler'],
      ['abiVersion', deployment.abiVersion, 'v2-routing-v1'],
      ['sourceSha256', deployment.sourceSha256, sourceSha256],
      ['abiSha256', deployment.abiSha256, abiSha256],
      ['creation bytes', deployment.creationBytecode?.bytes, result.creationBytes],
      [
        'creation hash',
        deployment.creationBytecode?.keccak256,
        keccak256(result.creationBytecode),
      ],
      ['runtime bytes', deployment.runtimeBytecode?.bytes, result.runtimeBytes],
      [
        'runtime hash',
        deployment.runtimeBytecode?.keccak256,
        keccak256(result.deployedBytecode),
      ],
    ].filter(([, actual, expectedValue]) => actual !== expectedValue);
    if (mismatches.length > 0) {
      throw new Error(
        `candidate deployment record mismatch: ${mismatches
          .map(([label, actual, expectedValue]) =>
            `${label}=${actual} (expected ${expectedValue})`)
          .join(', ')}`,
      );
    }
  }
  return result;
}

export function compileAndValidateV2RoutingHandler() {
  return validateArtifact(compileV2RoutingHandler());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const artifact = compileAndValidateV2RoutingHandler();
  console.log(
    JSON.stringify(
      {
        source: REPOSITORY_SOURCE_PATH,
        artifactSourceName: ARTIFACT_SOURCE_NAME,
        contract: 'V2RoutingHandler',
        compiler: '0.8.34',
        optimizer: { enabled: true, runs: 200 },
        viaIR: true,
        creationBytes: artifact.creationBytes,
        runtimeBytes: artifact.runtimeBytes,
        methodIdentifiers: artifact.methodIdentifiers,
      },
      null,
      2,
    ),
  );
}
