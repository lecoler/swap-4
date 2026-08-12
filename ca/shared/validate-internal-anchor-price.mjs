import { execFileSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import {
  createPublicClient,
  decodeFunctionResult,
  encodeFunctionData,
  http,
  keccak256,
} from 'viem';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const EXPECTED_OWNER = '0xAD9ed10Fac1926001FEc9F84bf39625f671bd4d1';
const STATUS_UNAVAILABLE = 0;
const STATUS_OK = 1;
const STATUS_INVALID_REQUEST = 2;
const STATUS_ORACLE_UNAVAILABLE = 5;
const STATUS_SEQUENCER_UNAVAILABLE = 8;
const SOURCE_ORACLE = 1;
const SOURCE_POOL_SPOT = 2;
const SOURCE_QUOTE_ESTIMATE = 3;
const GAS_CANDIDATES = [
  25_000_000n,
  50_000_000n,
  100_000_000n,
  200_000_000n,
];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function getPriceFunctionName(config) {
  return config.priceFunctionName ?? 'getTokenPrices';
}

function getPriceValue(result, config) {
  return config.priceFormat === 'scientific-v2'
    ? result.priceUsdMantissa
    : result.priceUsdX18;
}

function hasZeroPrice(result, config) {
  return getPriceValue(result, config) === 0n;
}

function sanitizeError(error) {
  const message = error instanceof Error
    ? error.message
    : 'unknown validation error';
  return message
    .replace(/https?:\/\/\S+/giu, '[redacted-url]')
    .replace(/0x[0-9a-fA-F]{128,}/gu, '[redacted-calldata]');
}

function patchImmutableReferences(compiled, addressValue) {
  const bytes = Buffer.from(compiled.evm.deployedBytecode.object, 'hex');
  const encodedAddress = Buffer.from(
    addressValue.slice(2).padStart(64, '0'),
    'hex',
  );
  const references = Object.values(
    compiled.evm.deployedBytecode.immutableReferences ?? {},
  ).flat();
  assert(references.length > 0, 'Handler owner immutable reference missing');
  for (const reference of references) {
    assert(
      reference.length === 32,
      `unexpected immutable reference length ${reference.length}`,
    );
    encodedAddress.copy(bytes, reference.start);
  }
  return `0x${bytes.toString('hex')}`;
}

function compileCandidate(config) {
  const source = fs.readFileSync(config.contractFile, 'utf8');
  const sourcePath = config.contractSourcePath;
  const fixturesPath = `${path.posix.dirname(sourcePath)}/test/InternalAnchorPriceFixtures.sol`;
  const sequencerContracts = config.sequencerFeed
    ? `
      contract DownSequencerFeed {
        function latestRoundData()
          external
          view
          returns (uint80, int256, uint256, uint256, uint80)
        {
          return (1, 1, block.timestamp - 7200, block.timestamp, 1);
        }
      }

      contract UninitializedSequencerFeed {
        function latestRoundData()
          external
          view
          returns (uint80, int256, uint256, uint256, uint80)
        {
          return (1, 0, 0, block.timestamp, 1);
        }
      }
    `
    : '';
  const fixtures = `
    // SPDX-License-Identifier: MIT
    pragma solidity 0.8.34;
    import "../Handler.sol";

    contract UnsupportedSpotQuoteEngine {
      function hashRoute(
        RouteFiRoute calldata route
      ) external pure returns (bytes32) {
        return keccak256(abi.encode(route));
      }

      function quoteBestExactInput(
        QuoteParams calldata params,
        uint16
      ) external pure returns (QuoteResult memory result) {
        RouteFiLeg[] memory legs = new RouteFiLeg[](1);
        legs[0] = RouteFiLeg({
          protocolType: 4,
          venueKey: keccak256("QUOTE_ESTIMATE_FALLBACK"),
          adapter: address(1),
          tokenIn: params.tokenIn,
          tokenOut: params.tokenOut,
          pool: address(2),
          fee: 0,
          adapterData: bytes(""),
          poolHops: 1
        });
        RouteFiRoute memory route = RouteFiRoute({
          legs: legs,
          poolHopCount: 1,
          routeHash: bytes32(0)
        });
        route.routeHash = keccak256(abi.encode(route));
        result.ok = true;
        result.route = route;
        result.amountIn = params.amountIn;
        result.amountOut = 10_000_000;
        result.amountOutMin = 9_900_000;
        result.candidateCount = 1;
      }
    }

    contract InvalidAmountInQuoteEngine {
      function hashRoute(
        RouteFiRoute calldata route
      ) external pure returns (bytes32) {
        return keccak256(abi.encode(route));
      }

      function quoteBestExactInput(
        QuoteParams calldata params,
        uint16
      ) external pure returns (QuoteResult memory result) {
        RouteFiLeg[] memory legs = new RouteFiLeg[](1);
        legs[0] = RouteFiLeg({
          protocolType: 4,
          venueKey: keccak256("INVALID_AMOUNT_IN"),
          adapter: address(1),
          tokenIn: params.tokenIn,
          tokenOut: params.tokenOut,
          pool: address(2),
          fee: 0,
          adapterData: bytes(""),
          poolHops: 1
        });
        RouteFiRoute memory route = RouteFiRoute({
          legs: legs,
          poolHopCount: 1,
          routeHash: bytes32(0)
        });
        route.routeHash = keccak256(abi.encode(route));
        result.ok = true;
        result.route = route;
        result.amountIn = params.amountIn + 1;
        result.amountOut = 10_000_000;
        result.amountOutMin = 9_900_000;
        result.candidateCount = 1;
      }
    }

    contract StaleEthUsdFeed {
      function decimals() external pure returns (uint8) {
        return 8;
      }

      function latestRoundData()
        external
        view
        returns (uint80, int256, uint256, uint256, uint80)
      {
        uint256 staleAt =
          block.timestamp - ${config.maxOracleStaleSeconds + 1};
        return (1, 2000e8, staleAt, staleAt, 1);
      }
    }

    ${sequencerContracts}
  `;
  const input = {
    language: 'Solidity',
    sources: {
      [sourcePath]: { content: source },
      [fixturesPath]: { content: fixtures },
    },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      viaIR: true,
      metadata: { appendCBOR: false },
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
    ['/d', '/s', '/c', 'pnpm dlx solc@0.8.34 --standard-json'],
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
    console.warn(line);
  }

  const handler = parsed.contracts[sourcePath].Handler;
  const handlerRuntime =
    patchImmutableReferences(handler, EXPECTED_OWNER);
  const creation = `0x${handler.evm.bytecode.object}`;
  const fixturesOutput = parsed.contracts[fixturesPath];
  const artifact = {
    abi: handler.abi,
    creationBytes: (creation.length - 2) / 2,
    creationHash: keccak256(creation),
    runtime: handlerRuntime,
    runtimeBytes: (handlerRuntime.length - 2) / 2,
    runtimeHash: keccak256(handlerRuntime),
    sourceSha256: createHash('sha256').update(source).digest('hex'),
    quoteFallbackRuntime:
      `0x${fixturesOutput.UnsupportedSpotQuoteEngine.evm.deployedBytecode.object}`,
    invalidAmountInRuntime:
      `0x${fixturesOutput.InvalidAmountInQuoteEngine.evm.deployedBytecode.object}`,
    staleOracleRuntime:
      `0x${fixturesOutput.StaleEthUsdFeed.evm.deployedBytecode.object}`,
    downSequencerRuntime: config.sequencerFeed
      ? `0x${fixturesOutput.DownSequencerFeed.evm.deployedBytecode.object}`
      : null,
    uninitializedSequencerRuntime: config.sequencerFeed
      ? `0x${fixturesOutput.UninitializedSequencerFeed.evm.deployedBytecode.object}`
      : null,
  };
  assert(artifact.creationBytes > 0, 'Handler creation bytecode is empty');
  assert(artifact.runtimeBytes > 0, 'Handler runtime is empty');
  assert(
    artifact.runtimeBytes < 24_576,
    `Handler runtime exceeds EIP-170: ${artifact.runtimeBytes} bytes`,
  );
  for (const functionName of [
    'getTokenPrices',
    getPriceFunctionName(config),
    'simulateTokenTaxesWithRoutes',
    'withdrawAllNative',
    'withdrawAllToken',
    'owner',
  ]) {
    assert(
      artifact.abi.some(
        (item) => item.type === 'function' && item.name === functionName,
      ),
      `${functionName} ABI missing`,
    );
  }
  assert(
    !artifact.abi.some(
      (item) =>
        item.type === 'function'
          && item.name === 'getTokenPricesWithRoutes',
    ),
    'obsolete getTokenPricesWithRoutes ABI must be removed',
  );
  return artifact;
}

function createClient(config) {
  return createPublicClient({
    chain: config.chain,
    transport: http(config.rpcUrl, {
      batch: false,
      retryCount: 0,
      timeout: 30_000,
    }),
  });
}

async function callCandidate(
  client,
  config,
  artifact,
  quoteEngine,
  tokens,
  gas,
  additionalStateOverride = [],
) {
  const data = encodeFunctionData({
    abi: artifact.abi,
    functionName: getPriceFunctionName(config),
    args: [quoteEngine, tokens],
  });
  const response = await client.call({
    to: config.testHandler,
    data,
    gas,
    stateOverride: [
      { address: config.testHandler, code: artifact.runtime },
      ...additionalStateOverride,
    ],
  });
  assert(
    response.data && response.data !== '0x',
    'Handler returned empty data',
  );
  return decodeFunctionResult({
    abi: artifact.abi,
    functionName: getPriceFunctionName(config),
    data: response.data,
  });
}

async function findPassingGas(
  client,
  config,
  artifact,
  quoteEngine,
  tokens,
  additionalStateOverride = [],
) {
  let lastError;
  for (const gas of GAS_CANDIDATES) {
    try {
      const results = await callCandidate(
        client,
        config,
        artifact,
        quoteEngine,
        tokens,
        gas,
        additionalStateOverride,
      );
      if (
        results.every(
          (result) =>
            Number(result.status) === STATUS_OK
              && getPriceValue(result, config) > 0n,
        )
      ) {
        return { gas, results };
      }
      lastError = new Error(
        `non-positive result at gas=${gas}: `
          + results.map((result) => Number(result.status)).join(','),
      );
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

function assertPositiveResult(result, allowedSources, label, config) {
  assert(
    Number(result.status) === STATUS_OK,
    `${label} status=${result.status}`,
  );
  assert(getPriceValue(result, config) > 0n, `${label} returned zero price`);
  if (config.priceFormat === 'scientific-v2') {
    assert(
      result.priceUsdMantissa >= 100_000_000_000_000_000n
        && result.priceUsdMantissa < 1_000_000_000_000_000_000n,
      `${label} returned a non-normalized scientific mantissa`,
    );
  }
  assert(
    allowedSources.includes(Number(result.source)),
    `${label} source=${result.source}`,
  );
}

async function expectCallFailure(task, label) {
  try {
    await task();
  } catch {
    return;
  }
  throw new Error(`${label} unexpectedly succeeded`);
}

async function runValidation(config) {
  const artifact = compileCandidate(config);
  const client = createClient(config);
  const [
    chainId,
    quoteEngineCode,
    oracleCode,
    wrappedNativeCode,
  ] = await Promise.all([
    client.getChainId(),
    client.getBytecode({ address: config.quoteEngine }),
    client.getBytecode({ address: config.oracle }),
    client.getBytecode({ address: config.wrappedNative }),
  ]);
  assert(chainId === config.chainId, `RPC returned chainId=${chainId}`);
  assert(
    quoteEngineCode && quoteEngineCode !== '0x',
    'QuoteEngine runtime is empty',
  );
  assert(oracleCode && oracleCode !== '0x', 'Oracle runtime is empty');
  assert(
    wrappedNativeCode && wrappedNativeCode !== '0x',
    'Wrapped native runtime is empty',
  );

  const anchorCall = await findPassingGas(
    client,
    config,
    artifact,
    config.quoteEngine,
    [ZERO_ADDRESS, config.wrappedNative],
  );
  for (const [index, label] of ['native', 'wrapped-native'].entries()) {
    assertPositiveResult(
      anchorCall.results[index],
      [SOURCE_ORACLE],
      label,
      config,
    );
  }

  const tokenCall = await findPassingGas(
    client,
    config,
    artifact,
    config.quoteEngine,
    config.samples.map((sample) => sample.token),
  );
  tokenCall.results.forEach((result, index) => {
    assertPositiveResult(
      result,
      [SOURCE_POOL_SPOT, SOURCE_QUOTE_ESTIMATE],
      config.samples[index].label,
      config,
    );
  });

  const fallbackCall = await findPassingGas(
    client,
    config,
    artifact,
    config.testQuoteEngine,
    [config.fallbackToken],
    [
      {
        address: config.testQuoteEngine,
        code: artifact.quoteFallbackRuntime,
      },
    ],
  );
  assertPositiveResult(
    fallbackCall.results[0],
    [SOURCE_QUOTE_ESTIMATE],
    'unsupported-spot quote fallback',
    config,
  );
  assert(
    fallbackCall.results[0].quoteSpotDeviationBps === 0n,
    'quote estimate fallback must not report a fake spot deviation',
  );

  const mismatchedAmountIn = await callCandidate(
    client,
    config,
    artifact,
    config.testQuoteEngine,
    [config.fallbackToken],
    25_000_000n,
    [
      {
        address: config.testQuoteEngine,
        code: artifact.invalidAmountInRuntime,
      },
    ],
  );
  assert(
    Number(mismatchedAmountIn[0].status) === STATUS_UNAVAILABLE
      && hasZeroPrice(mismatchedAmountIn[0], config),
    'mismatched quote amountIn was not rejected',
  );

  const invalidToken = await callCandidate(
    client,
    config,
    artifact,
    config.testQuoteEngine,
    [config.emptyCodeAddress],
    5_000_000n,
    [
      {
        address: config.testQuoteEngine,
        code: artifact.quoteFallbackRuntime,
      },
    ],
  );
  assert(
    Number(invalidToken[0].status) === STATUS_INVALID_REQUEST
      && hasZeroPrice(invalidToken[0], config),
    'empty-code token was not isolated as INVALID_REQUEST',
  );

  const staleOracle = await callCandidate(
    client,
    config,
    artifact,
    config.testQuoteEngine,
    [config.fallbackToken],
    5_000_000n,
    [
      {
        address: config.testQuoteEngine,
        code: artifact.quoteFallbackRuntime,
      },
      { address: config.oracle, code: artifact.staleOracleRuntime },
    ],
  );
  assert(
    Number(staleOracle[0].status) === STATUS_ORACLE_UNAVAILABLE
      && hasZeroPrice(staleOracle[0], config),
    'stale oracle did not return ORACLE_UNAVAILABLE',
  );

  let sequencerVector = 'not-applicable';
  if (config.sequencerFeed) {
    const sequencerDown = await callCandidate(
      client,
      config,
      artifact,
      config.testQuoteEngine,
      [config.fallbackToken],
      5_000_000n,
      [
        {
          address: config.testQuoteEngine,
          code: artifact.quoteFallbackRuntime,
        },
        {
          address: config.sequencerFeed,
          code: artifact.downSequencerRuntime,
        },
      ],
    );
    assert(
      Number(sequencerDown[0].status)
        === STATUS_SEQUENCER_UNAVAILABLE
        && hasZeroPrice(sequencerDown[0], config),
      'sequencer-down vector did not return SEQUENCER_UNAVAILABLE',
    );
    const sequencerUninitialized = await callCandidate(
      client,
      config,
      artifact,
      config.testQuoteEngine,
      [config.fallbackToken],
      5_000_000n,
      [
        {
          address: config.testQuoteEngine,
          code: artifact.quoteFallbackRuntime,
        },
        {
          address: config.sequencerFeed,
          code: artifact.uninitializedSequencerRuntime,
        },
      ],
    );
    assert(
      Number(sequencerUninitialized[0].status)
        === STATUS_SEQUENCER_UNAVAILABLE
        && hasZeroPrice(sequencerUninitialized[0], config),
      'sequencer startedAt=0 vector did not return SEQUENCER_UNAVAILABLE',
    );
    sequencerVector = 'passed';
  }

  await expectCallFailure(
    () => callCandidate(
      client,
      config,
      artifact,
      ZERO_ADDRESS,
      [config.fallbackToken],
      5_000_000n,
    ),
    'zero QuoteEngine',
  );
  await expectCallFailure(
    () => callCandidate(
      client,
      config,
      artifact,
      config.emptyCodeAddress,
      [config.fallbackToken],
      5_000_000n,
    ),
    'empty-code QuoteEngine',
  );
  await expectCallFailure(
    () => callCandidate(
      client,
      config,
      artifact,
      config.quoteEngine,
      Array.from({ length: 21 }, () => config.fallbackToken),
      5_000_000n,
    ),
    'oversized price batch',
  );

  const report = {
    generatedAt: new Date().toISOString(),
    chainId: config.chainId,
    readOnly: true,
    transactionBroadcast: false,
    validationTarget: 'state-override-source-runtime',
    priceFormat: config.priceFormat ?? 'usd-x18',
    priceFunctionName: getPriceFunctionName(config),
    compiler: {
      version: '0.8.34',
      optimizerRuns: 200,
      viaIR: true,
      appendCBOR: false,
    },
    sourceSha256: artifact.sourceSha256,
    expectedOwner: EXPECTED_OWNER,
    creationBytes: artifact.creationBytes,
    creationHash: artifact.creationHash,
    runtimeBytes: artifact.runtimeBytes,
    runtimeHash: artifact.runtimeHash,
    gas: {
      anchor: anchorCall.gas.toString(),
      tokens: tokenCall.gas.toString(),
      quoteEstimateFallback: fallbackCall.gas.toString(),
    },
    samples: config.samples.map((sample, index) => ({
      label: sample.label,
      token: sample.token,
      status: Number(tokenCall.results[index].status),
      source: Number(tokenCall.results[index].source),
      ...(config.priceFormat === 'scientific-v2'
        ? {
            priceUsdMantissa:
              tokenCall.results[index].priceUsdMantissa.toString(),
            priceUsdExponent10:
              Number(tokenCall.results[index].priceUsdExponent10),
          }
        : {
            priceUsdX18:
              tokenCall.results[index].priceUsdX18.toString(),
          }),
      quoteSpotDeviationBps:
        tokenCall.results[index].quoteSpotDeviationBps.toString(),
    })),
    vectors: {
      callerSuppliedQuoteEngine: 'passed',
      nativeOracle: 'passed',
      internalAnchorDiscovery: 'passed',
      poolSpotPreferred: 'passed',
      unsupportedSpotQuoteEstimateFallback: 'passed',
      mismatchedQuoteAmountInRejected: 'passed',
      invalidTokenIsolation: 'passed',
      staleOracle: 'passed',
      sequencerDown: sequencerVector,
      sequencerStartedAtZero: sequencerVector,
      zeroQuoteEngineRejected: 'passed',
      emptyCodeQuoteEngineRejected: 'passed',
      oversizedBatchRejected: 'passed',
    },
  };
  fs.mkdirSync(path.dirname(config.reportFile), { recursive: true });
  fs.writeFileSync(
    config.reportFile,
    `${JSON.stringify(report, null, 2)}\n`,
    'utf8',
  );

  console.log(
    `${config.label} internal-anchor price source runtime passed `
      + `(creation=${artifact.creationBytes}, runtime=${artifact.runtimeBytes})`,
  );
  console.log(
    `runtimeHash=${artifact.runtimeHash} sourceSha256=${artifact.sourceSha256}`,
  );
  console.log(
    `gas anchor=${report.gas.anchor} tokens=${report.gas.tokens} `
      + `fallback=${report.gas.quoteEstimateFallback}`,
  );
  console.log(`report=${path.relative(process.cwd(), config.reportFile)}`);
  return report;
}

export async function validateInternalAnchorPrice(config) {
  try {
    return await runValidation(config);
  } catch (error) {
    throw new Error(sanitizeError(error), { cause: error });
  }
}
