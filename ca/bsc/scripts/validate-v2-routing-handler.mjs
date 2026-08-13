import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  createPublicClient,
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  http,
  isAddress,
  keccak256,
  parseAbi,
  parseUnits,
} from 'viem';
import { bsc } from 'viem/chains';

import { compileAndValidateV2RoutingHandler } from './compile-v2-routing-handler.mjs';

const ROOT = process.cwd();
const RPC_CONFIG = JSON.parse(
  fs.readFileSync(
    path.join(ROOT, 'src/ecosystems/evm/config/rpc-nodes.json'),
    'utf8',
  ),
);
const STATIC_DATA_BASE_URL =
  process.env.STATIC_DATA_BASE_URL ?? 'https://app.muskswap.club';
const DEPLOYMENT_RECORD_PATH = path.join(
  ROOT,
  'ca/bsc/deployments/bsc-v2-routing-handler-mainnet.json',
);
const DEPLOYMENT_RECORD = JSON.parse(
  fs.readFileSync(DEPLOYMENT_RECORD_PATH, 'utf8'),
);
const TEST_HANDLER = getAddress(
  '0x5600000000000000000000000000000000000001',
);
const DEPLOYED_HANDLER = DEPLOYMENT_RECORD.handlerAddress
  ? getAddress(DEPLOYMENT_RECORD.handlerAddress)
  : null;
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
const EIP1967_IMPLEMENTATION_SLOT =
  '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc';
const EIP1967_BEACON_SLOT =
  '0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50';
const EIP1967_ADMIN_SLOT =
  '0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103';

// Current production Token List V2-routing regression fixtures. Keep these
// checksummed and update them together when the production list rotates.
const TOKEN_LIST_V2_ROUTING_FIXTURES = [
  '0xf1a05A63bc33269fc5dA861385B28ab6671a921b',
  '0xc0A2eCac63Df3e0f1fFB0F7fA16fB554CdA71586',
  '0xabe8f9D58a1A84a11b7E8B2c61f08458586b3a72',
];

// Project BSC common-token configuration. Explorer references:
// https://bscscan.com/address/0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c
// https://bscscan.com/address/0x2170Ed0880ac9A755fd29B2688956BD959F933F8
// https://bscscan.com/address/0x55d398326f99059fF775485246999027B3197955
// https://bscscan.com/address/0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d
// https://bscscan.com/address/0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d
// https://bscscan.com/address/0xC9882dEF23bc42D53895b8361D0b1EDC7570Bc6A
const COMMON_BASE_TOKENS = [
  {
    token: getAddress('0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c'),
    decimals: 18,
  },
  {
    token: getAddress('0x2170Ed0880ac9A755fd29B2688956BD959F933F8'),
    decimals: 18,
  },
  {
    token: getAddress('0x55d398326f99059fF775485246999027B3197955'),
    decimals: 18,
  },
  {
    token: getAddress('0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d'),
    decimals: 18,
  },
  {
    token: getAddress('0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d'),
    decimals: 18,
  },
  {
    token: getAddress('0xC9882dEF23bc42D53895b8361D0b1EDC7570Bc6A'),
    decimals: 6,
  },
];
const WBNB = COMMON_BASE_TOKENS[0].token;
const BNB_USD_FEED = getAddress(
  '0x0567F2323251f0Aab15c8dFb1967E4e8A7D42aeE',
);
const erc20Abi = parseAbi([
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
]);
const routerAbi = parseAbi([
  'function WETH() view returns (address)',
  'function factory() view returns (address)',
]);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function sameAddress(left, right) {
  return left.toLowerCase() === right.toLowerCase();
}

function dedupePriceTokens(tokens, excluded) {
  const excludedKeys = new Set(excluded.map((value) => value.toLowerCase()));
  const unique = new Map();
  for (const token of tokens) {
    const key = token.token.toLowerCase();
    if (
      token.token === ZERO_ADDRESS
      || excludedKeys.has(key)
      || unique.has(key)
    ) {
      continue;
    }
    unique.set(key, token);
  }
  return [...unique.values()];
}

async function fetchJsonWithBytes(url) {
  const response = await fetch(url, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} for ${url}`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  const text = bytes.toString('utf8').replace(/^\uFEFF/, '');
  return { bytes, value: JSON.parse(text) };
}

async function loadTokenList() {
  const baseUrl = STATIC_DATA_BASE_URL.replace(/\/+$/, '');
  const { value: manifest } = await fetchJsonWithBytes(
    `${baseUrl}/manifest.json`,
  );
  const entry = manifest.resources?.tokenLists?.[String(bsc.id)];
  assert(entry?.url && entry?.hash, 'BSC token-list manifest entry is missing');
  const { bytes, value: tokenList } = await fetchJsonWithBytes(
    new URL(entry.url, `${baseUrl}/`).href,
  );
  const rawHash = createHash('sha256').update(bytes).digest('hex');
  const withoutBomHash = createHash('sha256')
    .update(bytes.toString('utf8').replace(/^\uFEFF/, ''))
    .digest('hex');
  assert(
    entry.hash === rawHash || entry.hash === withoutBomHash,
    `BSC token-list hash mismatch: expected ${entry.hash}`,
  );
  assert(tokenList.chainId === bsc.id, 'BSC token-list chainId mismatch');
  return { manifest, entry, tokenList };
}

function selectTokenListFixtures(tokenList) {
  const tokens = [];
  for (const original of TOKEN_LIST_V2_ROUTING_FIXTURES) {
    assert(
      isAddress(original, { strict: false }),
      `invalid V2-routing regression fixture address: ${original}`,
    );
    const checksumAddress = getAddress(original);
    const token = tokenList.tokens.find((item) =>
      sameAddress(item.address, original),
    );
    assert(token, `V2-routing regression fixture is absent from Token List: ${original}`);
    assert(
      token.address === getAddress(token.address),
      `Token List address is not EIP-55 checksummed: ${token.address}`,
    );
    assert(
      token.address === checksumAddress,
      `Token List checksum does not match the regression fixture: ${original}`,
    );
    assert(token.v2Routing, `Token List v2Routing is missing: ${token.address}`);
    assert(
      token.v2Routing.routerAddress
        === getAddress(token.v2Routing.routerAddress),
      `routerAddress is not EIP-55 checksummed: ${token.address}`,
    );
    assert(
      Array.isArray(token.v2Routing.additionalBaseAddresses)
        && token.v2Routing.additionalBaseAddresses.length > 0,
      `additionalBaseAddresses is missing: ${token.address}`,
    );
    for (const base of token.v2Routing.additionalBaseAddresses) {
      assert(
        base === getAddress(base),
        `additional Base is not EIP-55 checksummed: ${base}`,
      );
    }
    tokens.push({ original, checksumAddress, token });
  }
  return tokens;
}

function rpcUrls() {
  const configured =
    RPC_CONFIG.chains?.[String(bsc.id)]?.httpNodes
    ?? RPC_CONFIG[String(bsc.id)]?.httpNodes
    ?? [];
  const environmentUrl = process.env.BSC_RPC_URL;
  return [
    ...(environmentUrl ? [environmentUrl] : []),
    ...configured
      .filter((node) => !node.disabled)
      .map((node) => node.url),
  ].filter((url, index, all) => all.indexOf(url) === index);
}

function createClient(url) {
  return createPublicClient({
    chain: bsc,
    transport: http(url, {
      batch: false,
      retryCount: 0,
      timeout: 20_000,
    }),
  });
}

async function assertRuntime(client, address, label, blockNumber) {
  const code = await client.getCode({ address, blockNumber });
  assert(code && code !== '0x', `${label} has no BSC runtime: ${address}`);
  return (code.length - 2) / 2;
}

async function validateLiveTokenMetadata(client, item, blockNumber) {
  const [runtimeBytes, decimals, symbol] = await Promise.all([
    assertRuntime(
      client,
      item.checksumAddress,
      `token ${item.token.symbol}`,
      blockNumber,
    ),
    client.readContract({
      address: item.checksumAddress,
      abi: erc20Abi,
      functionName: 'decimals',
      blockNumber,
    }),
    client.readContract({
      address: item.checksumAddress,
      abi: erc20Abi,
      functionName: 'symbol',
      blockNumber,
    }),
  ]);
  assert(
    decimals === item.token.decimals,
    `${item.checksumAddress} decimals mismatch: list=${item.token.decimals}, chain=${decimals}`,
  );
  return { runtimeBytes, decimals, symbol };
}

async function callCandidate(
  client,
  artifact,
  functionName,
  args,
  blockNumber,
) {
  const data = encodeFunctionData({
    abi: artifact.abi,
    functionName,
    args,
  });
  const response = await client.call(
    DEPLOYED_HANDLER
      ? {
          to: DEPLOYED_HANDLER,
          data,
          blockNumber,
        }
      : {
          to: TEST_HANDLER,
          data,
          blockNumber,
          stateOverride: [
            {
              address: TEST_HANDLER,
              code: artifact.deployedBytecode,
            },
          ],
        },
  );
  return decodeFunctionResult({
    abi: artifact.abi,
    functionName,
    data: response.data,
  });
}

async function validateDeployment(client, artifact) {
  if (!DEPLOYED_HANDLER) return null;

  assert(
    isAddress(DEPLOYMENT_RECORD.handlerAddress, { strict: true }),
    'deployment record handlerAddress is not EIP-55 checksummed',
  );
  assert(
    DEPLOYMENT_RECORD.deploymentTxHash,
    'deployment record transaction hash is missing',
  );

  const hash = DEPLOYMENT_RECORD.deploymentTxHash;
  const [transaction, receipt, runtime] = await Promise.all([
    client.getTransaction({ hash }),
    client.getTransactionReceipt({ hash }),
    client.getCode({ address: DEPLOYED_HANDLER }),
  ]);
  assert(receipt.status === 'success', 'deployment transaction did not succeed');
  assert(transaction.to === null, 'deployment transaction is not contract creation');
  assert(
    receipt.contractAddress
      && sameAddress(receipt.contractAddress, DEPLOYED_HANDLER),
    'receipt contractAddress does not match deployment record',
  );
  assert(
    sameAddress(transaction.from, DEPLOYMENT_RECORD.deployer),
    'deployment sender does not match deployment record',
  );
  assert(
    receipt.blockNumber.toString()
      === String(DEPLOYMENT_RECORD.deploymentBlock),
    'deployment block does not match deployment record',
  );
  assert(
    transaction.input === artifact.creationBytecode,
    'deployment creation bytecode does not match the compiled source',
  );
  assert(
    runtime === artifact.deployedBytecode,
    'deployed runtime does not match the compiled source',
  );

  const proxySlots = await Promise.all(
    [
      EIP1967_IMPLEMENTATION_SLOT,
      EIP1967_BEACON_SLOT,
      EIP1967_ADMIN_SLOT,
    ].map((slot) =>
      client.getStorageAt({
        address: DEPLOYED_HANDLER,
        slot,
      }),
    ),
  );
  assert(
    proxySlots.every(
      (value) =>
        value === undefined
        || BigInt(value) === 0n,
    ),
    'EIP-1967 proxy slot is non-zero',
  );

  return {
    address: DEPLOYED_HANDLER,
    deployer: transaction.from,
    transactionHash: receipt.transactionHash,
    blockNumber: receipt.blockNumber.toString(),
    transactionIndex: receipt.transactionIndex,
    gasUsed: receipt.gasUsed.toString(),
    effectiveGasPrice: receipt.effectiveGasPrice.toString(),
    runtimeBytes: (runtime.length - 2) / 2,
    runtimeKeccak256: keccak256(runtime),
    nonProxy: true,
  };
}

async function validateWithEndpoint(url, artifact, selectedTokens, manifest) {
  const client = createClient(url);
  assert(await client.getChainId() === bsc.id, `wrong chain for ${url}`);
  const deployment = await validateDeployment(client, artifact);
  const blockNumber = await client.getBlockNumber();
  await Promise.all([
    assertRuntime(client, WBNB, 'WBNB', blockNumber),
    assertRuntime(client, BNB_USD_FEED, 'BNB/USD feed', blockNumber),
  ]);

  const routerAddresses = [
    ...new Set(
      selectedTokens.map(
        (item) => item.token.v2Routing.routerAddress,
      ),
    ),
  ];
  const routerEvidence = {};
  for (const router of routerAddresses) {
    const runtimeBytes = await assertRuntime(
      client,
      router,
      'Token List router',
      blockNumber,
    );
    const [wrappedNative, factory] = await Promise.all([
      client.readContract({
        address: router,
        abi: routerAbi,
        functionName: 'WETH',
        blockNumber,
      }),
      client.readContract({
        address: router,
        abi: routerAbi,
        functionName: 'factory',
        blockNumber,
      }),
    ]);
    assert(
      sameAddress(wrappedNative, WBNB),
      `router.WETH mismatch: ${router}`,
    );
    const factoryRuntimeBytes = await assertRuntime(
      client,
      factory,
      'Token List router factory',
      blockNumber,
    );
    routerEvidence[router] = {
      runtimeBytes,
      wrappedNative,
      factory,
      factoryRuntimeBytes,
    };
  }

  const results = [];
  for (const item of selectedTokens) {
    const metadata = await validateLiveTokenMetadata(
      client,
      item,
      blockNumber,
    );
    const additionalBases = [];
    for (const address of item.token.v2Routing.additionalBaseAddresses) {
      const token = manifest.tokens.find((candidate) =>
        sameAddress(candidate.address, address),
      );
      assert(token, `additional Base is absent from Token List: ${address}`);
      assert(
        token.address === getAddress(token.address),
        `additional Base is not checksummed in Token List: ${address}`,
      );
      const [baseRuntimeBytes, baseDecimals] = await Promise.all([
        assertRuntime(client, token.address, 'additional Base', blockNumber),
        client.readContract({
          address: token.address,
          abi: erc20Abi,
          functionName: 'decimals',
          blockNumber,
        }),
      ]);
      assert(
        baseDecimals === token.decimals,
        `additional Base decimals mismatch: ${token.address}`,
      );
      assert(baseRuntimeBytes > 0, `additional Base runtime is empty: ${token.address}`);
      additionalBases.push({
        token: token.address,
        decimals: token.decimals,
      });
    }
    const bases = dedupePriceTokens(
      [...COMMON_BASE_TOKENS, ...additionalBases],
      [WBNB, item.checksumAddress],
    );
    const baseAddresses = bases.map((base) => base.token);
    const amountSpecified = parseUnits('0.001', 18);
    const searchRequest = {
      quoteKind: 0,
      router: item.token.v2Routing.routerAddress,
      wrappedNative: WBNB,
      tokenIn: WBNB,
      tokenOut: item.checksumAddress,
      amountSpecified,
      executionSlippageBps: 200,
      nativeIn: true,
      nativeOut: false,
      baseTokens: baseAddresses,
    };
    const route = await callCandidate(
      client,
      artifact,
      'quoteBestV2Route',
      [searchRequest],
      blockNumber,
    );
    assert(Number(route.status) === 1, `route status is ${route.status}`);
    assert(route.swap.path.length >= 2 && route.swap.path.length <= 4, 'invalid route path');
    assert(
      sameAddress(route.swap.router, item.token.v2Routing.routerAddress),
      'returned router mismatch',
    );
    assert(route.swap.method === 1, 'Native exact-input method mismatch');
    assert(route.swap.value === amountSpecified, 'Native exact-input value mismatch');
    assert(route.swap.amountOutMin > 0n, 'amountOutMin is zero');

    const refreshed = await callCandidate(
      client,
      artifact,
      'quoteV2Path',
      [
        {
          quoteKind: 0,
          router: item.token.v2Routing.routerAddress,
          amountSpecified,
          executionSlippageBps: 200,
          path: route.swap.path,
        },
      ],
      blockNumber,
    );
    assert(Number(refreshed.status) === 1, `path refresh status is ${refreshed.status}`);
    assert(
      refreshed.quotedAmountOut === route.swap.quotedAmountOut,
      'fixed-block path refresh changed quoted output',
    );

    const exactOutputAmount = parseUnits('1', item.token.decimals);
    const exactOutputRoute = await callCandidate(
      client,
      artifact,
      'quoteBestV2Route',
      [
        {
          ...searchRequest,
          quoteKind: 1,
          amountSpecified: exactOutputAmount,
        },
      ],
      blockNumber,
    );
    assert(
      Number(exactOutputRoute.status) === 1,
      `Exact Output route status is ${exactOutputRoute.status}`,
    );
    assert(
      Number(exactOutputRoute.swap.method) === 4,
      'Exact Output Native-in method mismatch',
    );
    assert(
      exactOutputRoute.swap.value === exactOutputRoute.swap.amountInMax
        && exactOutputRoute.swap.amountInMax > 0n,
      'Exact Output Native-in value mismatch',
    );
    const exactOutputRefreshed = await callCandidate(
      client,
      artifact,
      'quoteV2Path',
      [
        {
          quoteKind: 1,
          router: item.token.v2Routing.routerAddress,
          amountSpecified: exactOutputAmount,
          executionSlippageBps: 200,
          path: exactOutputRoute.swap.path,
        },
      ],
      blockNumber,
    );
    assert(
      Number(exactOutputRefreshed.status) === 1
        && exactOutputRefreshed.amountInMax
          === exactOutputRoute.swap.amountInMax,
      'Exact Output fixed-path refresh mismatch',
    );

    const priceBatch = await callCandidate(
      client,
      artifact,
      'getV2TokenUsdPrices',
      [
        [
          {
            router: item.token.v2Routing.routerAddress,
            targetToken: {
              token: item.checksumAddress,
              decimals: item.token.decimals,
            },
            baseTokens: bases,
          },
        ],
      ],
      blockNumber,
    );
    const price = priceBatch[0];
    assert(Number(price.status) === 1, `USD price status is ${price.status}`);
    assert(price.priceUsdX18 > 0n, 'USD price is zero');
    assert(price.path.length >= 2 && price.path.length <= 4, 'invalid USD path');

    results.push({
      originalAddress: item.original,
      checksummedAddress: item.checksumAddress,
      symbol: metadata.symbol,
      decimals: metadata.decimals,
      runtimeBytes: metadata.runtimeBytes,
      router: item.token.v2Routing.routerAddress,
      additionalBaseAddresses:
        item.token.v2Routing.additionalBaseAddresses,
      route: {
        path: route.swap.path,
        quotedAmountIn: route.swap.quotedAmountIn.toString(),
        quotedAmountOut: route.swap.quotedAmountOut.toString(),
        amountOutMin: route.swap.amountOutMin.toString(),
        candidateCount: route.candidateCount.toString(),
        failedCandidateCount: route.failedCandidateCount.toString(),
      },
      exactOutputRoute: {
        path: exactOutputRoute.swap.path,
        quotedAmountIn: exactOutputRoute.swap.quotedAmountIn.toString(),
        quotedAmountOut: exactOutputRoute.swap.quotedAmountOut.toString(),
        amountInMax: exactOutputRoute.swap.amountInMax.toString(),
      },
      price: {
        priceUsdX18: price.priceUsdX18.toString(),
        path: price.path,
      },
    });
  }

  return {
    rpcUrl: url,
    blockNumber: blockNumber.toString(),
    deployment,
    routerEvidence,
    results,
  };
}

const artifact = compileAndValidateV2RoutingHandler();
const { manifest, entry, tokenList } = await loadTokenList();
  const selectedTokens = selectTokenListFixtures(tokenList);

let evidence;
let lastError;
for (const url of rpcUrls()) {
  try {
    evidence = await validateWithEndpoint(
      url,
      artifact,
      selectedTokens,
      tokenList,
    );
    break;
  } catch (error) {
    lastError = error;
  }
}
if (!evidence) {
  throw new Error(
    `no BSC RPC passed candidate state-override validation: ${lastError?.message}`,
  );
}

console.log(
  JSON.stringify(
    {
      chainId: bsc.id,
      tokenList: {
        manifestRevision: manifest.revision,
        version: entry.version,
        hash: entry.hash,
        url: entry.url,
      },
      candidate: {
        mode: DEPLOYED_HANDLER ? 'deployed' : 'state-override',
        address: DEPLOYED_HANDLER ?? TEST_HANDLER,
        runtimeBytes: artifact.runtimeBytes,
        methodIdentifiers: artifact.methodIdentifiers,
      },
      ...evidence,
    },
    null,
    2,
  ),
);
