import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import {
  createPublicClient,
  decodeFunctionResult,
  defineChain,
  encodeFunctionData,
  http,
} from 'viem';

const COMPILER_VERSION = '0.8.34';
const TEST_CALLER = '0x000000000000000000000000000000000000a11c';
const TEST_HARNESS = '0x000000000000000000000000000000000000beef';
const STANDARD_HARNESS = path.join(
  process.cwd(),
  'ca',
  'shared',
  'test',
  'HandlerPriceV2ValidationHarness.sol',
);
const BSC_HARNESS = path.join(
  process.cwd(),
  'ca',
  'shared',
  'test',
  'BscHandlerPriceV2ValidationHarness.sol',
);

const CANDIDATES = Object.freeze([
  {
    slug: 'bsc',
    name: 'BSC',
    chainId: 56,
    nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
    rpcUrl: 'https://bsc-dataseed.binance.org',
    anchor: null,
    harnessFile: BSC_HARNESS,
    harnessName: 'BscHandlerPriceV2ValidationHarness',
  },
  {
    slug: 'base',
    name: 'Base',
    chainId: 8453,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrl: 'https://mainnet.base.org',
    anchor: '0x4200000000000000000000000000000000000006',
    harnessFile: STANDARD_HARNESS,
    harnessName: 'HandlerPriceV2ValidationHarness',
  },
  {
    slug: 'ethereum',
    name: 'Ethereum',
    chainId: 1,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrl: 'https://ethereum-rpc.publicnode.com',
    anchor: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
    harnessFile: STANDARD_HARNESS,
    harnessName: 'HandlerPriceV2ValidationHarness',
  },
  {
    slug: 'arbitrum',
    name: 'Arbitrum One',
    chainId: 42161,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrl: 'https://arb1.arbitrum.io/rpc',
    anchor: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
    harnessFile: STANDARD_HARNESS,
    harnessName: 'HandlerPriceV2ValidationHarness',
  },
  {
    slug: 'pgp',
    name: 'PGP',
    chainId: 860621,
    nativeCurrency: { name: 'PGA', symbol: 'PGA', decimals: 18 },
    rpcUrl: 'https://pgpnode.pgachain.org',
    anchor: '0x1369a5f999618607bB0bb92892Ef69e2233F88f8',
    harnessFile: STANDARD_HARNESS,
    harnessName: 'HandlerPriceV2ValidationHarness',
    evmVersion: 'paris',
    fetchOptions: { headers: { origin: 'https://app.muskswap.club' } },
  },
  {
    slug: 'xlayer',
    name: 'X Layer',
    chainId: 196,
    nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
    rpcUrl: 'https://rpc.xlayer.tech',
    anchor: '0xe538905cf8410324e03A5A23C1c177a474D59b2b',
    harnessFile: STANDARD_HARNESS,
    harnessName: 'HandlerPriceV2ValidationHarness',
  },
]);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function sanitizeError(error) {
  const message = error instanceof Error ? error.message : String(error);
  return message
    .replace(/https?:\/\/\S+/giu, '[redacted-url]')
    .replace(/0x[0-9a-fA-F]{128,}/gu, '[redacted-calldata]');
}

function compileCandidate(candidate) {
  const handlerSource = fs.readFileSync(
    path.join(process.cwd(), 'ca', candidate.slug, 'Handler.sol'),
    'utf8',
  );
  const harnessSource = fs.readFileSync(candidate.harnessFile, 'utf8');
  const input = {
    language: 'Solidity',
    sources: {
      'Handler.sol': { content: handlerSource },
      'HandlerPriceV2ValidationHarness.sol': { content: harnessSource },
    },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      viaIR: true,
      ...(candidate.evmVersion ? { evmVersion: candidate.evmVersion } : {}),
      metadata: { appendCBOR: false },
      outputSelection: {
        '*': {
          '*': [
            'abi',
            'evm.bytecode.object',
            'evm.deployedBytecode.object',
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
      `pnpm dlx solc@${COMPILER_VERSION} --standard-json`,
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
  const handler = parsed.contracts?.['Handler.sol']?.Handler;
  const harness = parsed.contracts?.['HandlerPriceV2ValidationHarness.sol']?.[
    candidate.harnessName
  ];
  assert(handler, `${candidate.name} Handler artifact missing`);
  assert(harness, `${candidate.name} price V2 harness artifact missing`);
  const runtimeBytes = handler.evm.deployedBytecode.object.length / 2;
  assert(runtimeBytes > 0, `${candidate.name} Handler runtime is empty`);
  assert(
    runtimeBytes < 24_576,
    `${candidate.name} Handler runtime exceeds EIP-170: ${runtimeBytes}`,
  );
  const priceFunction = handler.abi.find(
    (entry) => entry.type === 'function' && entry.name === 'getTokenPricesV2',
  );
  assert(priceFunction, `${candidate.name} getTokenPricesV2 ABI missing`);
  const resultComponents = priceFunction.outputs?.[0]?.components ?? [];
  assert(
    resultComponents.some(
      (component) => component.name === 'priceUsdMantissa' && component.type === 'uint256',
    ),
    `${candidate.name} V2 mantissa ABI mismatch`,
  );
  assert(
    resultComponents.some(
      (component) => component.name === 'priceUsdExponent10' && component.type === 'int32',
    ),
    `${candidate.name} V2 exponent ABI mismatch`,
  );
  return { handler, harness, runtimeBytes };
}

async function validateRuntime(candidate, compiled) {
  const chain = defineChain({
    id: candidate.chainId,
    name: candidate.name,
    nativeCurrency: candidate.nativeCurrency,
    rpcUrls: { default: { http: [candidate.rpcUrl] } },
  });
  const client = createPublicClient({
    chain,
    transport: http(candidate.rpcUrl, {
      batch: false,
      retryCount: 0,
      timeout: 30_000,
      fetchOptions: candidate.fetchOptions,
    }),
  });
  const actualChainId = await client.getChainId();
  assert(
    actualChainId === candidate.chainId,
    `${candidate.name} RPC chain mismatch: ${actualChainId}`,
  );
  const abi = compiled.harness.abi;
  {
    const probeArgs = candidate.anchor ? [candidate.anchor] : [];
    const probeData = encodeFunctionData({
      abi,
      functionName: 'probe',
      args: probeArgs,
    });
    const probeResult = await client.call({
      account: TEST_CALLER,
      to: TEST_HARNESS,
      data: probeData,
      gas: 15_000_000n,
      stateOverride: [{
        address: TEST_HARNESS,
        code: `0x${compiled.harness.evm.deployedBytecode.object}`,
      }],
    });
    assert(probeResult.data, `${candidate.name} price V2 probe returned no data`);
    const [status, source, mantissa, exponent10, anchorStatus = 1] = decodeFunctionResult({
      abi,
      functionName: 'probe',
      data: probeResult.data,
    });
    assert(
      status === 1 && source === 3 && mantissa > 0n && exponent10 < -18,
      `${candidate.name} V2 low-price probe mismatch: ${status}/${source}/${mantissa}/${exponent10}; anchor=${anchorStatus}`,
    );
  }
  const args = candidate.anchor ? [candidate.anchor] : [];
  const data = encodeFunctionData({ abi, functionName: 'runAll', args });
  const result = await client.call({
    account: TEST_CALLER,
    to: TEST_HARNESS,
    data,
    gas: 15_000_000n,
    stateOverride: [{
      address: TEST_HARNESS,
      code: `0x${compiled.harness.evm.deployedBytecode.object}`,
    }],
  });
  assert(result.data, `${candidate.name} price V2 harness returned no data`);
  const passed = decodeFunctionResult({
    abi,
    functionName: 'runAll',
    data: result.data,
  });
  assert(passed === true, `${candidate.name} price V2 harness returned false`);
}

async function main() {
  for (const candidate of CANDIDATES) {
    const compiled = compileCandidate(candidate);
    await validateRuntime(candidate, compiled);
    console.log(
      `${candidate.name}: V2 ABI, EIP-170 (${compiled.runtimeBytes} bytes), decimals=0 ultra-low price, batch isolation, and legacy fallback: ok`,
    );
  }
  console.log('No environment file, signing, deployment, funding, or transaction broadcast used.');
}

try {
  await main();
} catch (error) {
  console.error(`Handler price V2 candidate validation failed: ${sanitizeError(error)}`);
  process.exitCode = 1;
}
